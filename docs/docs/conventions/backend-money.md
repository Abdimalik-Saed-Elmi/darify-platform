# Backend money conventions (as of 2026-11-06)

This report describes how money works in `Backend/` today. It is read-only cartography: nothing here has been changed. All paths are relative to `Backend/src/` unless they start with `Backend/`. The schema is `Backend/prisma/schema.prisma`.

These decisions frame it:
- **ADR-009.** `books` will own the ledger, Books, Funds, money Accounts and WaafiPay. Modules keep their own Source Documents. `Invoice` stays in `pm` as the rent Invoice.
- **ADR-010.** Money is a `Float` today. Phase 0 changes no PM Float. The `books` posting service should round PM Floats to cents **exactly once**, at posting. Each Company has one currency.
- **ADR-013.** Phase 0 is gated by golden-master runs of four outputs: invoice generation, payment allocation, the owner statement and the trial balance. Section 11 names the functions for each.
- **ADR-002.** The code's "Owner Service Charge" is the domain's **Management Charge**. Its labels stay unchanged through Phase 0.

---

## 1. Layout, layers and naming

| Concern | Where it lives |
|---|---|
| Rent invoices, payments, deposits, Cash & Bank | `services/financial/` |
| Double-entry books | `services/books/` |
| Owner ledger and Owner Charges | `services/owner-ledger.service.ts`, `owner-ledger-rules.ts`, `owner-charge.service.ts` |
| Owner Invoices (Management Charge) | `services/owner-invoice/` |
| Rent schedules | `services/rent-schedule.service.ts` |
| Management Charge rate | `services/service-charge-rate.service.ts` |
| WaafiPay gateway | `services/waafipay.service.ts`, `waafipay-webhook.service.ts`, `financial/waafi-invoice-payment.service.ts` |
| Currency | `services/company-currency.ts`, `utils/money.ts` |
| Controllers | `controller/admin/financial/*`, `controller/admin/owner/OwnerFinanceController.ts`, `controller/admin/accounting/AccountingController.ts`, `controller/admin/expense/ExpenseController.ts`, `controller/admin/pos/PosController.ts`, `controller/public/WaafiPayWebhookController.ts`, `controller/tenant/TenantInvoiceController.ts` |
| Routes | `routes/admin/financial/Financial.Routes.ts`, `routes/admin/accounting/Accounting.Routes.ts`, `routes/admin/owner/Owner.Routes.ts`, `routes/admin/expense/Expense.Routes.ts`, `routes/admin/pos/Pos.Routes.ts`, `routes/admin/supplier/SupplierAccount.Routes.ts` |

**The newer pattern (majority in `books/`, `owner-invoice/`, `financial/`).** A pure `*-rules.ts` or `*-plans.ts` file sits beside an impure `*.service.ts`, and the pure file has a `*.test.ts` running on `test-support/fake-prisma.ts` under vitest. Examples:
- `owner-ledger-rules.ts` with `owner-ledger.service.ts`
- `owner-invoice-rules.ts` with `owner-invoice.service.ts`
- `journal-rules.ts` / `posting-plans.ts` with `books.service.ts`
- `cash-and-bank-rules.ts` with `cash-and-bank-posting.service.ts`
- `deposit-settlement.ts` with `deposit-settlement.service.ts`

**The older pattern.** Business logic is written inside Express handlers, with no service behind them:
- `InvoiceController.createInvoice` (`controller/admin/financial/InvoiceController.ts:333`) and `updateInvoice` (`:537`)
- `PaymentController.createPayment` (`:435`) and `createBulkPayments` (`:613`)
- Expense create, update and cancel in `ExpenseController.ts`

**Typed errors.** Rules modules throw their own error classes, which the controllers map to 400 or 409 responses: `JournalRuleError` (`books/journal-rules.ts`), `ExpenseDeleteError` (`statusCode = 409`, `financial/expense-delete.service.ts:19`), `SupplierRuleError`, `ShopSaleRuleError` and `UtilityChargeError`.

**Stored strings.** `JOURNAL_SOURCE` (`books/posting-plans.ts:38-102`, 31 values) and `CASH_AND_BANK_REFERENCE` (`financial/cash-and-bank-rules.ts:24-59`) are stored in the database and documented as "never rename".

## 2. Transactions

There is one canonical wrapper, `withCashAndBankTransaction` (`financial/cash-and-bank-posting.service.ts:212`). It retries Mongo write conflicts up to 5 times. Its docblock gives the pattern:

```ts
 *   withCashAndBankTransaction(async (tx) => {
 *     const payment = await tx.financialPayment.create(...);      // business record
 *     await postCashAndBank(tx, { companyId, entries, referenceType, referenceId });
 *   });
```

- **Uses it:** payments, expenses, owner payouts and top-ups, owner invoices, supplier bills, transfers, invoice cancel. POS uses `withStockTransaction`.
- **Does not use it:** invoice **creation** (manual, bulk and auto). Those paths create the invoice, then attach utilities in their own `$transaction`, then post the books through `syncInvoiceBooksNow`. That function opens its own transaction and **swallows errors** (`books/rent-postings.service.ts:133-142`: "will retry on its next change").
- **Only atomic invoice create:** `invoicePendingUtilityCharges` (`services/utility/utility-charge.service.ts:170-198`), the utility-only invoice path.

## 3. Money as `Float`: every rounding helper and where they differ

The schema has 149 `Float` fields, as ADR-010 says; about 106 of them are named like money. No Decimal type and no integer-cents type is used anywhere.

### 3.1 Named helpers
Every named helper rounds half-up to cents with `Math.round(n*100)/100`. There are at least eight copies:

| Helper | File:line |
|---|---|
| `toCents = (n) => Math.round(n * 100)` and `roundMoney = (n) => toCents(n) / 100` (the canonical pair) | `services/books/journal-rules.ts:22-23` |
| `roundMoney` | `services/owner-ledger-rules.ts:28` |
| `roundMoney` | `services/owner-invoice/owner-invoice-rules.ts:16` |
| `roundMoney` (plus `roundUnitCost` at 1e4 and `roundQuantity` at 1e6) | `services/stock/stock-rules.ts:30` |
| `round2` | `financial/charges.ts:45`, `financial/rent-periods.ts:30`, `financial/payment-split.service.ts:27`, `utility/utility-charge-rules.ts:12`, `supplier/supplier-rules.ts:54`, `utility/utility-usage.ts:16` |
| `round` | `financial/cash-and-bank-rules.ts:79`, `maintenance-cost.ts:24` |
| `roundCurrency` | `controller/admin/pos/PosController.ts:23`, `controller/admin/tenant/TenantController.ts:726` |
| `round2` local copy | `controller/admin/financial/InvoiceController.ts:108` |
| `amt = n => roundMoney(Math.max(0, n ?? 0))`, which **clamps negatives to 0** | `books/rent-posting-plans.ts:19`, `books/stock-posting-plans.ts:25`, `books/utility-posting-plans.ts` |
| `truncateWaafiAmount = Math.floor(amount * 100) / 100`, which **truncates instead of rounding** | `services/waafipay.service.ts:49` |
| Private `round` | about 15 report services in `services/report/*.ts` |

### 3.2 Inline rounding (examples)
- `owner-ledger.service.ts` rounds inline at :23, :25, :75, :83, :125, :228, :278 and :317-318.
- `financial/invoice.service.ts:99-100` rounds `paidAmount` and `balance`.
- `financial/deposit-settlement.ts` rounds at :15, :28-29, :39, :52, :61 and :64.
- `books/rent-postings.service.ts:419` rounds damages.
- `utils/lease-period.ts:111` rounds the period rent.
- `books/opening-balances-rules.ts:208`, `books/accounting.service.ts:255` and `:724`, and `books/event-postings.service.ts:79` and `:251` also round inline.

