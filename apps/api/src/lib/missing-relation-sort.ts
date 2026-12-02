/*
 * Ticket 68 - WHERE A MISSING TO-ONE RELATION SORTS.
 *
 * Four read sites sort Units by `{ building: { name } }` over Unit's OPTIONAL building
 * (ADR-028: a Unit may have no building). MongoDB treats the absent relation as the lowest
 * value - MISSING FIRST ascending, MISSING LAST descending - measured, not assumed, in
 * docs/docs/findings/M2-missing-relation-sorts-1202/measure-missing-relation-sort.json
 * (both directions, the generated client and the raw driver agreeing). PostgreSQL's LEFT
 * JOIN yields NULL for the absent relation and sorts it by its default (NULLS LAST
 * ascending, NULLS FIRST descending) - the exact opposite on both directions.
 *
 * Ticket 63's seam (the orderBy walk in postgres-translated-fields.ts) CANNOT express this:
 * Prisma accepts `{ sort, nulls }` only on an optional scalar or enum of the model itself,
 * and the same measurement's P3 arm records Prisma 6.12 REJECTING `nulls` on a required
 * field reached through the optional relation. So the four sites repartition POST-FETCH, on
 * the PostgreSQL arm only (each call is guarded by `usePostgres`; the MongoDB arm's query
 * and result path are untouched, pinned byte-for-byte by the ticket's before/after capture).
 *
 * This function is PURE and STABLE: rows whose relation is missing are moved, as one block
 * in their fetched order, to where MongoDB puts them; every other row keeps its fetched
 * order. Within the missing block both engines already agree (the primary key ties at
 * null/missing on both, so the secondary keys decided the fetched order), and among the
 * present rows the engines already agreed before this ticket - only the null placement
 * differed - so moving the block is the WHOLE repair.
 */

/** MongoDB's measured placement of a missing to-one relation under each direction. */
export const MONGO_MISSING_RELATION: Readonly<Record<"asc" | "desc", "first" | "last">> = {
  asc: "first",
  desc: "last",
};

/**
 * Reorder `rows` (fetched from PostgreSQL in its default order) so the rows whose optional
 * to-one relation is missing sit where MongoDB's sort puts them. Stable on both partitions.
 *
 * THE PREDICATE IS THE RELATION OBJECT, NOT THE FOREIGN KEY: every call site passes
 * `row.building === null` (or `row.unit.building === null`), never `buildingId === null`.
 * The sort key the engines disagree on is the JOINED field, and a dangling reference (a
 * buildingId pointing at no Building - MongoDB never enforced it) yields the same LEFT JOIN
 * NULL as a null buildingId: only the relation-object test mirrors what the database sorted.
 * (PR #52 review item 4 pinned this choice.)
 */
export function mongoMissingRelationOrder<T>(
  rows: readonly T[],
  relationIsMissing: (row: T) => boolean,
  direction: "asc" | "desc",
): T[] {
  const missing: T[] = [];
  const present: T[] = [];
  for (const row of rows) (relationIsMissing(row) ? missing : present).push(row);
  return MONGO_MISSING_RELATION[direction] === "first"
    ? [...missing, ...present]
    : [...present, ...missing];
}
