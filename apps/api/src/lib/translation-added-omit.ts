/**
 * ADR-018 compatibility shim, part 2 (ticket 55): fields the TRANSLATION ADDED, hidden from every
 * PostgreSQL query result, the same way part 1 (FROZEN_RESPONSE_OMIT, prisma-client-options.ts)
 * hides fields Phase 0 added.
 *
 * schema.postgres.prisma carries columns MongoDB never had - `legacyId` on every model (ADR-055:
 * the ObjectId the row had in MongoDB) and the `companyId` ADR-054 denormalises onto child rows
 * (LeaseTenant, UtilityBill, PayrollLine, ...). Handlers return whole rows (`findMany` with no
 * `select`, `include: { tenants: true }`), so without this every frozen response on PostgreSQL
 * gains those fields and every M2 lane had to declare them as differences.
 *
 * THE LIST IS NOT HAND-KEPT. It is computed from the two generated clients' own data models: a
 * scalar field is hidden on PostgreSQL exactly when the SAME model in the MongoDB client has no
 * field of that name. So:
 *   - it strips only what MongoDB never had (a field MongoDB has can never be in it), and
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

/** The slice of a generated client's `Prisma.dmmf.datamodel` this needs. */
export interface DatamodelLike {
  models: ReadonlyArray<{ name: string; fields: ReadonlyArray<{ name: string; kind: string }> }>;
}

export type OmitConfig = Record<string, Record<string, true>>;

/** Prisma's global-omit key for a model: the model name with its first letter lowered. */
export const omitKeyOf = (modelName: string): string => modelName.charAt(0).toLowerCase() + modelName.slice(1);

/**
 * Every scalar field of a PostgreSQL model that the MongoDB model of the same name does not have,
 * keyed the way Prisma's global `omit` option is keyed.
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
      (out[omitKeyOf(model.name)] ??= {})[field.name] = true;
    }
  }
  return out;
}

/** Part 1 and part 2 together, per model: neither list can un-hide a field of the other. */
export function mergeOmit(...configs: ReadonlyArray<Readonly<Record<string, Readonly<Record<string, true>>>>>): OmitConfig {
  const out: OmitConfig = {};
  for (const config of configs) {
    for (const [model, fields] of Object.entries(config)) out[model] = { ...(out[model] ?? {}), ...fields };
  }
  return out;
}
