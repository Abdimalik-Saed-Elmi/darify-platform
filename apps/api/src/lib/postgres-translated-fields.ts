/*
 * ADR-018 COMPATIBILITY SHIM (part 2): rebuilds the FROZEN MongoDB shape of every row on PostgreSQL.
 * Exit condition: ADR-057 moves the frozen shape into per-route DTO mappers at P4; when every frozen
 * route serialises through its mapper, this file is deleted and the call sites use the PostgreSQL
 * names. Until then it is the one place the old names live.
 *
 * THE FIELDS THE SCHEMA TRANSLATION RENAMED AND THE CALL SITES DID NOT (ticket 53).
 *
 * The application is typed against the MongoDB client (prisma/schema.prisma) and still names:
 *   1. `parentCompanyId` on UtilityCompany, UtilityCustomer and UtilityBill - ADR-054 renamed it
 *      `companyId` (column company_id) so the Company-scope guard keys on one column;
 *   2. `User.utilityCompanyIds String[]` - ADR-055 / ticket 18 made it the join table
 *      user_utility_company (relation `utilityCompanyLinks`);
 *   3. `UtilityCompany.assignedBuildingIds String[]` - the join table utility_company_building
 *      (relation `assignedBuildings`);
 *   4. `PromoCode.companyIds String[]` - the join table promo_code_company (relation `companyLinks`).
 *      Found by the PR #28 review's DMMF diff, not by the name sweep: a grep finds only the names
 *      it is given. Hence the COMPLETENESS CHECK below, which is a DMMF diff and needs no names.
 * On PostgreSQL the client refuses any query naming one of them ("Unknown field ... for select
 * statement"), before any scope check runs, so every utility-portal route answered 500 for every
 * principal - where MongoDB answers 403 or 200.
 *
 * THIS FILE TRANSLATES AT THE ONE SEAM EVERY READER GOES THROUGH: the PostgreSQL client that
 * lib/prisma.ts builds. Routes, services, scheduled jobs, exports and webhooks all reach the
 * database through that client, so none of them can bypass the translation, and no call site forks
 * per provider. Arguments are rewritten from the MongoDB names to the translated schema's, and every
 * row is rewritten back, so a caller sees exactly the shape it saw on MongoDB:
 *   - `parentCompanyId` <-> `companyId` on the three models, in where / select / omit / orderBy /
 *     distinct / by / data / aggregates and on every returned row, nested relations included;
 *   - the two id arrays <-> their join tables: a filter (`has`, `hasSome`, `hasEvery`, `isEmpty`)
 *     becomes a relation filter, a select becomes a nested select of the far key, a write (`[...]`,
 *     `set`, `push`) becomes a nested write, and the rows come back carrying the array again. A row
 *     read WITHOUT a select gets the array too, because MongoDB returns a scalar list by default.
 *
 * ON MONGODB NOTHING HERE RUNS. lib/prisma.ts applies this only on its PostgreSQL arm; its MongoDB
 * arm is the same construction call as before, with no extension (pinned by
 * postgres-translated-fields.test.ts).
 *
 * WHAT IS NOT BYTE-IDENTICAL, carried rather than hidden:
 *   - ORDER of the two arrays. MongoDB returns insertion order; a join table has no ordinal (ticket
 *     18 measured that both arrays are read and written as SETS). Ids are returned sorted, so the
 *     order is at least deterministic. A response that serialises one of these arrays with two or
 *     more members can differ in order only.
 *   - DUPLICATES. A MongoDB array can hold the same id twice; a join table's primary key cannot. A
 *     write is de-duplicated (first occurrence kept).
 *   - A write of an array field through createMany / updateMany cannot be a nested write, and is
 *     REFUSED with a named error rather than silently dropped. The sweep found no such call site.
 *   - NOT RENAMED: a field name nested inside an orderBy aggregate, e.g. groupBy's
 *     `orderBy: { _count: { parentCompanyId: "asc" } }`. No call site uses it, and Prisma rejects
 *     the untranslated name loudly (a thrown validation error, never a wrong answer).
 *
 * The table is CHECKED AGAINST BOTH SCHEMAS when the translator is built, or construction throws:
 *   - every translated name exists on the PostgreSQL model and every legacy name does not;
 *   - COMPLETENESS: every field of a MongoDB model that the PostgreSQL model lacks is either in
 *     RENAMED_SCALARS / LINK_LISTS or in NOT_TRANSLATED with a ticket reference. A seventh dropped
 *     field therefore stops the PostgreSQL client from constructing, rather than 500ing one route.
 */

import { caseFold } from "./case-fold";

export interface DmmfField {
  name: string;
  kind: string;
  type: string;
  isList: boolean;
  /**
   * Ticket 63. Prisma's DMMF carries it on every field; a field is NULLABLE only when this is
   * explicitly `false`, so an inline test model that omits it is treated as required (no NULLS clause).
   */
  isRequired?: boolean;
}