### 3.3 Places that store or add up without rounding
- **`FinancialPayment.amount`.** Stored exactly as typed (`z.coerce.number().positive()`, `validation/FinancialValidation.ts`). Its split, its Cash & Bank entry and its journal lines are all rounded.
- **Manual invoice `rentAmount`.** Stored as typed, while `totalAmount` goes through `round2`.
- **`updateInvoice`.** The `paidAmount` sum (`InvoiceController.ts:579`), total additions (:738, :743) and `nextBalance = Math.max(nextTotal - paidAmount, 0)` (:876) are all unrounded.
- **`resolveInvoiceAmounts`.** The total is unrounded (`financial/security-deposit-invoice.service.ts:54`).
- **Bulk arrears.** The arrears balance (`bulk-invoice-generate.service.ts:360`) and `arrearsTotal` (:420) are unrounded.
- **Books sums.** `event-postings.service.ts:337` and `opening-balances.service.ts:368` add Floats with no rounding.
- **`getLedgerTotals`.** It runs a Mongo `groupBy` `_sum` over Float `debit`/`credit` (`books.service.ts:615`).

### 3.4 Tolerances disagree
| Tolerance | Where |
|---|---|
| `1e-9` | `PaymentController.ts:760` (bulk pre-check), `charges.ts:189, 209`, `deposit-settlement.service.ts:224` |
| `0.001` | `owner-ledger.service.ts:85, 279`, `owner-invoice-rules.ts:236, 293, 304`, `OwnerFinanceController.ts:407`, `report/overdue.service.ts:130` |
| `0.005` | `cash-and-bank-posting.service.ts:99`, `deposit-settlement.ts:30, 53`, `owner-ledger-rules.ts:77`, `owner-invoice-rules.ts:215` |
| `0.01` | `payment-split.service.ts:131`, `LeaseController.ts:1086`, health check `HEALTH_TOLERANCE` (`financial-statements.ts`) |
| `0.02` | `charges.ts:43` `TOLERANCE` (payment allocation) |
| exact (none) | `computeInvoiceStatus` (`paidAmount >= totalAmount`, `financial/account-ledger.service.ts:43`); journal balance in integer cents (`journal-rules.ts:61`) |

**Where ADR-010's single rounding point sits.** It already exists in `normalizeJournalLines` (`books/journal-rules.ts:32-68`). It rounds each line with `roundMoney` and requires debit cents to equal credit cents, with no tolerance:

```ts
  const debitCents = out.reduce((s, l) => s + toCents(l.debit), 0);
  const creditCents = out.reduce((s, l) => s + toCents(l.credit), 0);
  ...
  if (debitCents !== creditCents) {
    throw new JournalRuleError(`The Journal Entry does not balance: ...`);
```

But the posting plans round again before reaching it, through `amt`, and the source documents have already rounded, or failed to round, at their own steps. So today money is rounded many times, not once.

## 4. Invoice generation (rent schedule → Invoice)

### 4.1 Entry points compared
| | Manual | Bulk | Auto / cron | Utility-only |
|---|---|---|---|---|
| Code | `InvoiceController.createInvoice` (:333). The logic is in the controller. | `bulkGenerateInvoices` (`financial/bulk-invoice-generate.service.ts:689`), which calls private `createLeaseInvoice` (:557) | `autoGenerateInvoicesForCompany` (`financial/auto-invoice.service.ts:43`). Called from `jobs/auto-invoice.job.ts:56` and `InvoiceController.autoGenerateInvoices` (:1218). | `invoicePendingUtilityCharges` (`utility/utility-charge.service.ts:138`) |
| `rentPeriods` | null | set: `BACK_RENT` + `CURRENT` | null | n/a (`rentAmount: 0`, `isUtilityOnly: true`) |
| Security deposit | if `includeSecurityDeposit` | if not already covered | never | no |
| Utilities | `prepareUtilityCharge`, then `attachPendingUtilityCharges` | lines, then `attachPendingUtilityCharges(id, {period})` | `attachPendingUtilityCharges` (default `PREVIOUS_MONTH`) | all waiting charges |
| Leases | any | ACTIVE + PENDING | ACTIVE only | n/a |
| Due date | from body | `currentPeriodDueDate` or `invoiceDueDate()` | `invoiceDueDate()` | `new Date()` |
| Transaction | no | no | no; no per-lease try/catch | yes |

**No deposit invoice is created when a lease is created.** `lease.service.ts:312` and `:498` only call `insertGeneratedSchedules`.

**The rent amount** always comes from the live lease: `resolveLeasePeriodRent(lease)` (`utils/lease-period.ts:118`) calls `periodRentAmount`, which is rounded at :111. The rent schedule is not the source.

**Rent schedules only mirror invoices.** `rent-schedule.service.ts:228-233` states that "a period's paid amount and status mirror the Invoice covering it; payments are never recorded against a schedule".
- Rows are built by `buildScheduleRowsForLease` (:72, pure) and inserted by `insertGeneratedSchedules(db, leaseId, companyId, lease, standard?)` (:201).
- Schedules feed invoicing only through bulk **arrears** (`bulk-invoice-generate.service.ts:352-372`), using `Math.max(0, currentRentAmount - sched.paidAmount)`. That is **today's** rent, not the schedule's `expectedAmount`.

**Duplicate check.** Before billing rent, the paths call `findExistingInvoiceForPeriod` (`financial/invoice.service.ts:67`) or `findCoveringInvoice` (`rent-periods.ts:152`). The candidates come from `loadRentCoverageInvoices` (`invoice.service.ts:28`): not deleted, not CANCELLED, not utility-only. Periods overlap under `rentPeriodsClash` (`rent-periods.ts:139`).

### 4.2 `rentPeriods`
`Invoice.rentPeriods` is a `Json?` field holding `[{periodStart, periodEnd, dueDate?, amount, kind: "BACK_RENT"|"CURRENT"}]` (`StoredRentPeriod`, `financial/rent-periods.ts:22`).
- **Write:** `mergeRentPeriods` (:78) drops amounts of 0 or less, sorts, and sets `rentAmount = round2(sum)`. `serializeRentPeriods` (:64) then stores the periods.
- **Read:** `parseRentPeriods` (:42) returns null when the field is empty. `invoiceRentPeriods` (:112) falls back to one `CURRENT` period built from `periodStartDate`–`periodEndDate` and `rentAmount`.
- **Null is written today, not only in legacy rows.** Manual and auto invoices still write null, and `updateInvoice` rewrites single-period rows (`InvoiceController.ts:786-796`).
- **Multi-period invoices cannot be edited** (:778: "Cancel it and generate it again").
- `rentPaidForPeriod` (:184) settles payments against periods, oldest first.

### 4.3 Deposits and utilities
- **Deposit:** `resolveInvoiceAmounts` (`security-deposit-invoice.service.ts:38`) computes `total = rentAmount + securityDepositAmount`, unrounded. `isSecurityDepositCovered` (:8) counts any non-cancelled invoice with `includesSecurityDeposit`.
- **Utilities, pricing:** `priceUtilityCharge` (`utility/utility-charge-rules.ts`) computes `unitsUsed = round2(current - previous)` (:55) and `amount: round2(unitsUsed * rate)` (:61). A rounded quantity is multiplied, then rounded again.
- **Utilities, adding to an invoice:** `addChargesToInvoice` (:103) fills `waterAmount`, `electricityAmount` and `wasteAmount` and sets `totalAmount = round2(...)`.
- **Utilities, placement:** `placeUtilityCharge` (:81) attaches a charge only to an unpaid PENDING or OVERDUE invoice. Otherwise the charge waits for a utility-only invoice.

