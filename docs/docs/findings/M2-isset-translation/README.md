# M2 isSet translation — findings

Status: **pushed, not merged.** Reviewed once (LAND WITH FIXES); the three fixes are applied on
`m2-isset-translation`. The comparator's verdict on the proof run is **FAIL** and nothing is declared.

## What is translated

`apps/api/src/utils/mongo-filters.ts` (`notTrue`, `nullOrUnset`, `notCancelled`, `nullOrUnsetArms`)
emits a PostgreSQL arm for **eleven measured columns**, keyed by model and field:

| Column | Absent became | PostgreSQL arm |
|---|---|---|
| `Expense.cancelledAt` | NULL | `{ f: null }` |
| `UtilityCharge.invoiceId` | NULL | `{ f: null }` |
| `InventoryItem.stockOpenedAt`, `SaleProduct.stockOpenedAt` | NULL | `{ f: null }` |
| `Account` / `LedgerAccount` / `JournalEntry` / `JournalLine` `.bookRef` | NULL | `{ f: null }` |
| `FinancialPayment.fromSecurityDeposit` | false (DEFAULT false) | `{ f: false }` |
| `Invoice.isUtilityOnly` | false (DEFAULT false) | `{ f: false }` |
| `FinancialPayment.fromHoldingDeposit` | NULL | `OR [{ f: false }, { f: null }]` |

Evidence: `step1/planted-source-vs-fresh-import.json` (CLEAN, 12 of 12 — the twelfth,
`ExpenseCategory.ledgerAccountId`, is measured and not translated). `step1/source-27017-vs-postgres.json`
shows the unplanted fixture could not answer for six of them (NOT-OBSERVED).

On MongoDB every helper returns what it returned before.

## What the helper refuses on PostgreSQL

- **A call that names no model.** A field name is not a column.
- **A model.field that was not measured**, including a measured field name on another model
  (`cancelledAt` on the nine other models that carry it, `FinancialPayment.invoiceId`,
  `AssocReconciliation.bookRef`, …) and names inherited from `Object.prototype`.
- **A provider that moved**: if `SUKAAN_DB` no longer says what `lib/db-provider.ts` read when the
  client was built, the helpers throw rather than choose an arm for the other database.

Pinned by `apps/api/src/utils/mongo-filters.test.ts`, which also pins the exact set of call sites.

## Pre-existing defect, preserved and reported, not changed

`controller/admin/maintenance/MaintenanceCostController.ts:34` applies `notCancelled()` to
`prisma.inventoryUsage`, which has **no `cancelledAt` column in either schema**. `tsc` accepts it.
The call site is untouched. On MongoDB it behaves as before; on PostgreSQL the helper now throws
("names no model") instead of sending a filter on a column that does not exist.

> **Correction and closure (1 December 2026).** Two of this section's sentences were wrong, and the
> defect is now fixed rather than preserved. Wrong: on MongoDB it did NOT behave as a filter at all —
> Prisma's validation rejects `cancelledAt` on `InventoryUsage` before any database call, so every
> call of the /costs route answered 500 on BOTH providers (proved on the generated client by the
> money review of PR #16). Fixed: by the owner's ruling of 1 December ("fix the missing
> notCancelled(). An omission is not a decision."), the Expense query now carries
> `notCancelled("Expense")` and the inventoryUsage query carries no filter. The route answers again;
> cancelled Expenses are out of the cost. See PR #16.

## `isSet` is NOT closed by this branch

The helpers are not the whole `isSet` surface. **A site that writes `{ isSet: false }` itself never
calls the helpers, so the refusal cannot see it** — it still answers 500 (`Unknown argument isSet`)
on PostgreSQL. Named by the POS lane as the source of two of its four failing call sites:

- `services/shop/shop-account.service.ts:37` — `status: { isSet: false }` inline in `NOT_VOIDED_SALE`.
- `services/stock/units-of-measure.service.ts:56` (used at :95) — its own `baseUnitNotSet()`.

The other inline sites found by `grep isSet apps/api/src` on this branch, all untranslated:
`areas/assoc/association.service.ts:47`, `areas/assoc/building-attachment.service.ts:88`,
`areas/assoc/levy-run.service.ts:264`, `areas/platform/access/hidden-traces.ts:42`,
`areas/platform/onboarding/user-invitation.service.ts:72`,
`areas/pm/reservation/reservation-link.service.ts:164-165`, `areas/sales/inventory-item.service.ts:40`,
`areas/sales/title/title-chain.service.ts:375`, `controller/admin/user/CompanyUsers.Controller.ts:104`,
`controller/utility/UtilityPortalController.ts:162`, `services/alarms/alarm-feed.service.ts:168,216,260`,
`services/books/books.service.ts:321` (`UNLINKED`), and `prisma/seed.ts:216`.
Each needs its own column measured before it is translated.

## Conditions on trusting a PostgreSQL figure (recorded, NOT run)

These are the reviewer's conditions 4, 5 and 6. They do not block the merge; they block reading a
PostgreSQL number from these routes as right.

4. **Re-run the field measurement against the real import.** Step 1 measured the M2 fixture migrator
   (`migrate-core-manager.mjs`), with one or two planted documents per state. If the production
   import writes an absent field differently, the table is wrong for it.
5. **Run the eight routes against the planted pair.** The comparator ran on the unplanted fixture,
   where six of the columns have no absent document, so the arms for those were executed over data
   that cannot tell them apart.
6. **Run an accounting read before `COMPANY_BOOK` counts as compared.** `bookRef` is measured and
   translated; no accounting route was run.

Also open, and the owner's: **`FinancialPayment.fromHoldingDeposit`** is exact only while no document
holds an explicit null (fixture: 0 of 90; production not measured). Any explicit null makes
PostgreSQL count a payment MongoDB excludes.

## The proof run (branch `m2-isset-translation-proof`, `comparator/`)

Comparator verdict **FAIL** (report field and exit code agree); differences undeclared.

- The eight routes: `the-eight-routes-run1.json`. `monthly-income` identical; six answer 200/200 and
  differ only by record id or by row order among equal dates, money exact; `dashboard-financials`
  answers 500 on PostgreSQL for 4 of 8 requests.
- **Outside the eight, and not an `isSet` matter:** `communication/sms-by-building` answers **500 on
  MongoDB and 200 on PostgreSQL** on 1 of 5 requests; `utility-profit` answers 200/500 on 8 of 9.
- The twelve 500 bodies say only "Internal server error". The cause is read from the PostgreSQL
  side's server log, committed as `comparator/harness-postgres-run1.log`: 12
  `PrismaClientValidationError`, each `Unknown argument parentCompanyId` at
  `prisma.utilityCompany.findMany`, and 0 lines containing `isSet`.