/*
 * TICKET 63 - WHERE NULL SORTS. MongoDB orders null and missing values BELOW every other value, on
 * both directions: FIRST on ascending, LAST on descending (measured on both arms, see
 * docs/docs/findings/M2-null-ordering-1202/). PostgreSQL's default is the opposite on BOTH arms -
 * NULLS LAST ascending, NULLS FIRST descending - so a sort over a nullable column returned different
 * rows on a page (global/audit-logs?sortBy=userName, lane 52). The orderBy walk below therefore
 * writes an explicit `{ sort, nulls }` on every NULLABLE scalar or enum key of the PostgreSQL model
 * (DMMF kind "scalar" or "enum", isRequired === false, not a list - the DMMF gives an enum field kind
 * "enum", not "scalar", and Prisma accepts `nulls` on an optional enum), reproducing MongoDB:
 *   asc -> nulls: "first"      desc -> nulls: "last"
 * A key the caller already wrote as `{ sort, nulls }` keeps its `nulls`; `{ sort }` alone gets one.
 * A required column never gets the clause (Prisma rejects `nulls` there, and it cannot hold NULL).
 *
 * NOT EXPRESSIBLE, carried rather than hidden (Prisma 6.12 accepts `nulls` only on an optional
 * scalar of the model or of a related model):
 *   - a REQUIRED field reached through an OPTIONAL to-one relation (`orderBy: { building: { name } }`
 *     where the relation is absent): PostgreSQL's LEFT JOIN yields NULL and sorts it by the default.
 *   - an aggregate inside a groupBy orderBy (`_max: { f: "asc" }`, `_count`): passed through as is.
 * The sweep (scripts/m2/sweep-orderby-nullable.mjs) lists the call sites of both shapes.
 */
export const MONGO_NULLS: Readonly<Record<"asc" | "desc", "first" | "last">> = { asc: "first", desc: "last" };
export interface DmmfModel {
  name: string;
  fields: readonly DmmfField[];
}

/** MongoDB name -> PostgreSQL name, per model. */
export const RENAMED_SCALARS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  UtilityCompany: { parentCompanyId: "companyId" },
  UtilityCustomer: { parentCompanyId: "companyId" },
  UtilityBill: { parentCompanyId: "companyId" },
};

export interface LinkList {
  /** The relation on the owning model that replaced the array. */
  relation: string;
  /** The far key on the join row: the id the array held. */
  key: string;
}
/** MongoDB scalar-list name -> its join table, per model. */
export const LINK_LISTS: Readonly<Record<string, Readonly<Record<string, LinkList>>>> = {
  User: { utilityCompanyIds: { relation: "utilityCompanyLinks", key: "utilityCompanyId" } },
  UtilityCompany: { assignedBuildingIds: { relation: "assignedBuildings", key: "buildingId" } },
  PromoCode: { companyIds: { relation: "companyLinks", key: "companyId" } },
};

/**
 * MongoDB fields deliberately left untranslated, `Model.field` -> the ticket that owns them. A field
 * here is one the PostgreSQL schema dropped on purpose and no call site may name. Empty today: the
 * DMMF diff finds exactly the six fields above.
 */
export const NOT_TRANSLATED: Readonly<Record<string, string>> = {};

/** Every `Model.field` of `mongo` that `pg` lacks (models absent from `pg` are listed whole). */
export function missingOnPostgres(pg: readonly DmmfModel[], mongo: readonly DmmfModel[]): string[] {
  const p = new Map(pg.map((m) => [m.name, new Set(m.fields.map((f) => f.name))]));
  const out: string[] = [];
  for (const m of mongo) {
    const fields = p.get(m.name);
    if (!fields) {
      out.push(`${m.name}.*`);
      continue;
    }
    for (const f of m.fields) if (!fields.has(f.name)) out.push(`${m.name}.${f.name}`);
  }
  return out.sort();
}

/** Operations whose result is rows of the model (and so carry its default projection). */
const ROW_OPERATIONS = new Set([
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "create",
  "update",
  "upsert",
  "delete",
]);
const MANY_WRITES = new Set(["createMany", "updateMany", "createManyAndReturn", "updateManyAndReturn"]);
const AGGREGATE_KEYS = new Set(["_count", "_min", "_max", "_sum", "_avg"]);

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof Date);

export class TranslatedFieldError extends Error {}

/**
 * TICKET 64, THE ONE SEAM OPTION C NEEDS. The insensitive-search operators a folded companion
 * column can answer. `mode: "insensitive"` is dropped with them: the comparison becomes plain
 * byte matching over two strings both folded by `caseFold`, so neither the column's collation nor
 * its ctype is in the path at all - which is the whole point, since Prisma 6.12 cannot express a
 * per-query collation and `COLLATE "C"` folds ASCII only.
 */
const FOLDABLE_INSENSITIVE_OPS = new Set(["contains", "startsWith", "endsWith", "equals"]);

export interface Translator {
  args(model: string, operation: string, args: unknown): unknown;
  result(model: string, operation: string, result: unknown): unknown;
}

