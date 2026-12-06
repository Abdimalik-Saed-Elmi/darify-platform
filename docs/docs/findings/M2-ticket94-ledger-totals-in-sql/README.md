# Ticket 94 - `getLedgerTotals` on PostgreSQL totals in SQL, one row per account, bit for bit exactSum

Plan: `docs/docs/plans/migration/94-ledger-totals-read-every-line-on-postgres.md` (amended with this outcome).
Code: `apps/api/src/services/books/books.service.ts` (`ledgerTotalsOnPostgres`). The MongoDB arm is unchanged.

## 1. The cast: PostgreSQL 16's `float8::numeric` is NOT the value of the double

`measure-94.json` (`apps/api/scripts/m2/measure-94-ledger-totals-in-sql.ts`, exit 0, scratch database
`t94_scratch`, own schema, dropped afterwards), section `A_cast`: of 4,013 doubles, `x::numeric` equals the
exact binary value of `x` on **615**; of the 2,000 random cent amounts among them, on **92**. The cast keeps
15 significant digits: `0.30000000000000004 -> 0.3`, `10000000000000002 -> 10000000000000000`,
`9007199254740994 -> 9007199254740990`. The shortest round-trip text (`x::text::numeric`) is not the
binary value either (759 of 4,013): it is a decimal that rounds back to the double.

## 2. The candidate sums against exactSum, bit for bit (`B_candidateSums`)

| group kind (300 groups each) | `SUM(x::numeric)` | `SUM(x::text::numeric)` | `SUM(float8)` | the chosen statement |
|---|---|---|---|---|
| 2 cent lines | 208 | 208 | 300 | **300** |
| 3 | 214 | 214 | 246 | **300** |
| 5 | 206 | 206 | 191 | **300** |
| 10 | 236 | 236 | 161 | **300** |
| 50 | 281 | 281 | 90 | **300** |
| 200 | 295 | 295 | 50 | **300** |
| adversarial (11) | 6 | 7 | 3 | **11** |

A decimal sum is the exact sum of the DECIMALS, and on cent data it disagrees with exactSum (the exact sum
of the stored doubles, which is what MongoDB returned on all 62 fixture totals in ticket 92) on up to a third
of small groups: `0.1 + 0.2` is `0.3` against `0.30000000000000004`; ticket 92's MongoDB counterexample
`108.14 - 5.31 + 128.3` is `231.13` against `231.13000000000002`. Never by a cent, but every one of those is
a comparator difference on the chart, trial balance and balance sheet. Option 1 as written is rejected by
this measurement.

## 3. The design chosen

Every finite double is exactly `sign * m * 2^e` (integer `m < 2^53`). The statement reads `m` and `e` from
the IEEE-754 bits (`float8send`), adds the signed `m` exactly per (account, side, exponent) - `SUM(bigint)`
is numeric, exact - scales each group by `2^e` exactly in numeric (`power(2, e)`, or `5^-e * 1e{e}` for
`e < 0`; `scaling-and-rounding-checks.sql` and `.out.txt`: exact for every exponent a double has, 0 of 972 and 0 of 1,074 wrong), adds the groups exactly, and converts that exact
numeric to float8 once. `numeric -> float8` goes through the full decimal text and `strtod`, which rounds
correctly with ties to even (checked with half-way sums `1 + 2^-53`, `1 + 3*2^-53`, `1 + 2^-53 + 2^-1000`).
The double crosses the wire as its 8 bytes (`float8send`), so no text formatting can round it again.
No DDL, no migration, no aggregate function: one statement.

## 4. Red, green, the property

* `red-on-main.vitest.json` - `ledger-totals.postgres.test.ts` on origin/main's `books.service.ts`: test 1
  (the bound) FAILS, `expected 20000 to be less than or equal to 7`; tests 2 and 4 fail too (below); 3 passes.
* `green.vitest.json` - the same file on this branch: 4 of 4 pass.
* `green-property-stats.json` - 5,736 groups, 175,585 lines, **11,472 totals compared, 0 bit-for-bit misses**
  (random cent groups of 1-200 lines, 36 adversarial groups including ticket 92's MongoDB counterexamples
  both ways round, 1,500 random-exponent cancellation groups). The test first proves every double reached
  PostgreSQL bit for bit (read back through `float8send`).

**A finding on the way (test 2 red on main):** Prisma 6.12's PostgreSQL client hands a `Float` column back
from `findMany` rounded to about 16 significant digits: `0.30000000000000004 -> 0.3`,
`32611.459999999992 -> 32611.45999999999`, `1.0000000000000002 -> 1`, `Number.MAX_VALUE -> null`. Ticket 92's
read therefore summed rounded inputs whenever a stored amount needed 17 digits. Every fixture amount is an
exact cents value (`fixture-amounts-are-cents.txt`: 1,399 of 1,399 lines), so it never showed; the new
statement does not depend on it. Other PostgreSQL reads of `Float` columns are unaffected by this ticket.

## 5. The cost (`C_cost`, 500,000 lines over 60 accounts, one company, median of 5)

| | rows crossed | ms |
|---|---|---|
| ticket 92 (findMany + exactSum) | 500,000 | 12,031 |
| ticket 94, whole history | 60 | 1,358 |
| ticket 94, `asOf` one year | 60 | 218 |

All 60 accounts agree bit for bit between the two. Production lines-per-company was not measured here
(no production access; the owner's read-only runbook is the place for it).

## 6. The accounting lane, from nothing, twice, and the one-cent plant

See `RUNS.md`.