### 4.4 Numbering and status
`generateInvoiceNumber` (`financial/account-ledger.service.ts:13`) picks a **random** number, not a sequential one:

```ts
  const year = String(new Date().getFullYear()).slice(-2);
  ...
    const digits = String(randomInt(0, 10000)).padStart(4, "0");
    const invoiceNumber = `INV-${year}-${digits}`;
```

It checks the number is free and then inserts, up to 20 attempts. `@@unique([companyId, invoiceNumber])` turns a race into a P2002 error and a 500. The year comes from the server clock, not the company's timezone.

`computeInvoiceStatus` (`account-ledger.service.ts:37`) works out the status:

```ts
  if (cancelled) return "CANCELLED";
  if (paidAmount >= totalAmount) return "PAID";
  if (paidAmount > 0) return "PARTIALLY_PAID";
  return dueDate < new Date() ? "OVERDUE" : "PENDING";
```

`jobs/rent-overdue.job.ts:68-71` moves PENDING to OVERDUE using the day in the company's timezone. The status function above uses the server's current instant instead. CANCELLED is terminal.

### 4.5 Books trigger
`syncInvoiceBooks(tx, …)` (`books/rent-postings.service.ts:89`) does one of two things:
- reverses the entry when the invoice is cancelled, deleted or missing;
- otherwise calls `syncJournalEntry` with `planInvoiceJournal` (`books/rent-posting-plans.ts:43`), dated `invoiceDate`.

The plan posts Dr Tenant Receivable for the total. Against it, it credits:
- Uncollected Owner Rent (with `ownerId`) or Rent Income
- Security Deposits Held
- Uncollected Supplier Utility, one line per supplier
- Utility Income for the rest

## 5. Payment recording, allocation and receipts

### 5.1 The split engine (`financial/charges.ts`, pure)
- **Default fill order:** `CHARGE_TYPES = ["SECURITY_DEPOSIT","RENT","WATER","ELECTRICITY","WASTE"]` (:13), so the **deposit is paid first**.
- **Legacy order:** `LEGACY_ORDER` (:35), with rent first, is used to replay legacy payments that have no stored split.
- **`invoiceChargeAmounts(invoice)`** (:78) derives rent as `total - deposit - utilities` when `rentAmount` is missing.
- **`storedPaymentCharges(p)`** (:105) returns null when all five `allocated*` fields are null, which marks a legacy payment. When only one of `allocatedRent` and `allocatedDeposit` is set, it derives the other from `amount` (:122-133).
- **`resolveAllocation({amount, charges, priorPaid, requested, allowOverpayment})`** (:179):
  - throws if the amount is more than owed + `TOLERANCE` (0.02);
  - a requested split must sum to the amount within 0.02;
  - with no requested split, `fillInOrder` fills the charges in order, and any excess goes to RENT.
- **`allocatePaymentsChronologically`** (:250) and **`overpaidCharges`** (:234) are the re-play helpers used by catch-up and split checks.

**DB wrapper:** `resolveNewPaymentAllocation` (`financial/payment-allocation.service.ts:30`). It loads earlier payments (not deleted, not REFUNDED, ordered `paidAt, id`) through the **global** `prisma` client, not the transaction.

**Writing a payment to the books:** `recordPaymentInBooks(tx, {companyId, payment, allocation, recordedById})` (`books/rent-postings.service.ts:176`) runs these steps:
1. `assertBooksOpenFor`
2. `assertNotOverpaid` (:259). Rent overpay is allowed when any payment carries a `gatewayReference`.
3. `recomputeInvoiceTotals` (`financial/invoice.service.ts:92`)
4. `syncInvoiceBooks`
5. `postOwnerRentCollection` for the RENT share
6. `planPaymentJournal`, then `postJournalEntry` (source `PAYMENT`)

### 5.2 Entry points compared
| | Manual `createPayment` (`PaymentController.ts:435`) | Bulk `createBulkPayments` (:613) | WaafiPay `finalizeWaafiPayTransaction` (`waafi-invoice-payment.service.ts:603`) | Deposit applied to rent `applyDepositSettlement` (`deposit-settlement.service.ts:187`) |
|---|---|---|---|---|
| Split | requested or default | requested or default | default, `allowOverpayment: true` | `{RENT: amount}` |
| Over-balance guard | 0.02 | `amount > balanceLeft + 1e-9` (:760), then 0.02 | none; the excess goes to rent | 0.005 |
| `FinancialPayment.status` | `amount >= invoice.balance ? PAID : PARTIAL` (`resolvePaymentStatus`, :171) | same, using a locally mutated balance | same | `app.amount + 1e-9 >= invoice.balance` (:224) |
| Receipt number | `body.receiptNumber?.trim() \|\| generateReceiptNumber` (:500) | same (:804) | `generateReceiptNumber`, outside the transaction (:709) | inside a loop in the transaction (:207) |
| Atomicity | one transaction | one transaction per row; returns 207 on partial success | the payment and the books commit together; the `WaafiPayTransaction` update runs after | inside the lease-termination transaction |

### 5.3 Receipt numbering: three schemes
**Rent receipts** use a count, with no unique index on `FinancialPayment.receiptNumber`. `financial/account-ledger.service.ts:6`:

```ts
  const count = await prisma.financialPayment.count({ where: { companyId } });
  const seq = String(count + 1).padStart(5, "0");
  const year = new Date().getFullYear();
  return `RCP-${year}-${seq}`;
```

The year changes but the sequence never resets.

**Owner receipts** (`OSR-YYYY-NNNN`) and **owner invoices** (`OSC-YYYY-NNNN`) take the highest existing number plus one (`owner-invoice.service.ts:319`, `owner-invoice-rules.ts:338-353`). Both have unique indexes and are retried 5 times on P2002.

**Shop sales** use an atomic counter, `allocateSaleNumber(tx, …)` (`services/shop/sale-number.service.ts`).

### 5.4 Correcting a split
`fixPaymentSplit(tx, {companyId, paymentId, split, userId})` (`financial/payment-split.service.ts`, route `POST /accounting/payments/:paymentId/split`):
- the parts must equal `payment.amount` within 0.01 (:131);
- it reverses the owner rent collection and posts it again (:153-163) with **today's** owner and fee settings;
- it re-posts the invoice's payments.

## 6. Owner ledger, owner statement, payouts and Owner Invoices

### 6.1 `OwnerLedgerTransaction` and `OwnerLedgerType`
`amount` is always stored positive. Each row also carries `runningBalance`, `referenceType`/`referenceId`, `isDeleted` and a nullable `unitId`. **There is no business date**; rows are ordered by `createdAt`, then `id`. The sign is set in `owner-ledger-rules.ts:13`:

```ts
const CREDIT_TYPES = new Set<string>(["RENT_INCOME","OWNER_TOP_UP","DAMAGE_DEDUCTION","DEPOSIT"]);
```

