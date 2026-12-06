# 94 — On PostgreSQL, `getLedgerTotals` reads every journal line, on every call

**Raised by the money review of PR #79 (ticket 92).** Ticket 92 fixed the chart's float-summation drift
by summing on PostgreSQL in the application: `getLedgerTotals` (`apps/api/src/services/books/books.service.ts`)
now `findMany`s every Company-Book journal line in its window and adds them with `exactSum`
(`src/utils/exact-sum.ts`) instead of letting `SUM(float8)` do it. The answer is exact. The cost is not
acceptable for production: **required before cutover.**

## The cost

- Each call moves one row per journal line of the company (within the window) over the wire, where the
  aggregate moved one row per Ledger Account.
- With no `asOf`/`from` (the chart, `GET /admin/accounting/chart`, and the books health check), that is
  the company's **whole journal history** on every request.
- **Twice per request** for the balance sheet (`asOf`, and the day before the year start) and for the
  profit-and-loss report when a previous period is asked for (`accounting-reports.service.ts:79-80`,
  `:100-102`). Opening balances call it inside write transactions too (`opening-balances.service.ts:92`, `:137`).
- Nothing measures it yet. The first step is a figure: lines per company in production, and
  the request time at p50/p95 on a copy at that size.

## The 1-ulp residual it shares a fix with

MongoDB's `$group/$sum` is **not** the exact sum: on a scratch mongod 8.2.5 it missed it in 67 of 1,600
random cent groups (mostly 3-10 lines) and changed in 71 when the lines were reversed, never by a cent
(`apps/api/scripts/m2/measure-92-mongo-sum-is-not-exact.mjs`,
`docs/docs/findings/M2-ticket92-post-backfill-chart-and-units/chart/mongo-sum-is-not-exact.json`). On the
shared fixture it happened to match on all 62 totals. So on data with small account groups the A/B
comparator can report a 1-ulp difference on the chart, trial balance or balance sheet: a loud false alarm,
never a hidden money error. Nothing is declared to absorb it, and nothing should be.

## Options

1. **SQL-side exact summation.** For example `SUM(debit::numeric)::float8`. PostgreSQL's float8→numeric
   cast keeps 15 significant digits, so this is the exact sum of the **decimal** amounts. That is right for
   cent money, but can differ by 1 ulp from the exact binary sum. Measure that before choosing. It restores one row
   per account. It does not remove the residual against MongoDB.
2. **ADR-056 integer minor units.** With amounts as integer cents, `$sum` of int64 on MongoDB and
   `SUM(bigint)` on PostgreSQL are both exact and order-independent. That **removes the residual on both
   arms**, restores the aggregate, and makes `exactSum` and ticket 92's PostgreSQL branch deletable. This
   ticket must **prove** that rather than assume it. Run a plant of small cent groups on both arms, int64 on
   MongoDB (not double: a `$sum` that sees a double falls back to double arithmetic) and bigint on
   PostgreSQL. Compare per group. Also prove the conversion of existing Float amounts to cents is exact
   (`Math.round(x * 100)` on every stored value, with a read-back).

## Acceptance criteria

- [ ] The cost measured (lines per company; request time at that size), before and after
- [ ] One option chosen and built. `getLedgerTotals` back to one row per account
- [ ] The 1-ulp residual shown gone on BOTH arms by a plant of small groups, or stated with its measurement
      if option 1 is chosen
- [ ] The accounting lane PASS from nothing twice; the one-cent plant still FAILS it

## Outcome (6 Dec 2026, branch `fix/94-ledger-totals-in-sql`)

Evidence: `docs/docs/findings/M2-ticket94-ledger-totals-in-sql/` (README there).

**Measured first.** PostgreSQL 16's `float8::numeric` keeps 15 significant digits; it equals the exact
binary value of the double on 615 of 4,013 sampled doubles (92 of 2,000 cent amounts):
`0.30000000000000004 -> 0.3`, `10000000000000002 -> 10000000000000000`. So option 1 as written,
`SUM(debit::numeric)::float8`, is the exact sum of the DECIMALS. On random cent groups it disagreed with
exactSum (the value MongoDB returned on all 62 fixture totals) in 92 of 300 groups of 2 lines, 86 of 3,
94 of 5, 64 of 10, 19 of 50 and 5 of 200 (`0.1 + 0.2`: 0.3 against 0.30000000000000004; ticket 92's MongoDB
counterexample `108.14 - 5.31 + 128.3`: 231.13 against 231.13000000000002). Never a cent, but each is a
comparator difference: **option 1 is rejected by the measurement.**

