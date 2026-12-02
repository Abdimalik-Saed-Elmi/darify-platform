# M2 `m2-accounting` - the payoff of the `isSet` translation, 26 Nov 2026

**Reports in git (ruling J):** the comparator reports behind this claim are committed beside this
README - `m2-accounting-isset-run1-comparator-report.json`, `m2-accounting-isset-run2-comparator-report.json`,
and the first-contact control `first-contact-before-any-new-rule-or-declaration-FAIL-comparator-report.json`.

`m2-isset-translation` (`0d33822a`) merged into `m2-accounting-hygiene-1126`; the 60 stale `isSet`
classes (15 routes x 4 pointers) removed; PostgreSQL rebuilt from empty, migrated twice (run 1 = run 2,
`measure-run2.txt` sorted is byte-identical to the hygiene lane's).

**Verdict: FAIL twice, exit 1 and the report's `verdict` field agreeing, the same 661 differences by key and
content in both runs. 27 of 27 compared, 0 UNREACHED. The FAIL is deliberate: 136 differences in 22 classes on
ONE route are left undeclared because they are money.**

## The fifteen routes that answered 500 on PostgreSQL until today

| | routes | which |
|---|---|---|
| identical, 200/200, records on both sides | **4** | `settings`, `system-start/preview`, admin and manager `expenses/summary-by-category` |
| every money figure identical; a NON-money difference declared to a reviewer | **6** | `reports/balance-sheet`, `reports/trial-balance`, `reports/profit-and-loss`, `system-start/change-preview` (posting key); admin and manager `expenses` (`legacyId` only, the old cause) |
| money DIFFERS, left UNDECLARED, the lane's FAIL | **1** | `reports/expenses` when `?buildingId=` is given (its two unfiltered requests agree on every figure) |
| still 200 on MongoDB / 500 on PostgreSQL, never compared | **4** | `chart`, `ledger-accounts`, `opening-balances` (inline `isSet`), `reports/health-check` (`parentCompanyId`) |

`system-start/preview` is the weakest of the four: every count in it is 0 on both sides; it is ANSWERED only by
the probe's non-empty-leaf rule.

## Money

Compared exactly, no epsilon, scale 1, nothing transformed. `money-classification.json` classifies every
numeric leaf on these routes by ROUTE and pointer, by hand: 72 numeric route+pointers, 58 money (4 a column,
**54 computed and in no column**), 14 not money with a reason each. The lane's pointer map tags 46 of the 58.

- **42 money pointers compared on both sides: every value equal, in order.** Balance sheet (assets, liabilities,
  equity, profit this year, totals, difference), trial balance (62 rows of debit / credit / totalDebit /
  totalCredit and the totals), profit and loss (rows, section totals, gross and net profit, five highlights,
  previous period), `Expense.amount` on 90 rows, summary by category.
- **4 money pointers differ, all on `reports/expenses?buildingId=`** - not a cent, the whole filter:
  `/data/total` 2406.5 on MongoDB vs 12332.1 on PostgreSQL (Bakara Plaza); 1957.3 vs 12332.1 (Waberi Heights);
  0 vs 12332.1 (Afgooye Homes). `/data/buildingId` is the building on MongoDB and `null` on PostgreSQL.
  **What computes it:** `AccountingController.ts:299` accepts `buildingId` only if it matches
  `/^[a-f0-9]{24}$/i`. A PostgreSQL id is not an ObjectId, so the filter is dropped SILENTLY and the report
  answers the whole company under a building's name. `GET /expenses?buildingId=` has no such test and agrees.
  NOT DECLARED: a money difference is not a tolerance. `left-undeclared.txt` lists the 22 classes.
- **12 money pointers have still never been compared** (the four routes that 500): chart debit / credit /
  balance / group totals, ledger-account balances, the opening entry's lines and total, the health check's
  expected / actual / difference and its 0.01 tolerance. On MongoDB the health check answers `mismatches: 3`.

## What a comparison could not show, and the table checksum did

**ONE PASS OF GETs CREATES A SECOND CHART OF ACCOUNTS ON POSTGRESQL.** `measure-after-comparator-run{1,2}.txt`
against `measure-run2.txt`: `ledger_account` goes from 36 rows to **69**; the other 52 tables are unmoved. The 33
new rows are the 29 built-in accounts and the 4 Cash & Bank accounts over again, created in 0.6 s.
`ensureChartOfAccounts` (books.service.ts:231) plans its seed from `LedgerAccount.uniqueKey`, which is
`<companyId>:<systemKey>` or `<companyId>:cash:<accountId>`; the migration carried that string verbatim, so
36 of 36 migrated rows hold MongoDB ids in it and none matches the key the application builds from PostgreSQL
ids. No body shows it: the duplicates carry no journal lines. After it, `ensureSystemLedgerAccount`'s
`findFirst({ companyId, systemKey })` has two candidates. The comparator's own starting-point guard then refuses
a second pass on the same database (`LedgerAccount mongo=36 postgres=69`, CANNOT ANSWER), which is why each
judged run here has its own database, cloned by `CREATE DATABASE ... TEMPLATE` from the one built from empty.

`JournalEntry.postingKey` is the same defect (311 of 311 rows) - see its declared cause.

## Declared causes (each goes to a reviewer)

1. `an-inline-isset-site-the-translation-never-reached-...-500` - 3 routes, 12 classes. `UNLINKED` at
   books.service.ts:321, used at :329. Neither of the two inline sites the translation named as remaining.
2. `a-column-the-translated-schema-renamed-and-the-application-was-never-told-...-500` - health check, 4 classes.
   `parentCompanyId` at utility-books-adapter.ts:32.
3. `the-migration-carried-posting-key-verbatim-so-the-active-entry-is-not-found` - 5 routes, 9 classes.
   `openingBalancesConfirmed` true/false and `openingEntryId` id/null.

Unchanged: `legacyId` (11 classes), journal-entry source id outside the set (3), party href (1).
Fourteen `resolve-id` rules were added for ids these routes had never shown; all resolve.

## Not done

- The four no-dates requests (the clock path) were not put back; the pinned dates still stand in.
- No plant was run for this lane today.

## Resources

mongod 27234 replica set `m2pay`, db `m2_accounting_mongo_isset`; PostgreSQL `m2_accounting_pg_isset1126`
(from empty, never served) and its clones `_rec`, `_r1`, `_r2`; harness 4771/4772.
`probe-both-sides.txt` and `bodies/` are both sides' answers re-fetched after the first-contact pass.
