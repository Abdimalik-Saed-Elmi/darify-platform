# Ticket 69: the holds, and the gate line with its ref

## The four ticket-69 holds, one line each

| Hold | What ticket 69 measured | Decision in this PR |
|---|---|---|
| `/api/v1/admin/owners/:ownerId/units` | The planted building-less Unit rides **index 0 of page 1 on BOTH engines**, 200/200, with the page cut after the repartition on the PostgreSQL arm; the lane re-ran from nothing TWICE, comparator PASS exit 0 each time, the declaration set re-recorded from the comparator's own `--record` run, the declared drift exactly as declared. | **RELEASED** |
| `/api/v1/manager/owners/:ownerId/units` | Compared in every one of its requests and the plant is **ABSENT on both engines** - `managerBuildingIdFilter` scopes Units to `buildingId IN (the manager's buildings)`, which no building-less Unit matches. The lane re-ran from nothing TWICE with the plant in its databases (Unit/Ownership/RentalProfile 49 each, same sha256 on the source copy and the compared side), comparator PASS exit 0 twice per build with the driver's own stability check. | **RELEASED** on PR #52's manager-scope ruling (the same discharge it accepted for `manager/unit-assignments`) |
| `/api/v1/manager/reports/occupancy-vacancy` | The same scope wall (`getOccupancyVacancyReport` applies `{ buildingId: { in: scope.buildingIds } }` for a scoped principal): the plant is absent from all 162 compared payloads on both engines (the run's own reports: reports-manager/run1/comparator-report-run1.json and reports-manager/run1/comparator-report-run2.json, with the census in reports-manager/run1/PLANT-IN-COMPARED-BODIES.txt). The lane re-ran from nothing TWICE with the plant present, comparator PASS exit 0 twice per build, stability exit 0, and the comparator's reads moved 0 of 59 collections. | **RELEASED** on the same ruling |
| `/api/v1/admin/reports/occupancy-vacancy` | The route's OWN comparison is clean with the plant visible - 49 rows, the planted Unit at index 0 on both engines. But its lane FAILS: 20 undeclared differences on the neighbouring `GET /api/v1/admin/reports/occupancy`, a second defect the plant exposed (F11 in `BROKEN-81-CAUSES.md`: a `{ field: null }` filter does not match a MISSING field on MongoDB, so the Unit vanishes from the snapshot on the MongoDB arm). Only PASS reports count toward COVERED, and declaring a live defect as expected breakage is not an option. | **STAYS HELD**, re-cited to TICKET 77 / F11 (docs/docs/plans/migration/77-null-filter-misses-a-missing-field.md, written in this PR) with the measured cause and the fix direction |

## The gate

`node scripts/coverage-across-refs.mjs`, run from this worktree. Three runs, as the house arithmetic
requires (PR #54's review ruling), so that the delta is attributed to this branch and not to
whatever else landed: run A is `origin/main` alone with this branch set aside, run B is the same ref
set plus this branch, and run C is run A's ref set with this branch's `held-routes.json` swapped in
and nothing else changed - the control that prices the hold removals by themselves.

| run | ref set | held file | IDENTICAL | held | **COVERED** | exit |
| --- | --- | --- | --- | --- | --- | --- |
| A | every ref, **this branch deleted** | origin/main (10 holds) | 443 | 10 of 10 | **442** | 0 |
| C | the same refs, this branch's held file only | this branch (7 holds) | 443 | 7 of 7 | **445** | 0 |
| B | those refs **plus this branch** (0f507883) | this branch (7 holds) | 443 | 7 of 7 | **445** | 0 |

> `COVERED (identical + owner-ruled - held):      445  <- the coverage number`   (run B, ref `fix/69-planted-reruns` at `0f507883`, `origin/main` at `6d250afe`)

**+3, and every one of them is a hold removal.** Run B = run C, so the four PASS reports this branch
commits add nothing to ANSWERING IDENTICALLY - those routes were already status-clean in other refs.
And ANSWERING IDENTICALLY was already 443 without this branch, not the 442 the ticket was briefed
with. Full outputs and the ref-aside technique: `gate/`.