**Chosen: exact binary summation in one SQL statement**, because it is the only candidate measured equal to
exactSum bit for bit (300 of 300 in every group size, 11 of 11 adversarial; 11,472 of 11,472 totals in the
property test), needs no DDL, migration or aggregate function (so nothing for ticket 88's tamper evidence),
and leaves MongoDB alone. Each stored double is `sign * m * 2^e`; the statement reads `m` and `e` from the
IEEE-754 bits (`float8send`), adds the significands exactly per (account, side, exponent), scales each group
by `2^e` exactly in numeric, adds exactly, and converts to float8 once - `numeric -> float8` goes through
`strtod`, which rounds correctly, ties to even (measured with half-way sums). The total returns as its 8 bytes.
Option 2 (a PL/pgSQL fsum aggregate) was not needed. ADR-056 (integer minor units) stays the long-term
answer for the residual against MongoDB and is out of scope here.

**Cost** (500,000 lines, 60 accounts, one company, median of 5, local Docker PostgreSQL 16): ticket 92's read
crossed 500,000 rows in 12,031 ms; the statement crosses 60 rows in 1,358 ms for the whole history and
218 ms with `asOf` one year. Production lines-per-company is still not measured (no production access from
a lane worker): it belongs in the owner's read-only runbook.

**Found on the way:** Prisma 6.12's PostgreSQL client returns a `Float` from `findMany` rounded to about 16
significant digits (`0.30000000000000004 -> 0.3`, `Number.MAX_VALUE -> null`), so ticket 92's read summed
rounded inputs whenever an amount needed 17 digits. Every fixture amount is an exact cents value (1,399 of
1,399 lines), so it never showed; the new statement reads the bits and does not depend on it.

**The 1-ulp residual against MongoDB** is unchanged by this ticket and stated, not removed: PostgreSQL now
returns exactSum (as ticket 92 intended) from SQL; MongoDB's `$sum` still misses it on small groups
(ticket 92: 67 of 1,600). Only ADR-056 removes it on both arms.

- [x] The cost measured (synthetic 500k lines; before and after). Production lines-per-company: open, owner's runbook
- [x] Option 1 measured and rejected; exact binary summation in SQL chosen and built; one row per account
- [x] The residual stated with its measurement (option 1 family; ADR-056 not taken here)

### Cutover step (issue #111): re-run the real-PostgreSQL test on the production build

The final rounding is the production server's, not this code's: the statement's one `numeric -> float8`
conversion goes through that server's `strtod`, and the `2^e` scaling through its `numeric` `power()`.
Bit-exactness was measured on **PostgreSQL 16.16 / glibc only** (Debian 16.16-1.pgdg13+1 locally, and
`postgres:16` in CI). Another major version, another libc (musl, a managed service's build) or another
platform could round a half-way total differently, and no comparator would see it until a ledger did.

**At Phase 5, before the production copy is served, and again after any PostgreSQL upgrade:**

1. On the production PostgreSQL build (the same server binary and libc, against a scratch database on it,
   never the production database itself), record `SELECT version()` and run, from `apps/api`:
   `LEDGER_TOTALS_PG_URL=postgresql://<user>:<pw>@<host>:<port>/<scratch_db> node scripts/suite-shards.js --only=ledger-totals.postgres`
   (the test creates and drops its own schema, `t94_ledger_totals_<pid>`).
2. Read the verdict from the shard JSON, not the screen: `broken` empty and 4 tests `passed`, 0 skipped
   (`--only` makes `pass` false by design). Any failure of test 2 (the property) or 4 (refusals) **blocks
   cutover**: the totals would no longer equal exactSum on that build.
3. Drop the scratch database; commit the version line and the JSON beside this ticket's findings.

Since issue #111 the same test runs on every CI run (`LEDGER_TOTALS_PG_URL` in the gate job, on its own
`ledger_totals_ci` database). CI proves `postgres:16` on glibc; only this step proves production's build.