| Type | Sign | Meaning and posting site |
|---|---|---|
| `RENT_INCOME` | + | Rent collected for the Owner. `postOwnerRentCollection` (`owner-ledger.service.ts:135`), called from `books/rent-postings.service.ts:198` and `financial/payment-split.service.ts:155`. Idempotent per `referenceId` (`collectionOf`). |
| `SERVICE_FEE` | − | The Service Fee (commission) on that collection. Same function; `computeFeeAmount` (:16). |
| `OTHER_FEE` | − | One row per `UnitFeeSettings.additionalFees` entry. Same function. |
| `OWNER_TOP_UP` | + | Money the Owner pays in. `recordOwnerTopUp` (`books/owner-postings.service.ts:38`). Not idempotent. |
| `OWNER_PAYOUT` | − | Money the Company pays out. `recordOwnerPayout` (`books/owner-postings.service.ts:74`). Not idempotent. |
| `OWNER_CHARGE` | − | An owner-chargeable Expense or supply usage. `syncExpenseOwnerCharge` (`owner-charge.service.ts:179`, ref `EXPENSE`) and `stock/supply-usage.service.ts:142` (ref `SUPPLY_USAGE`). |
| `DAMAGE_DEDUCTION` | + | The damage part of a kept deposit. `postDepositSettlement` (`books/rent-postings.service.ts:405`), once per lease. |
| `OWNER_INVOICE_PAYMENT` | − | An Owner Invoice paid from the owner balance (`owner-invoice.service.ts:878`). The row has no `unitId`. |
| `DEPOSIT` and other legacy values | + | Read only. Renamed by `scripts/migrate-owner-ledger-types.ts`. |

Every writer goes through `postOwnerLedgerEntry` (`owner-ledger.service.ts:70`):

```ts
const amount = Math.round(Math.abs(input.amount) * 100) / 100;
const balance = await getOwnerBalance(input.ownerId, input.companyId, client);
const delta = isOwnerLedgerCredit(input.type) ? amount : -amount;
const runningBalance = Math.round((balance + delta) * 100) / 100;
```

**The fee is computed once per Payment**, using the **current** active Ownership and the **current** `UnitFeeSettings`. `UnitFeeSettings` has no effective dates and is overwritten in place (`UnitFeeSettingsController.ts:63`). `owner-ledger.service.ts:16-26`:

```ts
if (feeType === "PERCENTAGE") return Math.round(((rentAmount * feeValue) / 100) * 100) / 100;
return Math.round(feeValue * 100) / 100;
```

### 6.2 The owner statement
**No statement service function exists.** The admin statement is the Express handler `getOwnerLedger` (`controller/admin/owner/OwnerFinanceController.ts:171`, `GET /owners/:ownerId/ledger`):
- it returns live rows newest first (`createdAt desc, id desc`), 50 to a page;
- each row's stored `runningBalance` is used as-is;
- the balance shown comes from `getOwnerBalance` (`owner-ledger.service.ts:43`), the newest live row's `runningBalance`;
- it has no opening balance and no date range;
- with `includeOwnerships`, it calls `reconcileOwnershipOccupancy`, which **writes**.

Other views of the same data disagree with it:
- **Owner portal.** `getPropertyOwnerFinancials` (`report/property-owner-financials.service.ts:25`) shows **gross** rent for ACTIVE leases only and never reads the ledger.
- **Reconciliation.** `ownerLedgerBalances` (`books/books-subledgers.service.ts:23`) re-adds the ledger in integer cents. It is compared with Owner Funds Payable in `report/accounting-reports.service.ts:229`.

### 6.3 Payouts and top-ups
Routes `POST /owners/:ownerId/payout` and `/top-up`, with legacy aliases `/withdraw` and `/deposit` (`routes/admin/owner/Owner.Routes.ts:29-34`).
- The payout balance check runs **outside** the transaction: `if (parsed.data.amount > balance + 0.001)` (`OwnerFinanceController.ts:407`).
- One transaction then writes:
  - the ledger row;
  - the Cash & Bank movement (`requireFunds: true` for a payout);
  - a journal entry dated **now**: Dr Owner Funds Payable / Cr cash (`rent-posting-plans.ts:169`).
- **There is no endpoint to reverse a payout or a top-up.**

### 6.4 Owner Invoices (Management Charge)
- **Rate.** `resolveServiceChargeRate` (`service-charge-rate.service.ts:36`) checks the unit's `serviceChargeOverride` first, then the catalogue unit type's `serviceChargeRate`, otherwise returns `{amount:null, source:"NONE"}`.
- **Creation.** `createOwnerInvoice` (`owner-invoice.service.ts:357`) and `generateOwnerInvoices` (:567). The owner holding the unit on the first day of the month is billed the whole month. Unique keys are `[ownerId, periodKey]` and `[companyId, invoiceNumber]`.
- **Status.** `computeOwnerInvoiceStatus` (`owner-invoice-rules.ts:228`) counts an invoice as PAID when paid ≥ total − 0.001. No job writes OVERDUE.
- **Journal.** `planOwnerInvoiceJournal` (`rent-posting-plans.ts:245`): Dr Owner Receivable / Cr Owner Service Charge Income, one credit per unit.
- **Payment.** `recordOwnerInvoicePayment` (:772) runs in the transaction. Source `OWNER_BALANCE` posts an `OWNER_INVOICE_PAYMENT` debit; source `ACCOUNT` credits Cash & Bank. It snapshots `invoiceBalanceAfter`.

## 7. The double-entry books

### 7.1 Models
- **`LedgerAccount`** (schema l.3364): `kind` is one of ASSET, LIABILITY, EQUITY, REVENUE, EXPENSE. Other fields: `code`, `systemKey`, `cashAndBankAccountId`, `isBuiltIn`, `isActive`. `uniqueKey` takes one of three forms: `<companyId>:<systemKey>`, `<companyId>:cash:<accountId>` or `<companyId>:custom:<uuid>`.
- **`JournalEntry`** (l.3391): `sourceType`, `sourceId`, `postingKey @unique`, `number` (manual journals), `isManual`, `totalAmount Float`, `reversalOfId`, `reversedById`, `reversedAt`, `reason`, `createdById`.
- **`JournalLine`** (l.3425): `debit Float`, `credit Float`, `date` (copied from the entry), `position`, `memo`.
- **`BooksSettings`**: `booksStartDate`, `chartVersion`, `lastManualJournalNumber`, `utilitySupplierVersion`.

### 7.2 Chart of accounts (`books/chart-of-accounts.ts`)
`SYSTEM_ACCOUNT` and `DEFAULT_CHART` (l.10-92) define 30 built-in accounts:
- **1xxx assets:** 1100 Tenant Receivable (`RENT_RECEIVABLE`), 1110 Owner Receivable, 1120 Shop Receivable, 1130 Salary Advances, 1200 and 1210 Stock.
- **2xxx liabilities:** 2000 Security Deposits Held, 2100 Owner Funds Payable, 2110 Uncollected Owner Rent, 2200 Owed to Suppliers, 2210 Uncollected Supplier Utility, 2300 Loans.
- **3xxx equity:** 3000 Capital, 3100 Opening Balances, 3200 Retained Earnings.
- **4xxx revenue:** 4000 Rent Income, 4100 Service Fee Income, 4200 Owner Service Charge Income, 4300 Utility Income, 4400 Shop Sales, 4900 Other Income.
- **5xxx expenses.**

`CHART_OF_ACCOUNTS_VERSION = 4`. Each company's chart is seeded lazily by `ensureChartOfAccounts` (`books.service.ts:172`):
- every Cash & Bank `Account` gets its own ledger account;
- every Expense Category is linked through `linkExpenseCategory` (:228), and gets its own custom EXPENSE account unless its name matches a built-in alias.

A missing built-in is created on first use by `ensureSystemLedgerAccount` (:196), which is safe under a P2002 race.

