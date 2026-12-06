# Ticket 92 - the two post-backfill FAILs, measured and fixed

PR #77's wave (ticket 78) failed two lanes. **Neither failure was caused by the backfill.** Each cause
was measured before anything was changed; the plan is `docs/docs/plans/migration/92-the-post-backfill-chart-and-units-fails.md`.

## 1. `GET /api/v1/admin/units` (core-admin): the wave ran the lane WITHOUT ticket 69's plant

* `units/moved-shas.json` - `measure-92-units-moved-shas.mjs` **exit 0, EXPLAINED, 33 of 33**: every
  class the wave reported moved now carries **exactly** the `membersSha` and member count it was pinned
  to **before** ticket 69 re-recorded the file on a planted build (`git show 1b5af73a^:...`). Control:
  the same report against the ticket-69 pins exits **1, NOT-EXPLAINED** (`moved-shas-control-against-the-t69-pins.json`).
* Why: ticket 69 recorded `expected-differences-core-admin.json` on a build carrying
  `plant-building-less-unit.mjs` (a building-less Unit at index 0 on BOTH engines), but ran the plant from
  a wrapper beside its evidence (`M2-ticket69-planted-reruns-1203/how/t69-run-core-admin.sh`), not from
  `retake-core-admin.sh`. The wave ran the driver alone: 48 units instead of 49, every row one index up.
  The wave's own report shows it - the 49th slot is empty and every row sits one index earlier.
* The guess (explicit nulls in floorNumber/unitNumber) is **refuted**: `units/unit-sort-keys.json`
  (`measure-92-unit-sort-keys.mjs`, exit 0) - in the pre-write EJSON backup AND in the live fixture (read
  only) the 48 Units hold `buildingId`, `floorNumber`, `unitNumber` SET on 48 of 48 (0 absent, 0 null)
  and the triple is unique, so MongoDB's order is total and could not move. The backfill journal
  touched none of the three keys. `units/null-vs-absent-probe.*` (a scratch database on this ticket's own
  mongod) shows MongoDB 8.2.5 sorts absent and null as EQUAL and FIRST.
* Fix: `plant` is now a default step of `retake-core-admin.sh`, between `source` and `pgdb`.

## 2. `GET /api/v1/admin/accounting/chart` (accounting): PostgreSQL summed Floats in heap order

* `chart/summation-build-A.json` - `measure-92-chart-summation.mjs` **exit 0** on one unfixed lane build:
  MongoDB's `$group/$sum` equals the **correctly rounded exact sum** on **62 of 62** per-account
  debit/credit totals (left-to-right in `_id` order would match only 53), so MongoDB has no summation order
  to reproduce. PostgreSQL's `SUM(float8)` (the statement Prisma emits, `HashAggregate` over a `Seq Scan`)
  equals left-to-right addition in **heap (ctid) order on 62 of 62**, and matches the exact sum on 53.
  Prisma then hands the aggregate back rounded to 16 significant digits (equal to the SQL value on 55).
* The heap order is **not reproducible across from-nothing builds** of one fixture (the loader upserts
  every row twice). Same normalised fixture, two builds, two different drifting sets:

  | build | drifting chart leaves (MongoDB vs PostgreSQL) |
  |---|---|
  | the wave (PR #77) | groups/0/accounts/4/credit 60882.3 vs 60882.30000000001; 1/4 credit 6029.2 vs 6029.199999999999; 1/4 debit 5170.1 vs 5170.100000000001; 4/4 debit 5254 vs 5253.999999999999 |
  | build A, this ticket, code unchanged (`chart/build-A-unfixed-comparator-report.json`) | 1/1 credit 32611.46 vs 32611.45999999999; 1/4 credit 6029.2 vs 6029.200000000001; 3/3 credit 2565.4 vs 2565.400000000001; 4/4 debit 5254 vs 5253.999999999999 |

  Build A reproduces the PRE-backfill declared pair (32611.46, 2565.4) on the POST-backfill fixture. The
  backfill (JournalLine.bookRef and .fundRef absent -> null on 1399 of 1399; natural order, `_id` order and
  every amount unchanged, measured against the EJSON backup) changed neither engine's answer.
* Fix: `getLedgerTotals` on PostgreSQL reads the lines and sums them with `exactSum`
  (`src/utils/exact-sum.ts`, Shewchuk / `math.fsum`, order-independent) - the value MongoDB returns.
  MongoDB's arm is untouched. The two declared classes are retired, not re-declared.
* `chart/build-B-fixed-clean-comparator-report.json` - the fixed code, classes retired: **PASS, exit 0**.
* `chart/plant-one-cent/` - one cent planted on one PostgreSQL journal line of the 60882.3 account:
  **FAIL, exit 1, 185 undeclared**, among them `groups/0/accounts/4/credit` 60882.3 vs 60882.31, the
  group total and the balance. No chart class remains that could absorb it.

## 3. The lanes, from nothing, twice each (`run-post-backfill-wave.sh`, own ports and databases)

See `core-admin/run1`, `core-admin/run2`, `accounting/run1`, `accounting/run2` - each has its own
`00-wave-summary.txt` and `comparator-report-run1.json`, and `RUNS.md` quotes them.
