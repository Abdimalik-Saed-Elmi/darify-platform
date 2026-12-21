/*
 * Data import, step 3: turns one source row into one PostgreSQL row, or says why it cannot.
 *
 * Pure. What each column is comes from the declaration and the two schemas; nothing is listed here a
 * second time. A value is carried as it is, except that an id is translated. A value PostgreSQL cannot
 * hold refuses its row: it is never rounded, cut, defaulted or emptied to make it fit.
 */
import type { PrismaField, PrismaSchema } from "../../../src/architecture/prisma-schema";
import { kindOfLink } from "../counts/plan";
import {
  ID_INSIDE,
  NEVER_WRITTEN,
  NO_ROW,
  type Declaration,
  type SiblingTarget,
} from "../declaration";
import { isOldId, newId, oldIdsIn, translateInside } from "./ids";
import type { Rules } from "./rules";

export type Reason =
  | "missing-parent"
  /** A child of a refused row, counted apart: correcting the parent corrects it too. */
  | "parent-refused"
  /** The id is in none, or in more than one, of the tables it may name. */
  | "ambiguous-target"
  | "required-missing"
  | "bad-enum"
  | "bad-type"
  | "bad-number"
  | "check-failed"
  | "duplicate"
  /** Two live rent invoices bill the same days of one lease. */
  | "duplicate-period"
  | "too-long"
  | "nul-character"
  | "list-member-missing";

export interface Link {
  /** The model the id names, when no other column decides it. */
  target?: string;
  /** The source field that decides it, and what each of its values means. */
  by?: string;
  to?: Readonly<Record<string, SiblingTarget>>;
  unknownIsCarried?: boolean;
}

export interface Column {
  name: string;
  /** The PostgreSQL column. */
  column: string;
  /** The source field; "_id" for the id. */
  source: string;
  type: string;
  isList: boolean;
  isOptional: boolean;
  /** The source holds an ObjectId, not text. */
  isObjectId: boolean;
  /** The schema's own default, when it is a plain value. */
  standard?: unknown;
  takesDefault: boolean;
  link?: Link;
  idsInside: boolean;
  unsettled: boolean;
  /** Written empty, then set in the second pass: its target loads later and PostgreSQL checks it. */
  second: boolean;
  derived?: { via: string; take: string };
  /** PostgreSQL checks that the row it names is there. */
  hasForeignKey: boolean;
  /** A relation to a field that is not an id, such as a feature's key. PostgreSQL checks it. */
  natural?: { model: string; field: string };
}

export interface RowPlan {
  model: string;
  collection: string;
  table: string;
  /** Every column that is written, except `legacy_id`. */
  columns: Column[];
  enums: Readonly<Record<string, ReadonlySet<string>>>;
}

export type SourceRow = Record<string, unknown>;

export interface Refusal {
  model: string;
  oldId: string;
  /** For one member of a list: its old id. The row itself is not refused. */
  item?: string;
  companyOldId?: string;
  reason: Reason;
  column?: string;
  /** The old id a bad link pointed at. */
  pointsTo?: string;
  index?: string;
}
/** Loaded, and listed because it is not quite an ordinary row. */
export interface Kept {
  model: string;
  oldId: string;
  column: string;
  kind:
    | "target-deleted"
    | "free-text-kind"
    /** It holds an id, under a kind that names no row here. */
    | "no-row-kind"
    | "not-an-id"
    | "set-empty"
    | "take-default";
  target?: string;
  targetOldId?: string;
}

function standardOf(field: PrismaField): unknown {
  const m = /@default\((?:"([^"]*)"|(true|false)|(-?\d+(?:\.\d+)?)|([A-Z]\w*))\)/.exec(
    field.attributes,
  );
  if (!m) return undefined;
  const [, words, flag, number, name] = m;
  if (words !== undefined) return field.type === "Json" ? JSON.parse(words) : words;
  if (flag) return flag === "true";
  return number === undefined ? name : Number(number);
}

const TYPES: readonly string[] = ["String", "Boolean", "DateTime", "Float", "Int", "Json"];

