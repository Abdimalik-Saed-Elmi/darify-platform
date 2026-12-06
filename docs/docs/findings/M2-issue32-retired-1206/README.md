# Issue #32 retired, route by route (6 Dec 2026)

**Owner's ruling, 6 Dec:** "retire it per route, after a check - remove each entry from
`scripts/owner-ruled-differences.json` only where a committed post-backfill PASS report shows it
identical. A route that still differs keeps the ruling."

## The check, per route

Both routes were checked against committed reports taken after ticket 78's backfill, on a fixture
the gate measured as normalised. Every request on the route answers 200 on both engines with 0
differences, in every report named.

| Route | Reports (all verdict PASS) | Requests | Result |
|---|---|---|---|
| `GET /api/v1/admin/reports/communication/sms-by-building` | `M2-ticket70-bounded-pagination-1206/admin-reports/run1/comparator-report-run1.json`, `.../run1/comparator-report-run2.json`, `.../run2/comparator-report-run1.json`, `.../run2/comparator-report-run2.json` (lane `m2-admin-reports`, PR #82) | 5 per report (whole fixture + 4 buildings) | 200/200, 0 differences, 20 of 20 |
| `GET /api/v1/manager/reports/communication/sms-by-building` | `M2-ticket78-backfill-1205/post-backfill-wave/reports-manager/comparator-report-run1.json`, `.../comparator-report-run2.json` (lane `m2-reports-manager`, PR #77) | 4 per report | 200/200, 0 differences, 8 of 8 |

Backfill provenance:
- admin: each run's `t78-00-arm.txt` reads `backfill=1`, `t78-04-journal.json` reads
  `BACKFILL APPLIED` (Unit.buildingId, 1 document), and both `WRAPPER-EXIT.txt` read exit 0.
- manager: `04b-fixture-gate.json` reads `FIXTURE NORMALISED` (363 of 363 sites present, 0 ragged);
  `00-wave-summary.txt` reads `verdict PASS | undeclared 0 | staleClasses 0`.

No new lane run was needed: the committed reports already carry the admin route.

## What changed

- `scripts/owner-ruled-differences.json`: both issue-#32 entries removed (9 rulings -> 7). Neither
  route still differs, so neither keeps the ruling.
- Expected differences: nothing to retire. `expected-differences-admin-reports.json` and
  `expected-differences-reports-manager.json` already declare 0 classes; the 5 + 5 sms-by-building
  classes were retired earlier on the comparator's own `classesStale` naming (ticket 78,
  `M2-ticket78-backfill-1205/affected-lane/`; and the post-backfill wave,
  `post-backfill-wave/reports-manager-attempt1/`).

## Coverage, measured in fresh single-branch clones

The two routes were already counted as ANSWERING IDENTICALLY on main (statuses agree in a PASS
report), and `countsAsOwnerRuled` counts a ruling only for a route that is NOT answering
identically. So the ruling was already not what covered them. Removing it changes only the
denominator of the owner-ruled line; no count moves.

`main` (7e782b77):

    DISTINCT routes ANSWERING IDENTICALLY:         445
    owner-ruled differences counted:               7  of 9 ruled
    held on fix tickets (excluded):                0  of 0 listed
    COVERED (identical + owner-ruled - held):      452

`fix/issue32-retire-ruling` (dedb1741):

    DISTINCT routes ANSWERING IDENTICALLY:         445
    owner-ruled differences counted:               7  of 7 ruled
    held on fix tickets (excluded):                0  of 0 listed
    COVERED (identical + owner-ruled - held):      452

Full outputs: `coverage-main.txt`, `coverage-branch.txt`. The branch's route set
(`covered-routes-branch.json`, written by `--covered-routes=`) places both sms-by-building routes in
`answeringIdentically` and `coveredRoutes`, and in neither run in `ownerRuledCounted`.

## For the owner

Issue #32 has no route left under it. The owner can close it.
