# 77 — A `{ field: null }` filter misses a MISSING field on MongoDB (the occupancy snapshot loses a Unit)

**What to build:** `GET /api/v1/admin/reports/occupancy` answers **48 of 49 Units on MongoDB and 49
on PostgreSQL** as soon as the fixture holds a Unit whose optional `buildingId` is MISSING. The
cause is measured, not suspected (ticket 69's planted re-run of the m2-admin-reports lane,
`docs/docs/findings/M2-ticket69-planted-reruns-1203/admin-reports/`, and
`apps/api/scripts/m2/measure-missing-building-groupby.mjs`, which asks both engines directly):

| asked of both engines, same 49-Unit fixture | MongoDB | PostgreSQL |
|---|---|---|
| `unit.groupBy({ by: ["buildingId"] })` | 5 groups, one of them null, count 1, nothing lost | the same |
| `unit.count({ where: { buildingId: null } })` | **0** | **1** |
| `unit.count({ where: { buildingId: { isSet: false } } })` | **1** | (no such operator) |

`src/services/report/occupancy.service.ts` groups Units by `buildingId`, skips the null group in the
building loop, and then adds one row per Property under `{ AND: [unitWhere, { buildingId: null }] }` -
its own comment cites ADR-028 and the intent is plainly to INCLUDE those Units. On MongoDB that
second block matches nothing, so no row is added and `totals.total` stays 48; the report silently
loses a Unit, and `vacant` and `occupancyRate` are wrong with it (15 against 16, 0.6875 against
0.6735). **The PostgreSQL answer is the one the file intends**, which makes this unusual for this
programme: the arm that must change is the REFERENCE arm, so the change needs an owner's eye and not
just a patch.

It is the `isSet` family one level deeper than ticket 59's sweep: the site contains no `isSet`, so
`sweep-inline-isset.mjs` cannot see it. **Whatever is built here must also answer: where else does a
`{ field: null }` filter stand on an optional field whose MongoDB documents may omit it?** A sweep
that finds the class is worth more than a fix that finds one site.

Recorded as **F11** in `docs/docs/findings/BROKEN-81-CAUSES.md` (3 December 2026). F10 and ticket 76 are
the ticket-72 worker's (paged reads with no total order, landed on main in PR #58); this ticket and
its cause letter were renumbered off that collision, content unchanged.

**Blocked by:** nothing. **Blocking:** the release of `/api/v1/admin/reports/occupancy-vacancy`,
which is HELD in `scripts/held-routes.json` on this ticket's cause alone - that route's OWN
comparison is clean with a building-less Unit planted (49 rows, index 0 on both engines, proved in
ticket 69), but only PASS reports count toward COVERED and its lane cannot pass while a neighbouring
route in it answers two different totals.

## Acceptance criteria

- [ ] The two engines measured against each other on the predicate itself, both before and after the
      fix, with the measurement committed (extend `measure-missing-building-groupby.mjs`; it already
      reports the three numbers above and needs only the fixed arm)
- [ ] The fix carries an owner ruling or an ADR line saying which arm is right, because it changes
      the MongoDB arm's answer - the reference arm - and "preserve Mongo's behaviour" cannot mean
      preserving a Unit's disappearance from a report the same file sets out to include
- [ ] A sweep (or an extension of `sweep-inline-isset.mjs`) that NAMES every `{ field: null }`
      filter standing on an optional field of a model whose MongoDB documents may omit it, proved
      both ways with a plant: an unhandled site reddens it, a handled one does not
- [ ] The m2-admin-reports lane re-run FROM NOTHING, twice, WITH ticket 69's plant
      (`T69_PLANT_OWNERSHIP=1`), comparator PASS exit 0 - the run ticket 69 could not get
- [ ] `/api/v1/admin/reports/occupancy-vacancy` released from `scripts/held-routes.json` in the same
      PR, gate line quoted with its ref (+1 COVERED)
