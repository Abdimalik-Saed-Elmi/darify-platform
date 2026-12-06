# 70 — Bounded pagination for the missing-relation sorts

**What to build:** Ticket 68's fix made the two PAGINATED missing-relation sort sites —
`UnitAssignmentController.listUnitAssignments` and `OwnerProfileController.listOwnerUnits` —
fetch the WHOLE matching set per request on the PostgreSQL arm (drop `skip`/`take`, repartition
in memory, cut the page), because Prisma cannot express the NULLS placement for a LEFT JOIN NULL
(PR #52's measurement, arm P3). That is parity-first and correct, and O(matching Units of the
company) per page request on the PostgreSQL arm only. Fine at today's fixture and tenancy sizes;
not what we want under real traffic.

**The bounded algorithm (PR #52 review, 3 Dec 2026):** the page is the concatenation of two
contiguous, separately-pageable blocks, because the repartition only ever moves the
missing-building block to the front (ascending):

- `M = count(where AND buildingId: null)`
- missing block: `where AND buildingId: null`, `orderBy unitNumber asc`, `skip s`,
  `take max(0, min(l, M - s))`
- present block: `where AND buildingId: { not: null }`, the original orderBy,
  `skip max(0, s - M)`, `take l - (rows the missing block returned)`
- within each block the order is ALREADY identical on both engines (PR #52's measurement: the
  null-key group ties on the primary key and the secondary key decides, same on both), so the
  concatenation reproduces MongoDB's page exactly — membership and order — in O(page) rows.
- descending mirrors (present block first, missing block last), per `MONGO_MISSING_RELATION`.

Three queries per request instead of one unbounded fetch; the Mongo arm stays byte-identical
(it never left the single paged query). Prove equivalence against the post-fetch repartition on
a planted lane copy (both directions, page boundaries straddling `M`), pin with exact-output
tests beside `missing-relation-sort.test.ts`, and re-run an affected lane with the plant.

**Due:** before Phase 2 writes or any cutover traffic reaches these routes — the unbounded fetch
is acceptable only while the comparator is the main consumer.

**Blocked by:** PR #52 (the measurement and the sites as they now stand).

## Acceptance criteria

- [x] The two paginated sites read O(page) rows on the PostgreSQL arm via the two-block plan;
      the Mongo arm untouched, pinned by bytes as PR #52 pinned it
- [x] Exact-output tests: page boundaries at `s < M`, `s = M`, `s > M`, both directions, empty
      missing block, all-missing block
- [x] An affected lane re-run from nothing with a planted building-less Unit: two PASS runs
- [x] `tsc` clean; harness boots

## Outcome (6 December 2026, measured)

Evidence: `docs/docs/findings/M2-ticket70-bounded-pagination-1206/README.md`.

- **The design as planned, with the block predicate on the RELATION**: `missingRelationPagePlan` +
  `pageAcrossMissingRelation` in `src/lib/missing-relation-sort.ts`. Per request on PostgreSQL:
  `count(where)` and `count(where AND building is null)` in parallel, then at most two bounded
  `findMany`s (missing block / present block, the site's ORIGINAL orderBy, skip/take in the
  database), never one whose slice takes nothing. The blocks are cut by `building: { is: null }` /
  `isNot: null`, not `buildingId: null` - the same LEFT JOIN NULL the sort sees (PR #52 item 4).
  The MongoDB arm still runs its one paged query.
- **Rows read, on a planted lane copy (49 Units, 17 Ownerships of the planted owner)**: before,
  every PostgreSQL page read the whole matching set - 49 rows for a 1-row unit-assignments page,
  17 for a 1-row owners/units page; after, exactly the page (1, 2, 5, 9, 20 ...), 20 cases of 20
  within `limit`. Same pages, same order, same totals as MongoDB in all 20 (8 of them with the
  planted Unit in the page). MongoDB arm: 20 of 20 responses byte-identical before/after.
- Site-level tests written red first (18 of 18 red at origin/main, on the bound alone; parity
  already held), green after; a direction-flip sabotage turns 10 of them red.
- The sweep (`sweep-missing-relation-sorts.mjs`) knows the new `two-block` treatment and names a
  flipped direction and an FK-only block predicate.
- **Lanes, from nothing, twice each, planted**: m2-core-admin, m2-core-manager, m2-tenancy-people,
  m2-admin-reports and m2-reports-manager (every lane carrying one of the three call sites) - all ten
  builds exit 0 with every comparator report PASS, 0 undeclared, 0 stale; stability exit 0 for each
  pair. The reports lanes need ticket 78's backfill after the plant (without it they meet F11 on
  `reports/occupancy`, the same 20 keys ticket 69 recorded).
