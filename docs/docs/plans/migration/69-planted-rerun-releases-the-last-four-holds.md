# 69 — The planted re-runs that release ticket 68's last four holds

**What to build:** Ticket 68 landed the missing-relation sort fix (PR #52:
`src/lib/missing-relation-sort.ts` + the four sites, measurement in
`docs/docs/findings/M2-missing-relation-sorts-1202/`) and released the two `unit-assignments`
holds its m2-tenancy-people re-run proved. **Four holds remain in `scripts/held-routes.json`,
citing this ticket:** admin+manager `owners/:ownerId/units` and admin+manager
`reports/occupancy-vacancy`. Each is released only by ITS OWN lane re-run, from nothing, with a
planted building-less Unit — the coordinator's PR #52 review ruling (3 Dec 2026) accepted the
2-of-6 release on condition this ticket owns the rest.

**The owners/units pair** (m2-core-admin carries the admin route, m2-core-manager the manager
route): the plant must carry MORE than ticket 68's — an **Ownership pointing at the building-less
Unit** (clone one, `unitId` = the planted Unit, `ownerId` = an owner the lane's route table
queries), or `owners/:ownerId/units` returns no building-less row and proves nothing. Ticket 68's
`plant-building-less-unit.mjs` is the base; extend it behind an opt-in flag. KNOWN COST, measured
in PR #52: both lanes' declaration sets pin member counts to the fixture's 48 Units (e.g.
`GET /api/v1/admin/units /data/[]/building/id`, members: 48) and m2-core-admin's declared drift
is exact-sized — a 49th Unit moves those classes, so the lane needs its re-record cycle
(ticket 63's run1 → record → run2 pattern), with the moved classes measured, not waved through.
The manager scope (`buildingId IN (...)`) can never surface a building-less Unit on the manager
routes; the release rests on the admin arm exercising the site and the manager arm re-running
clean with the plant present, as PR #52 did for manager/unit-assignments.

**The occupancy-vacancy pair** (m2-admin-reports, m2-reports-manager): PR #51 owns those lanes'
current evidence — build on its landed state, not around it. The ticket-68 plant (Unit +
RentalProfile) suffices there: the report reads ALL units in PM scope.

**Blocked by:** PR #52 (the fix and the plant tooling). The reports pair also builds on PR #51's
landed lanes.

## Acceptance criteria

- [ ] The plant extended with the opt-in Ownership-on-the-planted-Unit arm, asserted landed
      (exactly one Ownership points at the building-less Unit), lane copies only
- [ ] m2-core-admin: two from-nothing PASS runs WITH the plant (comparator PASS exit 0 twice per
      run, stable); moved declared classes re-recorded with their members measured; declared
      drift re-asserted at its new exact size
- [ ] m2-core-manager: the same, on its own resources
- [ ] The two reports lanes: two from-nothing PASS runs each WITH the plant, on PR #51's landed
      lane state
- [ ] The four holds removed from `scripts/held-routes.json` in the same PR(s); gate line quoted
      with ref — each released hold is +1 COVERED