### 7.3 Posting plans
A posting plan is a **pure** function from a business record to `JournalLineInput[] | null`, where null means "moves no money". A `JournalLineInput` (`posting-plans.ts:17`) has:
- exactly one account reference: `accountKey`, `cashAndBankAccountId`, `expenseCategoryId` or `ledgerAccountId` (enforced by `refOf`, `books.service.ts:308`);
- `debit` or `credit`;
- a `memo`;
- the four dimensions.

| Family | File | Behaviour |
|---|---|---|
| Rent | `rent-posting-plans.ts` | `planInvoiceJournal` (:43), `planPaymentJournal` (:99: Dr cash / Cr Tenant Receivable; then Dr Uncollected Owner Rent / Cr Owner Funds Payable for the net / Cr Service Fee Income), payout, top-up, deposit settlement and refund, owner invoice (:245). `amt` clamps negatives to 0. |
| Stock | `stock-posting-plans.ts` | **Throws** `JournalRuleError` when an account is missing (:44, :90, :147). The shop sale checks `Math.round((paid+owed)*100) === Math.round(total*100)` (:119). |
| Utility / supplier | `utility-posting-plans.ts` | Its own `amt`, plus `building()` and `supplier()` dimension helpers. `planSupplierPaymentJournal` delegates to the bulk-bill plan (:240). |
| General | `posting-plans.ts` | `planExpenseJournal` (:112) debits Owner Funds Payable when the expense is charged to an owner, otherwise the category. Also payroll, advances, transfers, Cash & Bank opening, and `planManualJournal` (:240). |

### 7.4 From source event to JournalEntry and JournalLines
`postJournalEntry(tx, {companyId, date, source:{type,id}, memo, lines, createdById}, {strict?, number?, isManual?})` (`books.service.ts:431`) is the only writer of journal entries. Its steps:
1. **Start-date gate.** `booksGate` (`journal-rules.ts:76`) returns SKIPPED when there is no `booksStartDate` or the date is before it. With `strict`, it throws.
2. **Empty plan.** No lines returns SKIPPED (NOTHING_TO_POST).
3. **Idempotency.** `postingKey = activePostingKey(companyId, source)`, which is `"${companyId}:${type}:${id}"` (:88). An existing entry returns EXISTS. A manual journal's key uses `randomUUID()`.
4. **Validation.** `normalizeJournalLines` (§3) rounds to cents, refuses negatives and two-sided lines, needs at least two lines, and requires debit and credit to balance exactly in cents.
5. **Write.** `writeEntry` (:369) creates the entry, then `journalLine.createMany` with `position` = line index and `date` = the entry date.

**Edit and cancel of a source.**
- `reverseEntry` (:478) posts the mirror image under `${postingKey}:reversal:${id}` and renames the original's key to `${postingKey}:reversed:${id}`, which frees the source to post again.
- `reverseJournalEntry(tx, {companyId, source, reason, …})` (:534) reverses by source; `reverseJournalEntryById` (:551) reverses by id.
- `syncJournalEntry` (:565) does one of three things. It reverses only when the plan is null or the date fails the gate. It returns UNCHANGED when the date and lines match in cents, dimensions included (`journal-rules.ts:162`). Otherwise it reverses and posts again.
- Nothing in the journal is ever deleted.

### 7.5 Dimensions on JournalLine
`buildingId`, `unitId`, `ownerId` and `supplierId`, all optional strings.
- **`buildingId` + `unitId`:** invoice and payment lines, deposit settlement and refund, supply usage, supplier bills, owner invoice credits.
- **Partial:** an expense debit has both but its credit has building only; a shop sale has unit only; bulk utility bills and their payments have building only.
- **`ownerId`:** Uncollected Owner Rent, Owner Funds Payable, Service Fee Income, Owner Receivable, owner-charged expenses.
- **`supplierId`:** Uncollected Supplier Utility and Owed to Suppliers only.
- **None:** manual journals and opening balances.

There is no `sourceModule` and no Fund or Book dimension yet; ADR-009 will need them.

### 7.6 Catch-up and backfill
- **`runBooksCatchUp`** (`books/books-catch-up.service.ts:481`). `findPending` (:164) scans every record type for sources with no entry; `postedSources` (:137) decides what counts as already posted. It posts one record per transaction and keeps an in-memory `RUNNING` lock.
- **`startBackgroundCatchUp`** (:511) runs `repostSupplierUtilities` (`supplier-utility-repost.service.ts:33`, versioned by `UTILITY_SUPPLIER_VERSION`), then up to 50 catch-up rounds.
- **Catch-up does not cover** DEPOSIT_SETTLEMENT, SECURITY_DEPOSIT_REFUND, PAYMENT_REFUND_KEPT, ADVANCE_RECOVERY or SALARY_ADVANCE_CANCEL.
- **`changeBooksStartDate`** (`books-start-change.service.ts:155`) runs in this order: reopen the opening balances, reverse entries before the new start (each on its own date), `moveAccountOpenings`, then catch up. **Each step is a separate transaction.**
- **`opening-catch-up.service.ts`** posts OPENING_CATCH_UP for stock batches costed late and Cash & Bank openings set late.

### 7.7 Opening balances
- **`planOpeningBalances(drafts, edits)`** (`opening-balances-rules.ts:79`) adds up in cents. Any remainder goes to the 3100 Opening Balances equity account (:118-127).
- **`gatherOpeningLines`** (`opening-balances.service.ts:97`) works each figure out **backwards from today**. Cash & Bank is today's balance minus books movements since the start. Owner Funds Payable is today's owner balance minus journal lines since the start (:390-411).
- **`confirmOpeningBalances`** (:598) posts one strict entry, OPENING_BALANCES with id = companyId. **`reopenOpeningBalances`** (:642) reverses it and every catch-up entry.
- **`setAccountOpening`** (`account-opening.service.ts`) posts ACCOUNT_OPENING for accounts such as Loans and Capital.

### 7.8 Financial statements and trial balance
- **`getLedgerTotals(db, companyId, {from?, asOf?, ledgerAccountIds?})`** (`books.service.ts:615`) runs a Mongo `groupBy` sum over Float `debit` and `credit`. `asOf` is inclusive. Reversed entries and their reversals are both counted, so they cancel.
- **`buildTrialBalance(accounts, totals)`** (`books/financial-statements.ts:95`, pure) works in cents, skips accounts with zero totals, and puts each account's net in one column. It returns `{rows, totals, difference, balanced}`.
- **Siblings:** `buildBalanceSheet` (:152, profit folded into equity), `buildProfitAndLoss` (:236), `buildExpensesBreakdown` (:325), `compareHealth` (:402).
- **`getTrialBalanceReport(db, companyId, asOf)`** (`report/accounting-reports.service.ts:176`) combines `loadStatementAccounts` (:38) and `getLedgerTotals`. The controller `AccountingController.getTrialBalance` (:306) passes `businessDayBound(asOf, true)`, the last millisecond of that day in the business timezone.
- **Health check:** `getBooksHealthCheck` (:204) compares the ledger with its subledgers at 0.01 tolerance.

### 7.9 Manual journals
- **`createManualJournal`** (`books/accounting.service.ts:820`) numbers entries MJ-0001 onwards from `lastManualJournalNumber`. It posts with `strict`, and lines on Cash & Bank accounts also go through `postCashAndBank`.
- **`reverseManualJournal`** (:876) needs a reason.
- **No edit and no delete.** Dates are parsed as **UTC midnight** (`posting-plans.ts:258`).

