# 92 — The two post-backfill FAILs: neither was the backfill

**Found by ticket 78's post-backfill wave (PR #77).** Two lanes failed with declared classes MOVED:
`accounting` (2 float-summation money classes on `GET /api/v1/admin/accounting/chart`) and `core-admin`
(33 row-order classes on `GET /api/v1/admin/units`). The wave reported them and did not re-declare
them. This ticket measured each cause first, then fixed it. Evidence:
`docs/docs/findings/M2-ticket92-post-backfill-chart-and-units/` (its README quotes every figure).

## `GET /api/v1/admin/units` — the lane was run without the state its pins were recorded on

**Cause, measured.** Ticket 69 re-recorded `expected-differences-core-admin.json` on a build carrying
ticket 68/69's building-less Unit (`plant-building-less-unit.mjs`, `T69_PLANT_OWNERSHIP=1`), which sorts
first on BOTH engines and pushes every other row one index down. It ran the plant from a wrapper beside
its evidence, never from `retake-core-admin.sh`. The wave ran the driver alone. All 33 moved classes
came back with **exactly** the `membersSha` and member count they had before ticket 69 re-recorded them
(`measure-92-units-moved-shas.mjs`, exit 0, 33 of 33; the control against the ticket-69 pins exits 1).

**The guessed cause is refuted.** In the pre-write EJSON backup and in the live fixture (read only),
`buildingId`, `floorNumber` and `unitNumber` are set on 48 of 48 Units, none absent, none null, and the
triple is unique, so MongoDB's order is total. The backfill journal touched none of the three keys
(`measure-92-unit-sort-keys.mjs`, exit 0).

**Fix.** `plant` is a default step of `retake-core-admin.sh` (between `source` and `pgdb`). The
declarations are unchanged. They now match what the driver builds.

## `GET /api/v1/admin/accounting/chart` — PostgreSQL added Floats in heap order

**Cause, measured** (`measure-92-chart-summation.mjs`, exit 0, on an unfixed lane build). The two
engines do not differ in summation ORDER, they differ in summation METHOD. On THIS FIXTURE MongoDB's
`$group/$sum` returned the correctly rounded exact sum on 62 of 62 per-account totals, where plain addition
in `_id` order would match only 53. That is not a property of MongoDB: `$sum` is not the exact sum in
general (review round: 67 misses in 1,600 random cent groups on a scratch mongod, most in groups of 3-10
lines, 71 changes on reversal, none by a cent - `measure-92-mongo-sum-is-not-exact.mjs`). PostgreSQL's `SUM(float8)` is plain left-to-right addition in heap (ctid) order on 62 of 62. The
heap order comes from the loader's double upsert and is **not reproducible from one from-nothing build to
the next**. The wave's build and this ticket's build A, on the same normalised fixture, drift on
different accounts. Build A reproduces the PRE-backfill declared pair (32611.46, 2565.4) exactly. Prisma
also rounds the aggregate to 16 significant digits. The backfill wrote `bookRef`/`fundRef` null on
1399 of 1399 lines and changed no amount or order. It is not the cause.

**Fix.** On PostgreSQL, `getLedgerTotals` (`src/services/books/books.service.ts`) reads the lines it would
have aggregated (same `where`) and sums them with `exactSum` (`src/utils/exact-sum.ts`, Shewchuk's
algorithm as in Python's `math.fsum`; unit-tested, order-independent, and refusing a non-finite total).
That is the value MongoDB returned on every total of this fixture, not always the value MongoDB returns.

**Residual risk.** On data with small account groups a 1-ulp A/B difference can reappear on the chart,
trial balance or balance sheet. It is a false alarm that fails the lane loudly, never a hidden money error
(PostgreSQL's side is exact and nothing is declared to absorb it). Ticket 94 owns it with the cost below.
MongoDB's arm is unchanged. The two `ticket-66-float-summation-order-money` classes are **retired, not
re-declared**. Every caller of `getLedgerTotals` in `src` (accounting.service, accounting-reports.service, opening-balances.service) is reached by `/admin/accounting` routes, all in this same lane.

**Cost, stated.** On PostgreSQL the totals are computed from the lines in the application rather than by
an aggregate: one row per journal line of the Company Book crosses the wire per call. This is the
documented price of exact Float money until ADR-010/ADR-056's integer-minor-units conversion, which
removes the problem at its root and makes this branch deletable.

## Acceptance criteria

- [x] Each cause measured before any fix, with a control that can say no (units) and a measurement that
      can say NOT-AS-CLAIMED (chart)
- [x] No tolerance widened, nothing re-declared. 2 classes retired by fixing their cause
- [x] One-cent plant on a PostgreSQL journal line: the lane FAILS (185 undeclared, the chart leaf among
      them). No declared class can absorb a cent
- [x] `accounting` and `core-admin` each PASS from nothing twice, committed reports
- [x] Coverage gate run in a fresh single-branch clone. The figure is quoted in the PR
