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

- [ ] The two paginated sites read O(page) rows on the PostgreSQL arm via the two-block plan;
      the Mongo arm untouched, pinned by bytes as PR #52 pinned it
- [ ] Exact-output tests: page boundaries at `s < M`, `s = M`, `s > M`, both directions, empty
      missing block, all-missing block
- [ ] An affected lane re-run from nothing with a planted building-less Unit: two PASS runs
- [ ] `tsc` clean; harness boots