## 8. Cash & Bank subledger
`postCashAndBank(tx, {companyId, entries, referenceType, referenceId, description, requireFunds?, requireActive?})` (`financial/cash-and-bank-posting.service.ts`) is the only writer of `Account.balance`:
- it increments the balance atomically (CREDIT means money in);
- it writes one `AccountTransaction` with `balanceAfter`;
- the funds check is `updated.balance < -0.005` (:99).

Entries are rounded in `cash-and-bank-rules.ts:79-92`. `deleteAccount` (`AccountController.ts:239`) soft-deletes an account **with no balance check**.

## 9. Correcting a wrong document today, document by document

| Document | Edit | Cancel / void | Delete | Books effect |
|---|---|---|---|---|
| **Invoice** | In place, in `updateInvoice` (`InvoiceController.ts:537`). A paid invoice allows only notes, due date and WaafiPay settings (:598). Tenant, unit and lease are frozen once paid (:606). The total cannot go below paid (:752). Multi-period invoices cannot be edited (:778). No transaction, no credit note. | `cancelInvoice` (:939) is refused while live payments exist (`assertInvoiceCancellable`, `rent-postings.service.ts:146`). It sets `status:"CANCELLED", balance:0` and **keeps `paidAmount`**. It does not re-sync the rent schedule. | `hardDeleteInvoice` (`invoice.service.ts:178`) is refused if any JournalEntry exists for the invoice or its payments ("Cancel it instead"). Otherwise it cancels the payments and **physically deletes** the reminders, WaafiPay transactions and the invoice. `isDeleted` exists but no path sets it. | Edit: `syncJournalEntry` reverses and re-posts. Cancel: reversal. |
| **FinancialPayment** | No edit of amount, date or account. The split only, via `fixPaymentSplit`. | `cancelPaymentRecord` (`financial/payment-delete.service.ts:57`) needs a reason and refuses gateway payments (refund them instead). It calls `cancelPaymentInBooks` (`rent-postings.service.ts:289`): sets `isDeleted:true` plus the cancel fields, posts a reverse cash entry (`PAYMENT_DELETE`), reverses the owner rent collection and the journal, and recomputes the invoice. Also mounted on `DELETE /payments/:id`. | Only as a soft-deleted cancel (`listed:false` hides it). | Reversal |
| **WaafiPay payment** | none | `refundWaafiPayPayment` (`waafi-invoice-payment.service.ts:354`) calls the gateway's `reversePurchase`, then `refundPaymentInBooks` (`rent-postings.service.ts:348`): status REFUNDED, cash out, reversal. A partial refund books the part kept as `PAYMENT_REFUND_KEPT`. | none | Reversal plus a new kept-income entry |
| **OwnerInvoice** | none | `cancelOwnerInvoice` (`owner-invoice.service.ts:707`) needs a reason and is refused while live payments exist. It sets CANCELLED and `balance:0`, keeps `paidAmount` and `totalAmount`, and rewrites `periodKey` to `"YYYY-MM:cancelled:<id>"` so the month can be billed again. | none | Reversal |
| **OwnerInvoicePayment** | none | `cancelOwnerInvoicePayment` (:955) checks `assertBooksOpenFor`. For OWNER_BALANCE it **soft-deletes the ledger row and rewrites later running balances**; for ACCOUNT it posts a cash counter-entry. | none | Reversal |
| **Owner ledger row** | none | No contra rows exist. A row is set `isDeleted:true`, then `recalculateOwnerRunningBalances` (`owner-ledger.service.ts:264`) **rewrites `runningBalance` on every later row**. | soft | n/a |
| **Owner payout / top-up** | none | **none** | none | n/a |
| **Expense** | `updateExpense` (`ExpenseController.ts:748`) is refused once cancelled (:776). `syncExpenseMoney` (`books/event-postings.service.ts:95`) applies the Cash & Bank difference, re-syncs the Owner Charge (`decideOwnerChargeSync`, 0.005 threshold) and re-posts the journal. | `cancelExpense` (:992) needs a reason. It reverses the cash, the Owner Charge and the journal, and sets `cancelledAt`. `DELETE /expenses/:id` also cancels. | `deleteExpensePermanently` (`financial/expense-delete.service.ts:37`) deletes physically, only when the expense is already cancelled or never moved money. The blocker is `Math.round(state.cashStillOut * 100) !== 0`. | Reversal; the history stays |
| **PosSale** | none | `voidShopSale` (`services/shop/shop-account.service.ts:226`) checks `assertBooksOpenFor`, returns the stock, reverses the cash, and reverses the books (`reverseShopSaleBooks`). Status becomes VOIDED. | `removePosSale` (`PosController.ts:656`) voids first, then sets `isDeleted:true`. A sale that "touched nothing" (`saleTouchedNothing`, :633) is just hidden. | Reversal |
| **SupplierBill** | none | `cancelSupplierBillTx` (`services/supplier/supplier-bill.service.ts:373`) needs a reason and is refused while it has payments. It sets CANCELLED and `balance:0` and reverses the journal. | none | Reversal |
| **SupplierPayment** | none | `cancelSupplierPaymentTx` (:340) uses a guarded `updateMany` on `isCancelled:false`, then posts cash back (`moneyIn`), reverses the journal and recomputes the bill. | none | Reversal |
| **Bank transfer** | none | `undoTransfer` (`BankDepositController.ts:144`) reverses both accounts and the journal. | `DELETE /bank-deposits/:id` uses that same undo. | Reversal |
| **UtilityCharge** | none | n/a | `deletePendingUtilityCharge` (`utility/utility-charge.service.ts:413`) soft-deletes, only while the charge is not on an invoice. | none |
| **Manual journal** | none | `reverseManualJournal` | none | Reversal |
| **RentSchedule** | `updateRentSchedule` lets staff set `status` and `expectedAmount` while `paidAmount` is 0. | n/a | `deleteRentSchedule` soft-deletes. | none |

**The majority pattern, and the most recent:** cancel with a required reason, reverse the journal, and keep the row. This holds for Expense, SupplierBill, SupplierPayment, PosSale, OwnerInvoice and FinancialPayment.

**Outliers:**
- **Invoice** is edited in place and can be hard-deleted.
- **Owner ledger** history is rewritten.
- **Payouts and top-ups** cannot be corrected at all.

**Period lock.** `assertBooksOpenFor` is applied unevenly. Grep finds it in the `owner-invoice`, `supplier`, `shop`, `stock` and `utility` services and in `rent-postings`/`payment-split`. It is absent from invoice edit, invoice cancel and owner payouts.

## 10. Currency and WaafiPay

### 10.1 Currency
`companyCurrency(companyId, db = prisma)` (`services/company-currency.ts`) returns `company?.currency || "USD"`. It is used **only for formatting**: owner ledger and owner invoice messages, supplier bills, utility reminders and `OwnerFinanceController`.
- `formatMoney(amount, code)` (`utils/money.ts`) knows the symbols for USD, KES, SOS, EUR and GBP. For any other code it prints the code. It always shows 2 decimals.
- Rent receipts read `payment.company.currency` directly (`payment-receipt.service.ts:257`).
- **Other currency sources:**
  - `CompanyWaafiPaySettings.defaultCurrency ?? "USD"` (`waafipay.service.ts:222`)
  - `WaafiPayTransaction.currency @default("USD")`
  - `Lease.currency String?` (schema l.1357)
- **Hard-coded dollars:**
  - `utils/pdfGenerator.ts` prints `$`
  - `shop/shop-account-rules.ts:17` hard-codes `$`
  - the payout and top-up audit descriptions hard-code `$` (`OwnerFinanceController.ts:357, 441`)
- No amount anywhere carries a currency.

