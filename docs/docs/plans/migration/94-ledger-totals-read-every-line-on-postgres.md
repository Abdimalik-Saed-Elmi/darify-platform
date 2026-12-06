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
