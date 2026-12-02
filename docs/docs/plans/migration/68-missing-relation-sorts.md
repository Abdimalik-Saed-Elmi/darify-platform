# 68 — Sorting through an optional to-one relation: where does a missing building go?

**What to build:** Four sites sort Units by `{ building: { name } }` over Unit's OPTIONAL
building (`OwnerProfileController.ts:269`, `UnitAssignmentController.ts:388`,
`bulk-invoice-generate.service.ts:289`, `occupancy-vacancy.service.ts:73`). Ticket 63's seam
cannot express NULL placement on a relation's field, so a Unit with `buildingId` null
(ADR-028 allows it) sorts first on MongoDB and last on PostgreSQL. **Six COVERED routes ride
on those sites** (owners/:ownerId/units ×2, unit-assignments ×2, reports/occupancy-vacancy
×2) — held in `scripts/held-routes.json` citing this ticket until its re-run is clean; no
lane fixture has yet contained a building-less Unit, so the comparisons never exercised it.

**Shaped like ticket 63:** measure MongoDB's placement of the missing relation BOTH
directions on a lane copy (plant a building-less Unit — the fixture has none); fix in the
four services (the seam cannot reach it — likely a two-key orderBy or an explicit nulls on
the relation scalar where Prisma allows it, else a post-fetch stable sort matching the
measurement); pin the Mongo arm; sweep for further optional to-one sort sites with an N+1
plant; prove by re-running an affected lane with a planted building-less Unit, both engines
agreeing; release the six holds in the same PR.

**Blocked by:** PR #46 (ticket 63's seam and sweep are its baseline).

## Acceptance criteria

- [ ] MongoDB's missing-relation placement measured both directions, committed
- [ ] The four sites fixed; Mongo arm byte-identical, pinned; `tsc` clean; harness boots
- [ ] The sweep (optional to-one relation sorts) committed with its N+1 plant
- [ ] An affected lane re-run WITH a planted building-less Unit: statuses and content agree
      on both engines, two PASS runs — the plant is the point, since no natural fixture row
      exercises the defect
- [ ] The six holds released in the same PR; gate line quoted with ref