### 10.2 WaafiPay
1. **Initiate.** `initiateInvoiceWaafiPayment({companyId, invoiceId, tenantId, phone, amount?, initiatedByUserId?, fromTenantPortal?})` (`waafi-invoice-payment.service.ts:796`) is called from admin (`WaafiPayInvoiceController.ts:41`) and the tenant portal (`TenantInvoiceController.ts:214`).
   - It first reconciles in-flight transactions, then blocks if a PENDING or PROCESSING one exists. That check and the create that follows are not atomic.
   - It pays `truncateWaafiAmount(min(amount, balance))`.
   - It creates a `WaafiPayTransaction` with `referenceId @unique`, then calls `initiatePurchase`.
2. **Finalize.** `finalizeWaafiPayTransaction(referenceId, response?)` (:603) is called from the HPP webhook, the legacy callback, status polling (:1023), reconcile, and a synchronous success.
   - It returns early when the transaction is COMPLETED with a payment, or is FAILED or CANCELLED.
   - It checks for an existing payment with `gatewayReference` (no unique index, schema l.1799). It then creates the payment, cash and books in one transaction, and marks the `WaafiPayTransaction` COMPLETED **after** that transaction.
3. **Webhook.** `WaafiPayWebhookController.ts:137`.
   - The company is resolved by `?token=` or `merchant_uid`.
   - **Signature:** HPP events are verified with HMAC-SHA256 over `${timestamp}.${eventId}.${rawBody}`, with a ±300 s window and `timingSafeEqual` (`waafipay-webhook.service.ts:60-97`).
   - **Dedupe:** check, then process, then record (controller :183 and :207). It is not atomic, and an event is recorded only after it succeeds:
     ```ts
     if (eventId && (await isWaafiWebhookEventProcessed(eventId))) { return res.status(200).send("OK"); }
     ... handle ...
     await recordWaafiWebhookEvent({ ... })   // P2002 swallowed
     ```
   - **Legacy callback:** authenticated only by the query token, with no signature and no event dedupe.
   - **Refund event:** an `event === "refund"` webhook reverses the payment unless it is already REFUNDED.

## 11. Functions for the ADR-013 characterisation tests

Mask these in golden output, because they change on every run:
- random `invoiceNumber`
- `invoiceDate @default(now())`
- `new Date()` in `computeInvoiceStatus` and in utility-only due dates
- `randomUUID()` manual posting keys
- `createdAt` ordering of owner ledger rows

### 11.1 Invoice generation
- `bulkGenerateInvoices(companyId, periodStart, periodEnd, selections, buildingIds?, currentPeriodDueDate?, utilities?)` and `getBulkInvoicePreview(companyId, periodStart, periodEnd, buildingIds?, utilities?)` (`financial/bulk-invoice-generate.service.ts`)
- `autoGenerateInvoicesForCompany(companyId, {utilitiesPeriod?})` (`financial/auto-invoice.service.ts:43`)
- `invoicePendingUtilityCharges({companyId, leaseId, upTo?})`, `attachPendingUtilityCharges(invoiceId, opts)` and `recordUtilityCharge(input)` (`utility/utility-charge.service.ts`)
- `createInvoice` and `updateInvoice` are **Express handlers only**, so they need `req`/`res` doubles
- `insertGeneratedSchedules`, `syncSchedulesFromInvoices(leaseId, db?)` and `recomputeScheduleStatus` (`rent-schedule.service.ts`)
- Pure helpers:
  - `buildScheduleRowsForLease`, `resolveLeasePeriodRent`, `periodRentAmount`
  - `mergeRentPeriods`, `serializeRentPeriods`, `parseRentPeriods`, `invoiceRentPeriods`, `rentPaidForPeriod`
  - `resolveInvoiceAmounts`, `addChargesToInvoice`, `placeUtilityCharge`
  - `invoiceDueDate`, `resolveUtilitiesPeriod`, `computeInvoiceStatus`

### 11.2 Payment allocation
- Pure helpers in `financial/charges.ts`: `invoiceChargeAmounts`, `storedPaymentCharges`, `resolveAllocation`, `allocatePaymentsChronologically`, `overpaidCharges`, `remainingCharges`, `chargesToPaymentFields`
- `resolveNewPaymentAllocation(input)` and `chargeSplitsForPayments(companyId, payments)` (`financial/payment-allocation.service.ts`)
- `recordPaymentInBooks(tx, …)`, `assertNotOverpaid(tx, companyId, invoiceId)`, `cancelPaymentInBooks`, `refundPaymentInBooks` (`books/rent-postings.service.ts`)
- `recomputeInvoiceTotals(db, invoiceId)` (`financial/invoice.service.ts:92`)
- `fixPaymentSplit(tx, …)` and `listSplitProblems(db, companyId)` (`financial/payment-split.service.ts`)
- `finalizeWaafiPayTransaction(referenceId, response)`
- `settleSecurityDeposit`, `applyDepositToUnpaidRent` and `securityDepositHeld`
- `generateReceiptNumber(companyId)`
- Handlers: `createPayment` and `createBulkPayments`. The payment status rule `resolvePaymentStatus` lives in the controller.

### 11.3 Owner statement
- `getOwnerLedger(req, res)` (`OwnerFinanceController.ts:171`). It is the statement as delivered today, and it is a handler, not a service.
- `getOwnerBalance(ownerId, companyId, tx?)` and `recalculateOwnerRunningBalances(tx, companyId, ownerId)`
- `postOwnerRentCollection(tx, {companyId, unitId, rentAmount, referenceType, referenceId, recordedById?, note?})` and `reverseOwnerRentCollection(tx, {companyId, referenceId, referenceType?})`
- `computeFeeAmount(rentAmount, feeType, feeValue)`, `parseAdditionalFees(raw)` and `collectionOf(rows)`
- `ownerLedgerBalances(db, companyId, before?)` (`books/books-subledgers.service.ts:23`)
- `getPropertyOwnerFinancials({companyId, unitIds})`
- `recordOwnerPayout(tx, input)` and `recordOwnerTopUp(tx, input)`
- Owner invoices: `createOwnerInvoice`, `generateOwnerInvoices`, `recordOwnerInvoicePayment`, `cancelOwnerInvoice` and `cancelOwnerInvoicePayment`

### 11.4 Trial balance
- `getTrialBalanceReport(db, companyId, asOf)` (`report/accounting-reports.service.ts:176`). Build `asOf` as the controller does, with `businessDayBound(asOf, true)`.
- Underneath: `getLedgerTotals(db, companyId, opts)` (`books.service.ts:615`), `loadStatementAccounts(db, companyId)` (:38) and `buildTrialBalance(accounts, totals)` (`financial-statements.ts:95`, pure)
- Alongside: `getBalanceSheetReport`, `getProfitAndLossReport` and `getBooksHealthCheck(db, companyId, now?)`
- Setup: `ensureChartOfAccounts` and a `booksStartDate` (without one, every posting is SKIPPED). The state comes from `postJournalEntry`, `syncInvoiceBooks`, `recordPaymentInBooks`, `confirmOpeningBalances` and `runBooksCatchUp`.

---

## 12. Observations (recorded, not fixed)

### Rounding and drift
1. **Rounding happens many times, not once (contrary to ADR-010).** It happens at document level, in plan `amt`, and in `normalizeJournalLines`. Payment `amount` and manual invoice `rentAmount` are stored unrounded, while their derived amounts are rounded. Sub-cent differences can therefore open between `Account.balance` or `FinancialPayment.amount` and the ledger.
2. **Five different tolerances** (1e-9, 0.001, 0.005, 0.01, 0.02) plus exact comparison. Examples:
   - The bulk pre-check (1e-9) and `resolveAllocation` (0.02) can disagree near the balance.
   - `computeInvoiceStatus` is exact. So an invoice can be left PARTIALLY_PAID by 0.01 that allocation considered fully settled.