/** How every loaded model's rows are made. Throws on anything the declaration does not settle. */
export function rowPlans(
  d: Declaration,
  postgres: PrismaSchema,
  prepared: PrismaSchema,
  enumValues: Readonly<Record<string, readonly string[]>>,
): Map<string, RowPlan> {
  const declaredTarget = new Map(
    Object.entries(d.idsByTarget).flatMap(([model, columns]) => columns.map((c) => [c, model])),
  );
  const enums = Object.fromEntries(
    Object.entries(enumValues).map(([name, list]) => [name, new Set(list)]),
  );
  const plans = new Map<string, RowPlan>();
  for (const model of [...d.tables.live, ...Object.keys(d.tables.prepared)]) {
    const target = postgres.models.get(model)!;
    const source = new Map(prepared.models.get(model)!.fields.map((f) => [f.name, f]));
    /** Column -> the model and the field of it that PostgreSQL checks it against. */
    const relations = new Map(
      target.fields.flatMap((f) =>
        (f.relationFields ?? []).map((name, i) => [
          name,
          { model: f.type, field: f.relationReferences![i] },
        ]),
      ),
    );
    const columns: Column[] = [];
    for (const field of target.fields) {
      const label = `${model}.${field.name}`;
      if (postgres.models.has(field.type) || field.name === "legacyId") continue;
      if (d.generated.includes(label)) continue;
      if (!TYPES.includes(field.type) && !(field.type in enums))
        throw new Error(`no conversion is written for ${label}, a ${field.type}`);
      const derived = d.derived[label];
      const name = d.renames[label] ?? field.name;
      const from = source.get(name);
      if (!from && !derived) throw new Error(`${label} has no source field`);
      const relation = relations.get(field.name);
      const sibling = d.idsBySibling[label];
      const names = relation?.field === "id" ? relation.model : declaredTarget.get(label);
      let link: Link | undefined;
      if (names) link = { target: names };
      else if (sibling)
        link = {
          by: d.renames[`${model}.${sibling.by}`] ?? sibling.by,
          to: sibling.to,
          unknownIsCarried: Boolean(sibling.unknownIsCarried),
        };
      columns.push({
        name: field.name,
        column: /@map\("(\w+)"\)/.exec(field.attributes)?.[1] ?? field.name,
        source: field.name === "id" ? "_id" : name,
        type: field.type,
        isList: field.isList,
        isOptional: field.isOptional,
        isObjectId: Boolean(from?.attributes.includes("@db.ObjectId")),
        standard: standardOf(field),
        takesDefault: label in d.takesDefault,
        link,
        idsInside: label in d.idsInside,
        unsettled: label in d.unsettled,
        second: label in d.deferred && Boolean(relation),
        derived,
        hasForeignKey: Boolean(relation),
        natural: relation && relation.field !== "id" ? relation : undefined,
      });
    }
    const { collection } = prepared.models.get(model)!;
    plans.set(model, { model, collection, table: target.collection, columns, enums });
  }
  return plans;
}

/** An id as 24 hex digits, or undefined when the value is not one. */
export function hexOf(value: unknown): string | undefined {
  const id = value as { _bsontype?: string; toHexString?: () => string } | null;
  if (id?._bsontype === "ObjectId") return id.toHexString!();
  return typeof value === "string" && isOldId(value) ? value.toLowerCase() : undefined;
}
const isObjectId = (value: unknown) =>
  (value as { _bsontype?: string } | null)?._bsontype === "ObjectId";

/** The old id of a row, or undefined when it has none: such a row cannot be imported at all. */
export const oldIdOf = (row: SourceRow): string | undefined =>
  isObjectId(row._id) ? hexOf(row._id) : undefined;

/** Every old id in the row that the conversion has to know about. */
export function idsToLookUp(plan: RowPlan, row: SourceRow): string[] {
  const ids: string[] = [];
  for (const column of plan.columns) {
    const value = row[column.source];
    if (value === undefined || value === null || column.source === "_id") continue;
    if (column.idsInside || column.link?.to) ids.push(...oldIdsIn(value));
    if (column.link)
      for (const item of Array.isArray(value) ? value : [value]) {
        const hex = hexOf(item);
        if (hex) ids.push(hex);
      }
  }
  return ids;
}