export function buildTranslator(models: readonly DmmfModel[], mongoModels: readonly DmmfModel[]): Translator {
  const byName = new Map(models.map((m) => [m.name, m]));

  // COMPLETENESS: a DMMF diff, so it finds fields nobody named.
  const uncovered = missingOnPostgres(models, mongoModels).filter((mf) => {
    const [model, field] = mf.split(".");
    return !(RENAMED_SCALARS[model]?.[field] || LINK_LISTS[model]?.[field] || NOT_TRANSLATED[mf]);
  });
  if (uncovered.length) {
    throw new TranslatedFieldError(
      `postgres-translated-fields: MongoDB field(s) missing on PostgreSQL with no translation and no NOT_TRANSLATED entry: ${uncovered.join(", ")}`,
    );
  }
  for (const mf of Object.keys(NOT_TRANSLATED)) {
    if (!missingOnPostgres(models, mongoModels).includes(mf)) {
      throw new TranslatedFieldError(`postgres-translated-fields: NOT_TRANSLATED names ${mf}, which is not missing on PostgreSQL; the entry is stale`);
    }
  }
  const relationTarget = (model: string, field: string): { type: string; isList: boolean } | undefined => {
    const f = byName.get(model)?.fields.find((x) => x.name === field);
    return f && f.kind === "object" ? { type: f.type, isList: f.isList } : undefined;
  };

  // The table is checked against the schema, so it cannot silently go stale.
  for (const [model, renames] of Object.entries(RENAMED_SCALARS)) {
    const m = byName.get(model);
    if (!m) throw new TranslatedFieldError(`postgres-translated-fields: no model ${model} in the PostgreSQL schema`);
    for (const [legacy, now] of Object.entries(renames)) {
      if (m.fields.some((f) => f.name === legacy)) {
        throw new TranslatedFieldError(`postgres-translated-fields: ${model}.${legacy} still exists on PostgreSQL; the rename is stale`);
      }
      if (!m.fields.some((f) => f.name === now && f.kind === "scalar")) {
        throw new TranslatedFieldError(`postgres-translated-fields: ${model}.${now} is not a scalar on PostgreSQL`);
      }
    }
  }
  for (const [model, lists] of Object.entries(LINK_LISTS)) {
    const m = byName.get(model);
    if (!m) throw new TranslatedFieldError(`postgres-translated-fields: no model ${model} in the PostgreSQL schema`);
    for (const [legacy, link] of Object.entries(lists)) {
      if (m.fields.some((f) => f.name === legacy)) {
        throw new TranslatedFieldError(`postgres-translated-fields: ${model}.${legacy} still exists on PostgreSQL; the join is stale`);
      }
      const rel = relationTarget(model, link.relation);
      if (!rel || !rel.isList) {
        throw new TranslatedFieldError(`postgres-translated-fields: ${model}.${link.relation} is not a list relation on PostgreSQL`);
      }
      if (!byName.get(rel.type)?.fields.some((f) => f.name === link.key && f.kind === "scalar")) {
        throw new TranslatedFieldError(`postgres-translated-fields: ${rel.type}.${link.key} is not a scalar on PostgreSQL`);
      }
    }
  }

  const renameOf = (model: string, key: string): string => RENAMED_SCALARS[model]?.[key] ?? key;
  const linkOf = (model: string, key: string): LinkList | undefined => LINK_LISTS[model]?.[key];
  const legacyOfRenamed = (model: string, key: string): string | undefined => {
    const r = RENAMED_SCALARS[model];
    if (!r) return undefined;
    for (const [legacy, now] of Object.entries(r)) if (now === key) return legacy;
    return undefined;
  };
  const legacyOfLink = (model: string, relation: string): [string, LinkList] | undefined => {
    const l = LINK_LISTS[model];
    if (!l) return undefined;
    for (const [legacy, link] of Object.entries(l)) if (link.relation === relation) return [legacy, link];
    return undefined;
  };

  /** Field-name maps such as `_sum: { parentCompanyId: true }` or `omit`. */
  function renameKeys(model: string, o: unknown): unknown {
    if (!isObj(o)) return o;
    const out: Obj = {};
    for (const [k, v] of Object.entries(o)) {
      if (linkOf(model, k)) throw new TranslatedFieldError(`postgres-translated-fields: ${model}.${k} cannot be aggregated on PostgreSQL (it is a join table)`);
      out[renameOf(model, k)] = v;
    }
    return out;
  }

  function linkFilter(model: string, key: string, link: LinkList, v: unknown): Obj {
    if (!isObj(v)) throw new TranslatedFieldError(`postgres-translated-fields: unsupported filter on ${model}.${key}`);
    const parts: Obj[] = [];
    for (const [op, val] of Object.entries(v)) {
      if (op === "has") parts.push({ [link.relation]: { some: { [link.key]: val } } });
      else if (op === "hasSome") parts.push({ [link.relation]: { some: { [link.key]: { in: val } } } });
      else if (op === "hasEvery") {
        for (const id of (val as unknown[]) ?? []) parts.push({ [link.relation]: { some: { [link.key]: id } } });
      } else if (op === "isEmpty") parts.push({ [link.relation]: val ? { none: {} } : { some: {} } });
      else throw new TranslatedFieldError(`postgres-translated-fields: filter "${op}" on ${model}.${key} has no PostgreSQL translation`);
    }
    return parts.length === 1 ? parts[0] : { AND: parts };
  }

  /*
   * TICKET 64 (the owner's option C): THE FOLDED COMPANION COLUMNS, READ OUT OF THE DMMF.
   *
   * 0003 gives the 16 columns that are both ORDERED and SEARCHED `COLLATE "C"` so PostgreSQL orders
   * them the way MongoDB does, and 0004 adds each one a PostgreSQL-GENERATED companion
   * `<col>_folded = sukaan_case_fold(<col>)`. `C`'s ctype folds ASCII only, so `ILIKE` on the column
   * itself stops matching accented case - which MongoDB DOES match - and this is where that is
   * repaired: an insensitive search on the source field is rewritten onto the companion, with the
   * NEEDLE folded by the application. The database's fold and the application's fold produce
   * BYTE-IDENTICAL strings (measured: 0 differing of 397 BMP pairs,
   * docs/docs/findings/M2-text-collation-1203/option-c/measure-case-fold.json), which is the
   * property that makes comparing them meaningful.
   *
   * IT IS A DMMF DIFF, NOT A LIST. A source field has a companion exactly when the same model
   * carries a non-list String scalar named `<field>Folded`. So a companion added by a later
   * migration is used the day the PostgreSQL client is regenerated, with nobody remembering to
   * list it here - and the generator that writes 0004 refuses (exit 2) if the field is missing from
   * the schema, so the two cannot drift in either direction.
   *
   * ORDER IS NOT TOUCHED. `orderBy` keeps reading the SOURCE column, which is why it is `C`:
   * MongoDB's order is byte order, and the fold is only ever a search path.
   */
  const foldedCompanions = new Map<string, Map<string, string>>();
  for (const m of models) {
    const scalars = new Map(m.fields.filter((fl) => fl.kind === "scalar" && fl.type === "String" && !fl.isList).map((fl) => [fl.name, fl]));
    const pairs = new Map<string, string>();
    for (const name of scalars.keys()) {
      if (name.endsWith("Folded")) continue;
      if (scalars.has(`${name}Folded`)) pairs.set(name, `${name}Folded`);
    }
    if (pairs.size) foldedCompanions.set(m.name, pairs);
  }
  const foldedOf = (model: string, key: string): string | undefined => foldedCompanions.get(model)?.get(key);

  /**
   * `{ contains: s, mode: "insensitive" }` on a source field -> the same operator on its companion,
   * with the needle folded and `mode` gone. An operator this cannot fold REFUSES rather than falling
   * through, because falling through would leave `mode: "insensitive"` on a `COLLATE "C"` column -
   * an ILIKE that silently stops matching the accented case MongoDB matches, which is precisely the
   * defect this ticket exists to remove. A refusal is a failing request; a fall-through is a wrong
   * answer nobody sees.
   */
  function foldedFilter(model: string, key: string, v: Obj): Obj {
    const out: Obj = {};
    for (const [op, val] of Object.entries(v)) {
      if (op === "mode") continue;
      if (!FOLDABLE_INSENSITIVE_OPS.has(op)) {
        throw new TranslatedFieldError(
          `postgres-translated-fields: insensitive filter "${op}" on ${model}.${key} has no folded-companion translation (ticket 64); ` +
            `the column collates "C", so leaving it insensitive would stop matching non-ASCII case that MongoDB matches`,
        );
      }
      if (typeof val !== "string") {
        throw new TranslatedFieldError(`postgres-translated-fields: insensitive "${op}" on ${model}.${key} must carry a string to fold, got ${val === null ? "null" : typeof val}`);
      }
      out[op] = caseFold(val);
    }
    if (Object.keys(out).length === 0) throw new TranslatedFieldError(`postgres-translated-fields: insensitive filter on ${model}.${key} names no operator to fold`);
    return out;
  }

  /**
   * Ticket 87. The branch above reads `mode` at the TOP of a field filter only, so a `mode` written
   * one level down - `{ name: { not: { contains: s, mode: "insensitive" } } }` - would pass through
   * to the `"C"` source column with `mode` still on it. Measured on scratch databases of both
   * engines (scripts/m2/probe-nested-not-mode.ts): Prisma's NestedStringFilter has no `mode`, so
   * both engines reject that shape ("Unknown argument `mode`"). It was never a silent ILIKE; but the
   * invariant the comment above promises belonged to an engine validator, not to this seam. So the
   * seam enforces it: a `mode` anywhere below the top of a companion-bearing key's filter refuses,
   * with its path. Refusal rather than translation because the shape is not valid Prisma on either
   * engine - there is no MongoDB answer to reproduce.
   */
  function refuseNestedMode(model: string, key: string, v: unknown, at: string[] = []): void {
    if (!isObj(v)) return;
    for (const [op, inner] of Object.entries(v)) {
      if (op === "mode" && at.length > 0) {
        throw new TranslatedFieldError(
          `postgres-translated-fields: "mode" nested under "${at.join(".")}" on ${model}.${key} (ticket 87); the column collates "C" and has a folded ` +
            `companion, so a nested mode cannot be honoured there - write mode beside the operators, at the top of the field filter`,
        );
      }
      if (isObj(inner)) refuseNestedMode(model, key, inner, [...at, op]);
    }
  }

  /*
   * TICKET 93: A NEGATION OVER A NULLABLE COLUMN, MADE TO ANSWER THE WAY MONGODB DOES.
   *
   * Measured on scratch databases of both engines (scripts/m2/probe-not-on-nullable.ts, evidence in
   * docs/docs/findings/M2-not-on-nullable-1206/): MongoDB evaluates a filter against an EXPLICIT NULL
   * with two-valued logic. `{ f: { not: "x" } }`, `{ f: { notIn: [..] } }`, `NOT: { f: "x" }`, a
   * relation `isNot`/`every` over a nullable child field - each MATCHES the null row. PostgreSQL's
   * `NULL <> 'x'` is NULL, and `NOT NULL` is NULL, so every one of them dropped it. Since ticket 78's
   * backfill made an unset optional field an explicit null on the fixture, that is a different answer,
   * and MongoDB's is the reference (owner, 5 Dec: a missing field and an explicit null are one thing).
   *
   * The repair is per LEAF, `{ f: <filter> }` on a nullable column: the leaf is made two-valued with
   * MongoDB's own truth value for null (`nullTruth`, the measured table):
   *   - MongoDB's null SATISFIES the filter, and the filter is a negation (`not`/`notIn`) or sits
   *     inside one:   `{ OR: [{ f: <filter> }, { f: null }] }`
   *   - MongoDB's null FAILS the filter, and it sits inside a negation (NOT, `every`, `isNot`), where
   *     PostgreSQL's NULL would turn into a match:   `{ AND: [{ f: <filter> }, { f: { not: null } }] }`
   * A negation context is reset by `some`/`none`, which are EXISTS subqueries: a NULL there already
   * acts as false. `is` (and a bare to-one filter) is a join, so it inherits the context.
   *
   * NOT TOUCHED, deliberately: a required column (it cannot hold NULL); `{ f: null }`, `{ f: { equals:
   * null } }` and `{ f: { not: null } }`, which are already two-valued on PostgreSQL; a Json or list
   * column; a cursor or `having` (a unique where and an aggregate filter); a shape whose MongoDB truth
   * was not measured (`nullTruth` answers undefined), which is passed through unchanged.
   *
   * TICKET 95: A POSITIVE `lt`/`lte` ON A NULLABLE COLUMN (owner, 6 Dec, taken on the recommendation:
   * PostgreSQL REPRODUCES MongoDB). Prisma's MongoDB connector sends `$expr: { $and: [{ $lt: ["$f", x] },
   * { $ne: ["$f", "$$REMOVE"] }] }`; inside `$expr` BSON order puts null below every value, so an
   * explicit null MATCHES lt/lte (and fails gt/gte), outside any negation as well as inside one. So a
   * leaf whose null truth is TRUE because of an order operator gains `OR f IS NULL` wherever it is -
   * the same rewrite a negation gets, from the same table. A closed range (`gte` beside `lt`) and a
   * `not: null` guard make the truth FALSE and are left alone; an `undefined` operand is no filter.
   * Measured: probe-not-on-nullable.ts's t95 shapes (21 DIFFERENT before, 0 after); the sites whose
   * answer moves are listed in docs/docs/plans/migration/95-*.md.
   */
  const negatable = new Map(
    models.map((m) => [
      m.name,
      new Set(m.fields.filter((f) => (f.kind === "scalar" || f.kind === "enum") && !f.isList && f.isRequired === false && f.type !== "Json").map((f) => f.name)),
    ]),
  );
  const NULL_FAILS = new Set(["contains", "startsWith", "endsWith", "search", "gt", "gte"]);
  const NULL_MATCHES_ORDER = new Set(["lt", "lte"]);
  /**
   * MongoDB's answer for a field holding an explicit null, as measured; undefined = not measured.
   * `nested` is the filter object under a `not`, where Prisma reads an inner `not: x` as `x` itself
   * (measured on BOTH engines: `{ not: { not: "P" } }` excludes "P", the same as `{ not: "P" }`).
   */
  function nullTruth(v: unknown, nested = false): boolean | undefined {
    if (v === null) return true;
    if (v === undefined) return undefined;
    if (!isObj(v)) return false;
    // PR #80 review: an operator whose value is `undefined` is Prisma's "no filter"; it is not judged
    const ops = Object.entries(v).filter(([, val]) => val !== undefined);
    if (ops.length === 0) return undefined;
    let all = true;
    for (const [op, val] of ops) {
      let t: boolean | undefined;
      if (op === "mode") {
        if (nested) return undefined;
        continue;
      } else if (op === "equals") t = val === null;
      else if (op === "in") t = Array.isArray(val) ? val.includes(null) : undefined;
      else if (op === "notIn") t = Array.isArray(val) ? !val.includes(null) : undefined;
      else if (NULL_FAILS.has(op)) t = false;
      else if (NULL_MATCHES_ORDER.has(op)) t = true;
      else if (op === "not") {
        if (nested) t = isObj(val) ? undefined : val === null;
        else if (val === null) t = false;
        else if (!isObj(val)) t = true;
        else {
          const inner = nullTruth(val, true);
          t = inner === undefined ? undefined : !inner;
        }
      } else t = undefined;
      if (t === undefined) return undefined;
      all = all && t;
    }
    return all;
  }
  const NULL_SAFE = (v: unknown): boolean =>
    v === null || (isObj(v) && Object.keys(v).length === 1 && ((v.equals === null && "equals" in v) || (v.not === null && "not" in v)));
  const hasNegation = (v: unknown): boolean => isObj(v) && ("not" in v || "notIn" in v);
  // ticket 95: an order operator that MongoDB's null satisfies, with a real (not `undefined`) operand
  const hasNullOrder = (v: unknown): boolean => isObj(v) && [...NULL_MATCHES_ORDER].some((op) => v[op] !== undefined);
  /** The leaf `{ key: v }` on PostgreSQL, two-valued the MongoDB way where it needs to be (ticket 93). */
  function nullLeaf(model: string, sourceKey: string, key: string, v: unknown, negated: boolean): Obj | undefined {
    // `undefined` (the leaf, or every operator in it) is Prisma's "no filter": pass it through untouched
    if (v === undefined || !negatable.get(model)?.has(sourceKey) || NULL_SAFE(v)) return undefined;
    const t = nullTruth(v);
    if (t === true && (negated || hasNegation(v) || hasNullOrder(v))) return { OR: [{ [key]: v }, { [key]: null }] };
    if (t === false && negated) return { AND: [{ [key]: v }, { [key]: { not: null } }] };
    return undefined;
  }

  /**
   * `negated`: the leaf sits under a NOT, `every` or `isNot` (ticket 93). `filter`: false for a
   * cursor, a `having` and the unique wheres of a nested write, which are left as written.
   */
  function where(model: string, w: unknown, negated = false, filter = true): unknown {
    if (!isObj(w)) return w;
    const out: Obj = {};
    const extraAnd: unknown[] = [];
    for (const [k, v] of Object.entries(w)) {
      if (k === "AND" || k === "OR" || k === "NOT") {
        const neg = negated || k === "NOT";
        out[k] = Array.isArray(v) ? v.map((x) => where(model, x, neg, filter)) : where(model, v, neg, filter);
        continue;
      }
      const link = linkOf(model, k);
      if (link) {
        extraAnd.push(linkFilter(model, k, link, v));
        continue;
      }
      const rel = relationTarget(model, k);
      if (rel && isObj(v)) {
        const ops = ["some", "every", "none", "is", "isNot"];
        if (Object.keys(v).some((x) => ops.includes(x))) {
          const nv: Obj = {};
          for (const [op, inner] of Object.entries(v)) {
            // some/none are EXISTS subqueries (context reset); every/isNot negate; is inherits
            const neg = op === "every" || op === "isNot" ? true : op === "is" ? negated : false;
            nv[op] = ops.includes(op) ? where(rel.type, inner, neg, filter) : inner;
          }
          out[k] = nv;
        } else out[k] = where(rel.type, v, negated, filter);
        continue;
      }
      const companion = foldedOf(model, k);
      let key: string;
      let value: unknown;
      if (companion !== undefined && isObj(v) && v.mode === "insensitive") {
        key = companion;
        value = foldedFilter(model, k, v);
      } else {
        if (companion !== undefined) refuseNestedMode(model, k, v);
        key = renameOf(model, k);
        value = v;
      }
      const leaf = filter ? nullLeaf(model, renameOf(model, k), key, value, negated) : undefined;
      if (leaf) extraAnd.push(leaf);
      else out[key] = value;
    }
    if (extraAnd.length) {
      const prior = out.AND === undefined ? [] : Array.isArray(out.AND) ? out.AND : [out.AND];
      out.AND = [...prior, ...extraAnd];
    }
    return out;
  }

  // Ticket 63: the nullable scalars of each PostgreSQL model, read from the DMMF once.
  const nullable = new Map(
    models.map((m) => [m.name, new Set(m.fields.filter((f) => (f.kind === "scalar" || f.kind === "enum") && !f.isList && f.isRequired === false).map((f) => f.name))]),
  );
  /** A direction on a nullable key, made to sort NULL where MongoDB does (MONGO_NULLS). */
  function nullsLikeMongo(v: unknown): unknown {
    if (v === "asc" || v === "desc") return { sort: v, nulls: MONGO_NULLS[v] };
    if (isObj(v) && (v.sort === "asc" || v.sort === "desc") && v.nulls === undefined) return { ...v, nulls: MONGO_NULLS[v.sort] };
    return v;
  }

  function orderBy(model: string, o: unknown): unknown {
    if (Array.isArray(o)) return o.map((x) => orderBy(model, x));
    if (!isObj(o)) return o;
    const out: Obj = {};
    for (const [k, v] of Object.entries(o)) {
      if (linkOf(model, k)) throw new TranslatedFieldError(`postgres-translated-fields: cannot order by ${model}.${k} on PostgreSQL`);
      const rel = relationTarget(model, k);
      if (rel) {
        out[k] = k !== "_count" ? orderBy(rel.type, v) : v;
        continue;
      }
      const key = renameOf(model, k);
      out[key] = nullable.get(model)?.has(key) ? nullsLikeMongo(v) : v;
    }
    return out;
  }

  /** The link includes a row of `model` needs when it is read with its default projection. */
  function defaultLinkIncludes(model: string, omit: unknown): Obj {
    const out: Obj = {};
    for (const [legacy, link] of Object.entries(LINK_LISTS[model] ?? {})) {
      if (isObj(omit) && omit[legacy] === true) continue;
      out[link.relation] = { select: { [link.key]: true } };
    }
    return out;
  }

  /**
   * One level of read arguments for `model`: where/select/include/omit/orderBy/cursor/distinct.
   * `rowsReturned` is false for count/aggregate/groupBy-style levels, where no default projection
   * applies.
   */
  function readArgs(model: string, a: Obj, rowsReturned: boolean): Obj {
    const out: Obj = {};
    for (const [k, v] of Object.entries(a)) {
      if (k === "where") out[k] = where(model, v);
      else if (k === "cursor" || k === "having") out[k] = where(model, v, false, false);
      else if (k === "orderBy") out[k] = orderBy(model, v);
      else if (k === "distinct") out[k] = Array.isArray(v) ? v.map((x) => renameOf(model, String(x))) : renameOf(model, String(v));
      else if (k === "by") out[k] = Array.isArray(v) ? v.map((x) => renameOf(model, String(x))) : renameOf(model, String(v));
      else if (k === "select") out[k] = select(model, v);
      else if (k === "include") out[k] = include(model, v);
      else if (k === "omit") {
        const o: Obj = {};
        for (const [f, flag] of Object.entries((v as Obj) ?? {})) {
          if (linkOf(model, f)) continue; // a join is not loaded unless asked for: omitting it is the default
          o[renameOf(model, f)] = flag;
        }
        out[k] = o;
      } else if (AGGREGATE_KEYS.has(k)) out[k] = v === true ? v : renameKeys(model, v);
      else out[k] = v;
    }
    if (rowsReturned && out.select === undefined) {
      const extra = defaultLinkIncludes(model, a.omit);
      if (Object.keys(extra).length) out.include = { ...((out.include as Obj) ?? {}), ...extra };
    }
    if (isObj(out.omit) && Object.keys(out.omit).length === 0) delete out.omit;
    return out;
  }

  /** The value under a relation key of select/include: `true` or nested args. */
  function nested(target: { type: string; isList: boolean }, v: unknown): unknown {
    if (v === true) {
      const extra = defaultLinkIncludes(target.type, undefined);
      return Object.keys(extra).length ? { include: extra } : true;
    }
    if (isObj(v)) return readArgs(target.type, v, true);
    return v;
  }

  function countSelect(model: string, v: unknown): unknown {
    if (!isObj(v) || !isObj(v.select)) return v;
    const sel: Obj = {};
    for (const [rel, rv] of Object.entries(v.select)) {
      const t = relationTarget(model, rel);
      sel[rel] = t && isObj(rv) && rv.where !== undefined ? { ...rv, where: where(t.type, rv.where) } : rv;
    }
    return { ...v, select: sel };
  }

  function select(model: string, s: unknown): unknown {
    if (!isObj(s)) return s;
    const out: Obj = {};
    for (const [k, v] of Object.entries(s)) {
      if (k === "_count") {
        out[k] = countSelect(model, v);
        continue;
      }
      const link = linkOf(model, k);
      if (link) {
        if (v) out[link.relation] = { select: { [link.key]: true } };
        continue;
      }
      const rel = relationTarget(model, k);
      if (rel) out[k] = nested(rel, v);
      else out[renameOf(model, k)] = v;
    }
    return out;
  }

  function include(model: string, s: unknown): unknown {
    if (!isObj(s)) return s;
    const out: Obj = {};
    for (const [k, v] of Object.entries(s)) {
      if (k === "_count") {
        out[k] = countSelect(model, v);
        continue;
      }
      const rel = relationTarget(model, k);
      out[k] = rel ? nested(rel, v) : v;
    }
    return out;
  }

  const dedupe = (ids: unknown[]): unknown[] => [...new Set(ids)];
  function linkWrite(model: string, key: string, link: LinkList, v: unknown, mode: "create" | "update"): Obj {
    const rows = (ids: unknown[]) => dedupe(ids).map((id) => ({ [link.key]: id }));
    if (Array.isArray(v)) return mode === "create" ? { create: rows(v) } : { deleteMany: {}, create: rows(v) };
    if (isObj(v) && Array.isArray(v.set) && Object.keys(v).length === 1) {
      return mode === "create" ? { create: rows(v.set) } : { deleteMany: {}, create: rows(v.set) };
    }
    if (isObj(v) && "push" in v && Object.keys(v).length === 1 && mode === "update") {
      const ids = Array.isArray(v.push) ? v.push : [v.push];
      return { createMany: { data: rows(ids), skipDuplicates: true } };
    }
    throw new TranslatedFieldError(`postgres-translated-fields: unsupported write to ${model}.${key}`);
  }

  function data(model: string, d: unknown, mode: "create" | "update"): unknown {
    if (Array.isArray(d)) return d.map((x) => data(model, x, mode));
    if (!isObj(d)) return d;
    const out: Obj = {};
    for (const [k, v] of Object.entries(d)) {
      const link = linkOf(model, k);
      if (link) {
        out[link.relation] = linkWrite(model, k, link, v, mode);
        continue;
      }
      const rel = relationTarget(model, k);
      if (rel && isObj(v)) out[k] = nestedWrite(rel.type, v);
      else out[renameOf(model, k)] = v;
    }
    return out;
  }

  function nestedWrite(model: string, w: Obj): Obj {
    const out: Obj = {};
    const each = (v: unknown, f: (x: Obj) => unknown) => (Array.isArray(v) ? v.map((x) => f(x as Obj)) : f(v as Obj));
    for (const [op, v] of Object.entries(w)) {
      if (op === "create") out[op] = data(model, v, "create");
      else if (op === "createMany") {
        manyWriteGuard(model, (v as Obj)?.data);
        out[op] = { ...(v as Obj), data: data(model, (v as Obj).data, "create") };
      } else if (op === "connectOrCreate") out[op] = each(v, (x) => ({ ...x, where: where(model, x.where, false, false), create: data(model, x.create, "create") }));
      else if (op === "update") {
        out[op] = each(v, (x) => (isObj(x) && "data" in x ? { ...x, where: where(model, x.where, false, false), data: data(model, x.data, "update") } : data(model, x, "update")));
      } else if (op === "updateMany") {
        out[op] = each(v, (x) => {
          manyWriteGuard(model, x.data);
          return { ...x, where: where(model, x.where), data: data(model, x.data, "update") };
        });
      } else if (op === "upsert") {
        out[op] = each(v, (x) => ({ ...x, where: where(model, x.where, false, false), create: data(model, x.create, "create"), update: data(model, x.update, "update") }));
      } else if (op === "connect" || op === "disconnect" || op === "set" || op === "delete") {
        out[op] = typeof v === "boolean" ? v : each(v, (x) => where(model, x, false, false));
      } else if (op === "deleteMany") {
        out[op] = typeof v === "boolean" ? v : each(v, (x) => where(model, x));
      } else out[op] = v;
    }
    return out;
  }

  function manyWriteGuard(model: string, d: unknown): void {
    for (const row of Array.isArray(d) ? d : [d]) {
      if (!isObj(row)) continue;
      for (const k of Object.keys(row)) {
        if (linkOf(model, k)) {
          throw new TranslatedFieldError(
            `postgres-translated-fields: ${model}.${k} is a join table on PostgreSQL and cannot be written by a createMany/updateMany; write it per row`,
          );
        }
      }
    }
  }

  function args(model: string, operation: string, a: unknown): unknown {
    if (!isObj(a)) {
      return ROW_OPERATIONS.has(operation) && Object.keys(defaultLinkIncludes(model, undefined)).length
        ? { include: defaultLinkIncludes(model, undefined) }
        : a;
    }
    const rows = ROW_OPERATIONS.has(operation);
    const out = readArgs(model, a, rows);
    if (MANY_WRITES.has(operation)) manyWriteGuard(model, a.data);
    if (a.data !== undefined) out.data = data(model, a.data, operation.startsWith("create") ? "create" : "update");
    if (operation === "upsert") {
      out.create = data(model, a.create, "create");
      out.update = data(model, a.update, "update");
    }
    return out;
  }

  /** A row of `model` back into its MongoDB shape. */
  function row(model: string, r: unknown): unknown {
    if (Array.isArray(r)) return r.map((x) => row(model, x));
    if (!isObj(r)) return r;
    const out: Obj = {};
    for (const [k, v] of Object.entries(r)) {
      if (AGGREGATE_KEYS.has(k) && isObj(v)) {
        const agg: Obj = {};
        for (const [f, fv] of Object.entries(v)) agg[legacyOfRenamed(model, f) ?? f] = fv;
        out[k] = agg;
        continue;
      }
      const legacyLink = legacyOfLink(model, k);
      if (legacyLink) {
        const [legacy, link] = legacyLink;
        out[legacy] = (Array.isArray(v) ? v : [])
          .map((x) => (x as Obj)[link.key] as string)
          .sort();
        continue;
      }
      const rel = relationTarget(model, k);
      if (rel) {
        out[k] = row(rel.type, v);
        continue;
      }
      out[legacyOfRenamed(model, k) ?? k] = v;
    }
    return out;
  }

  return {
    args,
    result(model: string, _operation: string, r: unknown): unknown {
      return row(model, r);
    },
  };
}