3. **WaafiPay truncates** (`Math.floor`) where everything else rounds half-up.
4. **Utility pricing rounds twice.** It rounds `unitsUsed`, then rounds again after multiplying. `supplier-utility-rules.ts:328` also rounds twice.
5. **Percentage Service Fees are rounded per Payment,** so splitting a payment changes the total fee. A FIXED fee is charged **per Payment**, not per period, so two part-payments are charged it twice (accepted in a comment at `rent-posting-plans.ts:127`).
6. **Stored Float totals with no check against the lines:** `JournalEntry.totalAmount`, `Account.balance`, `OwnerLedgerTransaction.runningBalance`, `Invoice.paidAmount`/`balance`. Only the health check compares them, and it allows 0.01 per check.
7. **Bad input handled three ways.** Rent and utility plans quietly clamp negative amounts to 0, stock plans throw, and `normalizeJournalLines` throws. A negative charge vanishes from the books without an error.

### Editing and history
8. **Owner ledger history is rewritten.** Soft delete plus `recalculateOwnerRunningBalances` changes running balances on rows already shown, with no contra row. A printed statement no longer reproduces.
9. **The owner ledger has no business date.** Back-dated payments land at "now", and opening Owner Funds Payable is worked out backwards from today's balance.
10. **Corrections use today's settings.**
    - A split correction and the catch-up use **today's** owner and today's `UnitFeeSettings`, which has no history. Old rent can move to a new owner, or old fees be re-priced.
    - The expense Owner Charge keeps its original owner instead, so the two paths disagree.
    - Catch-up decides an invoice's owner from the current Ownership (`books-catch-up.service.ts:186`).
11. **Arrears follow today's rent.** Bulk back rent is today's lease rent minus the schedule's paid amount, not `expectedAmount`, so a rent change rewrites past arrears.
12. **Invoices are edited in place with no credit note.** Hard delete removes rows physically, and the `isDeleted` flag is never set.
13. **Cancelled documents are inconsistent.** Cancelled Invoices and OwnerInvoices keep `paidAmount` but set `balance: 0`, so total − paid ≠ balance.
14. **Utility charges stay pointed at dead invoices.** Cancelling or deleting an invoice leaves `UtilityCharge.invoiceId` pointing at it. The charge is never pending again, and the overlap check blocks re-entering it, so the revenue is lost.
15. **Payouts and top-ups cannot be corrected,** and the payout balance check runs outside the transaction (`OwnerFinanceController.ts:407`).
16. **Re-posting can move rent between payments.** Catch-up sorts payments by `paidAt` only (l.227), while the live path also sorts by creation. The rent share can move between payments compared with the owner ledger.

### Concurrency and idempotency
17. **Duplicate receipt numbers.** `RCP-` numbers come from a count and have no unique index, so concurrent payments, and user-typed numbers, can collide. In `applyDepositSettlement` the count runs on the global client inside a transaction loop (`deposit-settlement.service.ts:207`). A settlement covering several invoices therefore gives them all the same number.
18. **Duplicate invoice numbers.** They are random, checked and then inserted; a race fails with a 500. The year is the server's, not the company's.
19. **Running-balance race.** The owner `runningBalance` is computed by reading the newest row and then inserting, with no lock. Two postings at once can fork the balance.
20. **One WaafiPay transaction can create two payments.**
    - The webhook, polling, reconcile and synchronous success can all call finalize at once.
    - The `gatewayReference` check is outside the transaction, there is no unique index on it, and `assertNotOverpaid` exempts gateway payments from the rent-overpay check.
21. **Customer pays, no payment recorded.** If the customer approves after a staff cancel or the 5-minute stale auto-fail, finalize returns early for FAILED or CANCELLED and no payment is recorded.
22. **Webhook amounts are never checked.** The webhook's amount and currency are not compared with the transaction. Event dedupe is not atomic, and the legacy callback has no signature.
23. **Partial refunds.**
    - `reversePurchase` sends no amount, so the gateway reverses the full amount, while the ledger refunds only part and books the rest as kept income.
    - The REFUNDED payment is then dropped entirely from `recomputeInvoiceTotals`, which reopens the invoice in full.
24. **Invoices can be missing from the books.** Invoice creation is not transactional and `syncInvoiceBooksNow` swallows failures, so an invoice can sit unposted until it is next touched or catch-up runs.
25. **Some entries are never recovered.** Catch-up skips deposit settlements and refunds, the part kept from a partial refund, and advance entries. Deposit settlement and refund entries are keyed per lease, so a second settlement or refund returns EXISTS and is never posted.
26. **Start-date change and catch-up lock.** `changeBooksStartDate` is not atomic, and the catch-up lock only works within one server process.

### Inconsistencies
27. **Three currency sources** (Company, WaafiPay settings, `Lease.currency`) plus hard-coded `$` in PDFs, shop rules and audit text. This breaks ADR-010's one currency per Company.
28. **OVERDUE is decided two ways.** `computeInvoiceStatus` uses the server's current instant, and `rent-overdue.job` uses the company timezone day. Owner invoices are never moved to OVERDUE, and utility-only invoices are due immediately (`new Date()`).
29. **Manual journal dates are UTC midnight,** while reports use business-timezone day bounds. Manual journals may post to subledger-backed accounts (Tenant Receivable, Owner Funds Payable) with no dimensions, which breaks per-owner reconciliation.
30. **Expense reports disagree with P&L.** `buildExpensesBreakdown` leaves out reversed pairs, while P&L counts both on their own dates. An expense cancelled in a later period appears in the original period's P&L but not in its breakdown.
31. **Dead or misleading code.**
    - `invoiceDepositPaid`, `invoiceRentPaid` and the `…Outstanding` helpers (`billing-period-match.ts`) assume rent is paid first, while live allocation pays the deposit first.
    - `discountType`/`discountValue` on a payment are stored and never applied.
    - The comment at `InvoiceController.ts:1217` says auto-invoice reads schedules; it does not.
    - `owner-invoice.service.ts:58` says books posting is deferred; it is not.
    - `rent-schedule.service.ts` cites "ADR 0001", an older numbering.
32. **`FinancialPayment.status` (PAID/PARTIAL)** is a snapshot taken against the pre-payment balance and never recomputed. Rent receipts print the invoice's **current** balance rather than the balance after that payment.
33. **Soft-deleting a Cash & Bank Account with a balance is allowed,** after which payments into it can no longer be cancelled.
34. **Per-unit owner views miss invoice payments.** `OWNER_INVOICE_PAYMENT` rows have no `unitId`, so the per-unit owner ledger view (`UnitAssignmentController.ts:610`) drops them. The owner portal shows gross rent from active leases only, which disagrees with the owner ledger.
35. **The owner statement's GET writes.** `getOwnerLedger` with `includeOwnerships` calls `reconcileOwnershipOccupancy`, so a statement read changes data.
36. **Owner invoice preview and creation can differ.** `previewOwnerInvoiceGeneration` adds unrounded rates, while `createOwnerInvoice` rounds each line. They diverge when a rate has more than 2 decimals.
37. **Legacy owner-ledger values may fail to load.** `WITHDRAWAL` is tested in `isOwnerLedgerCredit` but is not in the `OwnerLedgerType` enum. Un-migrated rows with it would fail to load, despite the schema comment promising legacy values still load.