export interface Known {
  /** The imported models that have a source row with this old id. */
  modelsWith(oldId: string): readonly string[];
  isRefused(model: string, oldId: string): boolean;
  /** Not all its rows are decided yet: this model itself, or one that loads later. */
  isLater(model: string): boolean;
  /** For a column taken from the parent row: its value there. */
  fromParent(model: string, oldId: string, take: string): string | undefined;
}

type Fault = Pick<Refusal, "reason" | "column" | "pointsTo">;
export type Converted =
  { row: Record<string, unknown>; kept: Kept[]; refusal?: undefined } | { refusal: Fault };

class Refused extends Error {
  constructor(
    readonly reason: Reason,
    readonly pointsTo?: string,
  ) {
    super(reason);
  }
}
/** The source is not what the declaration says. Nothing is guessed: the import stops. */
export class NotCovered extends Error {}

function text(value: string): string {
  if (value.includes("\u0000")) throw new Refused("nul-character");
  return value;
}

function json(value: unknown): unknown {
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "string") return text(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Refused("bad-number");
    return value;
  }
  if (Array.isArray(value)) return value.map(json);
  if (typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype)
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [text(key), json(item)]));
  const bson = (value as { _bsontype?: string } | undefined)?._bsontype;
  throw new Refused(bson === "Long" || bson === "Decimal128" ? "bad-number" : "bad-type");
}

const FIRST_DATE = Date.parse("0001-01-01T00:00:00Z");
const LAST_DATE = Date.parse("9999-12-31T23:59:59.999Z");

/** One value that is there, as PostgreSQL will hold it. */
function plain(plan: RowPlan, type: string, value: unknown): unknown {
  if (type in plan.enums) {
    if (typeof value !== "string" || !plan.enums[type].has(value)) throw new Refused("bad-enum");
    return value;
  }
  switch (type) {
    case "Boolean":
      if (typeof value !== "boolean") throw new Refused("bad-type");
      return value;
    case "DateTime":
      if (!(value instanceof Date && value.getTime() >= FIRST_DATE && value.getTime() <= LAST_DATE))
        throw new Refused("bad-type");
      return value.toISOString();
    case "Float":
      if (typeof value !== "number" || !Number.isFinite(value)) throw new Refused("bad-number");
      // JSON text has no -0; as text PostgreSQL reads it back exactly.
      return Object.is(value, -0) ? "-0" : value;
    case "Int":
      if (
        !Number.isInteger(value) ||
        (value as number) < -2147483648 ||
        (value as number) > 2147483647
      )
        throw new Refused("bad-number");
      return value;
    case "Json":
      return json(value);
    default:
      if (typeof value !== "string") throw new Refused("bad-type");
      return text(value);
  }
}

