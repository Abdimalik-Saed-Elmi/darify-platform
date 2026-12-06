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

/*
 * Ticket 70 - THE BOUNDED SUCCESSOR for the PAGINATED sites. mongoMissingRelationOrder needs the
 * WHOLE matching set before it can cut a page, so a paginated site that used it read
 * O(matching rows) per request on PostgreSQL. It does not have to: MongoDB's page is the
 * concatenation of two contiguous, separately-pageable blocks - the rows whose relation is
 * MISSING and the rows whose relation is PRESENT - in the order MONGO_MISSING_RELATION says
 * (ascending: missing block first; descending: present block first). Within each block the
 * two engines already order alike (the measurement behind mongoMissingRelationOrder), so
 * paging each block on its own, with the site's ORIGINAL orderBy, and concatenating reproduces
 * the repartitioned page exactly - membership and order - while reading at most `take` rows.
 *
 * The cost is one extra count (the missing block's size) and at most two bounded fetches,
 * which never overlap: a page that lies wholly inside one block fetches only that block.
 */

/** One block's share of a page: the rows to skip inside the block and how many to take. */
export type BlockSlice = { skip: number; take: number };

/** Which block comes first, and the slice of each block the page covers. */
export type MissingRelationPagePlan = {
  first: "missing" | "present";
  missing: BlockSlice;
  present: BlockSlice;
};

/**
 * Plan the page [skip, skip + take) over the concatenation of the two blocks. PURE.
 * `totalCount` counts both blocks, `missingCount` the missing one (counted by the RELATION,
 * not the foreign key - see mongoMissingRelationOrder). A count read under a concurrent write
 * can exceed its total; the present block is then clamped at zero rather than going negative.
 * A non-finite `skip` or `take` throws a RangeError (it would otherwise plan an empty page).
 */
export function missingRelationPagePlan(args: {
  skip: number;
  take: number;
  missingCount: number;
  totalCount: number;
  direction: "asc" | "desc";
}): MissingRelationPagePlan {
  // Ticket 70 review: NaN slices fail every `> 0` test, so a NaN take used to plan an EMPTY page
  // silently. A non-finite skip or take is the caller's bug; say so.
  for (const k of ["skip", "take"] as const) {
    if (!Number.isFinite(args[k])) throw new RangeError(`missingRelationPagePlan: ${k} must be a finite number, got ${args[k]}`);
  }
  const skip = Math.max(0, Math.trunc(args.skip));
  const take = Math.max(0, Math.trunc(args.take));
  const missingCount = Math.max(0, args.missingCount);
  const presentCount = Math.max(0, args.totalCount - missingCount);
  const first = MONGO_MISSING_RELATION[args.direction] === "first" ? "missing" : "present";
  const firstCount = first === "missing" ? missingCount : presentCount;
  const firstTake = Math.max(0, Math.min(take, firstCount - skip));
  const firstSlice: BlockSlice = { skip: firstTake > 0 ? skip : 0, take: firstTake };
  const secondSlice: BlockSlice = { skip: Math.max(0, skip - firstCount), take: take - firstTake };
  return first === "missing"
    ? { first, missing: firstSlice, present: secondSlice }
    : { first, missing: secondSlice, present: firstSlice };
}

/**
 * Read one page in MongoDB's missing-relation order with at most `take` rows fetched.
 * `fetchBlock(block, slice)` must run the site's own query, ORIGINAL orderBy unchanged,
 * restricted to that block (missing: the relation `is: null`; present: `isNot: null`) and
 * cut by `slice` in the database. A block whose slice takes nothing is never fetched.
 */
export async function pageAcrossMissingRelation<T>(args: {
  skip: number;
  take: number;
  missingCount: number;
  totalCount: number;
  direction: "asc" | "desc";
  fetchBlock: (block: "missing" | "present", slice: BlockSlice) => Promise<T[]>;
}): Promise<T[]> {
  const plan = missingRelationPagePlan(args);
  const order: Array<"missing" | "present"> = plan.first === "missing" ? ["missing", "present"] : ["present", "missing"];
  const blocks = await Promise.all(
    order.map((block) => (plan[block].take > 0 ? args.fetchBlock(block, plan[block]) : Promise.resolve([] as T[]))),
  );
  return blocks.flat();
}
