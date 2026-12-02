/**
 * ADR-018 compatibility shim, part 2 (ticket 55): fields the TRANSLATION ADDED, hidden from every
 * PostgreSQL query result, the same way part 1 (FROZEN_RESPONSE_OMIT, prisma-client-options.ts)
 * hides fields Phase 0 added.
 *
 * schema.postgres.prisma carries columns MongoDB never had: `legacyId` on all 146 shared models
 * (ADR-055: the ObjectId the row had in MongoDB) and `companyId` ADDED by ADR-054 on 9 child models
 * (LeaseTenant, PayrollLine, the four UtilityCompany*Settings, ...). Handlers return whole rows
 * (`findMany` with no `select`, `include: { tenants: true }`), so without this every frozen response
 * on PostgreSQL gains those fields and every M2 lane had to declare them as differences.
 *
 * THE LIST IS NOT HAND-KEPT. It is computed from the two generated clients' own data models: a
 * scalar field is hidden on PostgreSQL exactly when the SAME model in the MongoDB client has no
 * field of that name - EXCEPT the RENAMED_NOT_ADDED pairs below. So:
 *   - a field MongoDB has BY NAME can never be in it. That is true by name and false by value
 *     without the exception: on UtilityCompany, UtilityCustomer and UtilityBill the PostgreSQL
 *     `companyId` IS MongoDB's `parentCompanyId` under its ADR-054 name, so hiding it would hide the
 *     only copy of a value MongoDB had;
 *   - a column a later translation adds is hidden the day the Postgres client is regenerated,
 *     with nobody remembering to list it.
 * The MongoDB client is never given this option (src/lib/prisma.ts passes it only on the
 * SUKAAN_DB=postgres branch), so MongoDB behaviour is unchanged by construction.
 *
 * WHAT IT CANNOT TOUCH, BY CONSTRUCTION: a Prisma global omit removes top-level scalar fields of a
 * model from results. It never descends into a `Json` value. Audit images (AuditLog.oldData /
 * newData / metadata) and stored gateway payloads are Json values, so they are returned verbatim
 * even when they contain a key named `legacyId` or `companyId`. Writes and `where` filters are not
 * affected either: an omitted field can still be written and filtered on (ADR-054's guard filters).
 * A query that selects a field by name (`select: { legacyId: true }`) still gets it.
 *
 * Models that exist ONLY in the PostgreSQL client (the join tables that replaced Mongo id-arrays)
 * have no MongoDB counterpart to compare against and are left alone: no frozen body can contain
 * one as a row, because MongoDB had no such row.
 */

import { RENAMED_SCALARS } from "./postgres-translated-fields";

/** The slice of a generated client's `Prisma.dmmf.datamodel` this needs. */
export interface DatamodelLike {
  models: ReadonlyArray<{ name: string; fields: ReadonlyArray<{ name: string; kind: string }> }>;
}

export type OmitConfig = Record<string, Record<string, true>>;

/** Prisma's global-omit key for a model: the model name with its first letter lowered. */
export const omitKeyOf = (modelName: string): string => modelName.charAt(0).toLowerCase() + modelName.slice(1);

/**
 * RENAMED, NOT ADDED: PostgreSQL field -> the MongoDB field it carries the value of (ADR-054;
 * scripts/m2/utility-billing-opaque-ids.json `renamed`). These are NEVER omitted. Their Mongo shape
 * (`companyId` -> `parentCompanyId` on returned rows, and the args the other way) is restored by the
 * translation seam of PR #28, src/lib/postgres-translated-fields.ts (RENAMED_SCALARS), which runs
 * on the same PostgreSQL client. If this omit stripped them first, that translator would have
 * nothing to rename and `parentCompanyId` would vanish from PostgreSQL rows. Pinned against both
 * schemas by translation-added-omit.test.ts and postgres-translated-fields.merged.test.ts.
 *
 * ONE SOURCE OF TRUTH, AND THE DIRECTIONS ARE OPPOSITE. RENAMED_SCALARS maps MONGO name -> POSTGRES
 * name ({ parentCompanyId: "companyId" }). This map is keyed POSTGRES name -> MONGO name
 * ({ companyId: "parentCompanyId" }), because translationAddedOmit walks PostgreSQL fields. So this
 * is an explicit INVERSION of RENAMED_SCALARS, never a reuse of it: both are
 * Record<string, Record<string, string>>, so passing RENAMED_SCALARS here unchanged would type-check
 * and silently re-hide `companyId` (the lookup would ask for "companyId" among Mongo-name keys).
 */
