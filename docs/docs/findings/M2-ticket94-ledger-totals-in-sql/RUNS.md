# Ticket 94 - the accounting lane from nothing, twice, and the one-cent plant

Each run: `bash apps/api/scripts/m2/run-post-backfill-wave.sh apps/api/scripts/m2/retake-accounting.sh <outdir>`
on this branch, with its own mongod port, replica set, dbpath, PostgreSQL database and harness ports:
run1 27941/t94ac1/t94_accounting_pg_r1/4941-4942, run2 27942/t94ac2/t94_accounting_pg_r2/4943-4944. The
source fixture (27017, `sukaan_b23_test`) was only read; its fixture-state gate answered NORMALISED (exit 0),
so the ticket-78 backfill was not needed. Every dbpath and `t94_*` database was deleted afterwards. Logs and
pid files are not committed; the reports are.

| run | WAVE line (`00-wave-summary.txt`) |
|---|---|
| accounting/run1 | `WAVE accounting exit 0 \| verdict PASS \| undeclared 0 \| staleClasses 0 \| comparisons 210` |
| accounting/run2 | `WAVE accounting exit 0 \| verdict PASS \| undeclared 0 \| staleClasses 0 \| comparisons 210` |

Read back from all four `comparator-report-run*.json` (two comparator passes per build): verdict PASS,
`unexpected` 0, `stale` 0, `changed` 0, `classesStale` 0, `classesChanged` 0, 210 requests each, and no
difference of any kind on `GET /api/v1/admin/accounting/chart`. Stability by `compare-two-reports.mjs`
(exit 0): `accounting/stability-run1-vs-run2.txt`.

## The one-cent plant (`plant-one-cent/`)

A third build (27943/t94ac3/t94_accounting_pg_plant/4945-4946), steps `mongod ... serve`, then:

| step | answer |
|---|---|
| control: `compare` on the clean build | exit 0, PASS, 0 undeclared (`control-comparator-report.json`) |
| `plant.sql`: one cent on one PostgreSQL credit line of the 60882.3 account | `UPDATE 1`, the line now 700.01 (`plant.out.txt`) |
| `compare` on the planted build | **exit 1, FAIL, 185 undeclared** (`planted-comparator-report.json`): chart 3 (`groups/0/accounts/4/credit`, its balance, the group total), ledger-account history 158, balance sheet 10, trial balance 10, health check 2, ledger accounts 1, journal entry 1 - the same 185 as ticket 92's plant |
| `stop` | every harness port free, the lane mongod stopped |