export function convert(plan: RowPlan, row: SourceRow, known: Known, rules: Rules): Converted {
  const { model } = plan;
  const oldId = oldIdOf(row);
  if (!oldId) return { refusal: { reason: "bad-type", column: "id" } };
  const out: Record<string, unknown> = { legacy_id: oldId };
  const kept: Kept[] = [];
  const keep = (column: Column, kind: Kept["kind"], target?: string, targetOldId?: string) =>
    kept.push({ model, oldId, column: column.name, kind, target, targetOldId });

  /** The new id of the row that `hex` names, or what the rules say when there is none. */
  const follow = (column: Column, hex: string, targets: readonly string[]): string | null => {
    const found = known.modelsWith(hex).filter((m) => targets.includes(m));
    if (found.length > 1) throw new Refused("ambiguous-target", hex);
    if (found.length === 1) {
      if (!known.isLater(found[0]) && known.isRefused(found[0], hex))
        throw new Refused("parent-refused", hex);
      return column.second ? null : newId(found[0], hex);
    }
    const kind = kindOfLink(`${model}.${column.name}`, targets);
    if (kind === "ambiguous") throw new Refused("ambiguous-target", hex);
    if (kind === "history" && !column.hasForeignKey) {
      keep(column, "target-deleted", targets[0], hex);
      return newId(targets[0], hex);
    }
    if (rules.action(model, column.name, "missing-parent") !== "set-empty")
      throw new Refused("missing-parent", hex);
    keep(column, "set-empty", targets[0], hex);
    return null;
  };

  const inside = (value: unknown): unknown =>
    translateInside(value, (hex) => {
      const found = known.modelsWith(hex);
      if (found.length > 1) throw new Refused("ambiguous-target", hex);
      return found.length ? newId(found[0], hex) : undefined;
    });

  const linked = (column: Column, link: Link, value: unknown): unknown => {
    if (isObjectId(value) !== column.isObjectId) throw new Refused("bad-type");
    if (!isObjectId(value) && typeof value !== "string") throw new Refused("bad-type");
    if (typeof value === "string") text(value);
    const hex = hexOf(value);
    const label = `${model}.${column.name}`;
    let targets: readonly string[];
    if (link.target) targets = [link.target];
    else {
      const kind = row[link.by!];
      const to = typeof kind === "string" ? new Map(Object.entries(link.to!)).get(kind) : undefined;
      if (to === undefined) {
        if (!link.unknownIsCarried)
          throw new NotCovered(`${label}: a value of ${link.by} is not declared`);
        keep(column, "free-text-kind");
        return value;
      }
      if (to === NEVER_WRITTEN) throw new NotCovered(`${label} holds an id where none is written`);
      if (to === NO_ROW) {
        if (hex || oldIdsIn(value).length) keep(column, "no-row-kind");
        return value;
      }
      if (to === ID_INSIDE) return inside(value);
      targets = typeof to === "string" ? [to] : to;
      // The audit log also holds words here, such as "unknown".
      if (!hex && label === "AuditLog.entityId") {
        keep(column, "not-an-id");
        return value;
      }
    }
    // What it holds instead of an id is not repeated in the refusal.
    if (!hex) throw new Refused("missing-parent");
    return follow(column, hex, targets);
  };

  const valueOf = (column: Column): unknown => {
    if (column.name === "id") return newId(model, oldId);
    if (column.derived) {
      const via = plan.columns.find((c) => c.name === column.derived!.via)!;
      const parent = hexOf(row[via.source]);
      const parentModel = via.link!.target!;
      if (!parent) throw new Refused("missing-parent");
      const value = known.fromParent(parentModel, parent, column.derived.take);
      if (value) return value;
      throw new Refused(
        known.isRefused(parentModel, parent) ? "parent-refused" : "missing-parent",
        parent,
      );
    }
    const value = row[column.source];
    if (value === undefined || value === null) {
      // A list that was never written is an empty list to the application.
      if (column.isList) return [];
      if (column.takesDefault) return column.standard ?? null;
      if (column.isOptional) return null;
      if (rules.action(model, column.name, "required-missing") !== "take-default")
        throw new Refused("required-missing");
      keep(column, "take-default");
      return column.standard;
    }
    if (column.unsettled)
      throw new NotCovered(`${model}.${column.name} has a value and nothing says what it names`);
    const one = (item: unknown): unknown => {
      if (column.link) return linked(column, column.link, item);
      const done = plain(plan, column.type, item);
      return column.idsInside ? inside(done) : done;
    };
    if (!column.isList) return one(value);
    if (!Array.isArray(value)) throw new Refused("bad-type");
    return value.map(one);
  };

  let fault: Fault | undefined;
  for (const column of plan.columns) {
    try {
      out[column.column] = valueOf(column);
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      // One line per row: its first fault, but a fault of its own before one of its parent's.
      if (!fault || (fault.reason === "parent-refused" && error.reason !== "parent-refused"))
        fault = {
          reason: error.reason,
          column: column.name,
          ...(error.pointsTo ? { pointsTo: error.pointsTo } : {}),
        };
    }
  }
  return fault ? { refusal: fault } : { row: out, kept };
}
