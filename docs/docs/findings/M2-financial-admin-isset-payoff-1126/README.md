# M2 `m2-financial-admin` - the payoff of the `isSet` translation, 26 Nov 2026

**Reports in git (ruling J):** the comparator reports behind this claim are committed beside this
README - `m2-financial-admin-isset-run1-comparator-report.json`, `m2-financial-admin-isset-run2-comparator-report.json`,
and the first-contact control `first-contact-before-any-new-declaration-FAIL-comparator-report.json`.

`m2-isset-translation` (`0d33822a`) merged; the 12 stale `isSet` classes (3 routes x 4 pointers) removed;
PostgreSQL rebuilt from empty by the lane's own `retake-lane.sh` (`pgdb ddl migrate`: load 1 = load 2, legacy_id
coverage PASS, `10-measure2.txt` sorted byte-identical to the hygiene lane's). Each judged run has its own
database, cloned by `CREATE DATABASE ... TEMPLATE` from the one built from empty.

**Verdict: FAIL twice, exit 1 and the report's `verdict` field agreeing, the same 1,638 differences by key and
content in both runs. 28 of 28 compared, 0 UNREACHED. The FAIL is 48 undeclared differences on ONE route,
`GET /financial/accounts`, left undeclared on purpose.** The other 25 routes are as the hygiene lane left them
(12 identical; the tie-order pin on `GET /invoices` did not move).

## The three routes that answered 500 on PostgreSQL until today

| route | status | records | result |
|---|---|---|---|
| `accounts` | 200 / 200 | 4 / 4 | **same four accounts in a DIFFERENT ORDER** - 48 undeclared |
| `invoices/bulk-generate/preview` (2 requests) | 200 / **500** | 33 rows / none | declared: `parentCompanyId` |
| `utility-charges/units` | 200 / **500** | 33 rows / none | declared: `parentCompanyId` |

**0 of 3 answer identically.**

### `accounts`: an enum is ordered differently by the two engines

`AccountController.ts:39` orders by `[{ type: "asc" }, { name: "asc" }]`. `type` is the enum `AccountType`.
MongoDB stores it as a string and sorts it alphabetically: BANK, BANK, CASH, MOBILE_MONEY. PostgreSQL sorts a
native enum by DECLARATION order (`enum_range`: CASH, MOBILE_MONEY, BANK, ...): Cash box, EVC Plus, Premier Bank,
Salaam Bank. Not a tie: both orders are total and they are different orders. Every positional pointer therefore
differs (12 pointers x 4 rows), including `/data/[]/balance` and `/data/[]/openingBalance`, which are the money
of a different account. Matched by `legacy_id` instead of by position, the four rows hold the same balances and
opening balances in both API bodies. NOT DECLARED: the class would hold money pointers, and nobody has decided
which order is right. Any `orderBy` on an enum column anywhere in the application has this shape; not surveyed.

### The money a comparison could not show - `account-balance-last-bit.txt`

**`Account.balance` of Premier Bank is 20757.399999999998 in MongoDB and 20757.4 in PostgreSQL**: adjacent
doubles, `40d4455999999999` against `40d445599999999a`, one unit in the last place. Both API bodies say 20757.4,
so no comparator pass, matched or positional, can see it. It is the only one of 1,312 non-integer doubles in
this lane's data that needs 17 significant digits (`seventeen-digit-doubles.json`), and the migrator hands the
value over unchanged. Read it beside the hygiene README's quiet finding (`kpis amountOutstanding` 4812.3 against
4812.299999999999): a sum taken INSIDE the database adds the stored bits, not the 16-digit ones. Not linked to
that finding by measurement.

### Money on the two routes that still 500 - never compared

From the MongoDB bodies. Column money: `rentAmount`, `securityDeposit`, `currentPeriod/amount`,
`utilities/WASTE/fixedAmount`, `lease/rentAmount`, `rates/WASTE/fixedAmount`. Computed money in no column and
untagged by the lane's map: `rows/[]/arrearsTotal`, `[]/pendingAmount`. Rates, not amounts: `ratePerUnit`.
Not money: `invoiceDueDay` (a day of the month), `arrearsCount`, `pendingCount`, the five `stats/*` counts, and
the meter readings - `utilities/*/previousReading` is TAGGED MONEY by the lane's map and is a meter reading.

## Declared cause (goes to a reviewer)

`a-column-the-translated-schema-renamed-and-the-application-was-never-told-makes-the-postgresql-side-500` - 8
classes on 2 routes. `prisma.utilityCompany.findMany({ where: { parentCompanyId } })` at
`utility-charge.service.ts:97` (`inHouseRatesForBuilding`). The same error is in the PostgreSQL log from
`getMeterReport` (`UtilityChargeController.ts:451`), on a route that was already declared before today.
Their `/data` member is the whole MongoDB body; if it depends on the day it is asked, the class expires with
the clock.

## Checksums

No measured table moved during either judged pass (`measure-after-comparator-run{1,2}.txt` = `10-measure2.txt`,
52 tables). No plant was run today.

## Resources

mongod 27234 replica set `m2pay`, db `m2_financial_admin_mongo_isset`; PostgreSQL
`m2_financial_admin_pg_isset1126` (from empty, never served) and clones `_r0`, `_rec`, `_r1`, `_r2`; harness
4771/4772.