export const RENAMED_NOT_ADDED: Readonly<Record<string, Readonly<Record<string, string>>>> = invertRenames(RENAMED_SCALARS);

/** { Model: { mongoName: pgName } } -> { Model: { pgName: mongoName } }; refuses a collision. */
export function invertRenames(
  mongoToPg: Readonly<Record<string, Readonly<Record<string, string>>>>,
): Readonly<Record<string, Readonly<Record<string, string>>>> {
  const out: Record<string, Record<string, string>> = {};
  for (const [model, renames] of Object.entries(mongoToPg)) {
    for (const [mongoName, pgName] of Object.entries(renames)) {
      if ((out[model] ??= {})[pgName] !== undefined) throw new Error(`invertRenames: ${model}.${pgName} is the target of two renames`);
      out[model][pgName] = mongoName;
    }
  }
  return out;
}

/**
 * Every scalar field of a PostgreSQL model that the MongoDB model of the same name does not have,
 * except RENAMED_NOT_ADDED, keyed the way Prisma's global `omit` option is keyed.
 */
export function translationAddedOmit(postgres: DatamodelLike, mongo: DatamodelLike): OmitConfig {
  const mongoFields = new Map(mongo.models.map((m) => [m.name, new Set(m.fields.map((f) => f.name))]));
  const out: OmitConfig = {};
  for (const model of postgres.models) {
    const had = mongoFields.get(model.name);
    if (!had) continue;
    for (const field of model.fields) {
      if (field.kind === "object") continue; // a relation is not a column
      if (had.has(field.name)) continue;
      if (RENAMED_NOT_ADDED[model.name]?.[field.name]) continue; // a Mongo value under a new name
      (out[omitKeyOf(model.name)] ??= {})[field.name] = true;
    }
  }
  return out;
}

/**
 * THE STALE-CLIENT GUARD. A Postgres client generated from an old schema, or a "Postgres" client that
 * is really the Mongo schema, makes the derivation above find nothing, and the shim would silently
 * no-op. So on the PostgreSQL branch src/lib/prisma.ts calls this at startup: every model shared by
 * the two clients must have `legacyId` hidden (ADR-055 puts it on every one), or the app refuses to
 * start, naming the models.
 */
export function assertShimCoversEveryModel(omit: OmitConfig, postgres: DatamodelLike, mongo: DatamodelLike): void {
  const mongoNames = new Set(mongo.models.map((m) => m.name));
  const shared = postgres.models.filter((m) => mongoNames.has(m.name)).map((m) => m.name);
  const missing = shared.filter((m) => omit[omitKeyOf(m)]?.legacyId !== true);
  if (!shared.length || missing.length) {
    throw new Error(
      `ADR-018 shim (ticket 55): the PostgreSQL client does not hide legacyId on ${missing.length || "any"} of ` +
        `${shared.length} shared model(s)${missing.length ? ` (${missing.slice(0, 10).join(", ")}${missing.length > 10 ? ", ..." : ""})` : ""}. ` +
        "The client is stale or was not generated from schema.postgres.prisma; run " +
        "`prisma generate --schema prisma/schema.postgres.prisma`. Refusing to start rather than leak translation columns.",
    );
  }
}

/** Part 1 and part 2 together, per model: neither list can un-hide a field of the other. */
export function mergeOmit(...configs: ReadonlyArray<Readonly<Record<string, Readonly<Record<string, true>>>>>): OmitConfig {
  const out: OmitConfig = {};
  for (const config of configs) {
    for (const [model, fields] of Object.entries(config)) out[model] = { ...(out[model] ?? {}), ...fields };
  }
  return out;
}
