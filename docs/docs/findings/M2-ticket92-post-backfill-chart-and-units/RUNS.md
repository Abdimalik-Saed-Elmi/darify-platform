# Ticket 92 - the four from-nothing lane runs, read back from their own reports

Each run is `bash apps/api/scripts/m2/run-post-backfill-wave.sh apps/api/scripts/m2/retake-<lane>.sh <outdir>`
on this ticket's own mongod port, replica set, dbpath, PostgreSQL database and harness ports (accounting
27491/t92ac1, t92ac2, 4891/4892; core-admin 27492/t92ca1 4893/4894 and 27493/t92ca2 4895/4896). Every
dbpath and `t92_*` database was deleted afterwards. The shared fixture was only read.

| run | WAVE line (`00-wave-summary.txt`) |
|---|---|
| accounting/run1 | `WAVE accounting exit 0 \| verdict PASS \| undeclared 0 \| staleClasses 0 \| comparisons 210` |
| accounting/run2 | `WAVE accounting exit 0 \| verdict PASS \| undeclared 0 \| staleClasses 0 \| comparisons 210` |
| core-admin/run1 | `WAVE core-admin exit 0 \| verdict PASS \| undeclared 0 \| staleClasses 0 \| comparisons 511` |
| core-admin/run2 | `WAVE core-admin exit 0 \| verdict PASS \| undeclared 0 \| staleClasses 0 \| comparisons 511` |

`RUNS-table.txt` is the same read from every committed `comparator-report-run*.json` (the accounting
driver takes two comparator passes per build): all six PASS, 0 undeclared, 0 moved, 0 stale classes, and
**0 differences of any kind on `GET /api/v1/admin/accounting/chart`**. Before the fix the same lane
reported four drifting leaves there. Core-admin compares 511 requests, not the wave's 503, because the
planted Unit adds its own per-unit requests. Both runs report `04c-plant-building-less-unit.json` exit 0.

Stability, by `compare-two-reports.mjs` (exit 0 each): `accounting/stability-run1-vs-run2.txt`,
`core-admin/stability-run1-vs-run2.txt`.
