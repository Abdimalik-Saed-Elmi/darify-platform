# M2 `m2-accounting` - declaration hygiene, 26 Nov 2026 (ruling G)

**Reports in git (ruling J):** the comparator reports behind this claim are committed beside this
README - `m2-accounting-hygiene-run1-comparator-report.json`, `m2-accounting-hygiene-run2-comparator-report.json`,
and the control `before-the-fix-old-declarations-FAIL-comparator-report.json`.

**27 of 27 read routes compared, 0 UNREACHED, verdict PASS twice (exit 0 and the report's `verdict` field agreeing).
PASS here means every difference is declared by name and content. It does not mean the routes agree:
23 of the 27 are DECLARED and go to a reviewer, and 15 of those are the port answering 500.**

| | routes |
|---|---|
| identical, both sides 200 with records (reviewer-free) | **2** - `tenant-balances`, `tenant-receivable` |
| identical, matched error only | 0 |
| identical, empty on both sides only | 2 - `manual-journals`, `split-problems` |
| declared -> reviewer | **23** |
| of which MongoDB 200 / PostgreSQL 500 on `isSet` | **15** (listed in `split-run2.txt`) |
| UNREACHED | 0 |

## What the FAIL was

The 04:18 retake's FAIL was four `/data` classes on the four report routes (balance sheet, trial
balance, profit and loss, expenses report). Each has one member sent with NO dates, so the handler
defaulted to today. Those routes 500 on PostgreSQL (`isSet`), so the declared `/data` difference is
the whole MongoDB body - and that body carried the day. The content hash expired at midnight.

## What was changed, and only this

1. `scripts/ab-comparator/lanes.ts`: the four no-dates requests are sent with the dates the default
   chose on 26 Nov 2026 (`?asOf=2026-11-26`; `?from=2026-11-01&to=2026-11-26`), and renamed to say so.
2. `scripts/m2/expected-differences-accounting.json`: `membersSha` re-pinned on 16 classes (4 routes x
   `/(http status)`, `/data`, `/error`, `/success`) because a member's NAME is part of its key.
   **No class added, none removed, no reason, cause, keyPattern or member count touched.**

Measured before re-pinning (`before-the-fix-old-declarations-FAIL-comparator-report.json`): against
the old declarations the pinned plan FAILs on exactly those 16 classes and nothing else; all 16
renamed members carry a `contentSha` IDENTICAL to the no-dates member of the 04:18 retake's report
(so the pinned request is the request the default made), and the other 548 members are unchanged.

## What was not changed

- **`isSet` is not fixed here** (branch `m2-isset-translation`, in review). The 15 routes stay declared
  under the cause `a-mongodb-only-prisma-operator-makes-the-postgresql-side-500`.
- **The clock path is no longer exercised.** When `isSet` lands and both sides answer 200, the
  no-dates requests need no declaration and should be put back.
- When `isSet` lands, the 15 routes' declarations go stale by design and this lane FAILs until they
  are removed. That is the right failure.

## Resources (all new, this run's own)

mongod 27233 replica set `m2hyg`, MongoDB db `m2_accounting_mongo_hyg`; PostgreSQL db
`m2_accounting_pg_hyg1126` built from empty (baseline 0001 + raw DDL, `raw-ddl.json`); harness
4761/4762. Migration by the lane's own `run-accounting.sh`: exit 0, run 1 = run 2, and
`measure-run2.txt` sorted is byte-identical to the 04:18 retake's.
