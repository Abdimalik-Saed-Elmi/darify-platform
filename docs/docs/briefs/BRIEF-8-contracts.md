# Brief 8: the contract every section works to

**Written by the orchestrator at 06:03 on 2026-11-07, before any section started.** Ten sections build in parallel against this file. Where a section needs something another section owns, it writes against the interface below and says so in its report. It does not wait.

## 0. The base

- **sukaan-api `spike/three-lines-base` @ `9043585`** = the steps 3–7 rehearsal (`628cf7d`) + the Tier 2 tip (`a083872`). It merged with no conflicts.
- It adds two register lines: `PostingFailure` → books, and `DocumentNumberCounter` → **books**, so any Module may number its own documents.
- The architecture test is 55/55 and `tsc --noEmit` is clean.
- The port (`spike/p0-q4-14-port`) is **not** in the base. It was stacked on the pre-rehearsal step line. Only section A touches it.

## 1. Three facts the brief does not state, found in the code at 06:00

These shape every section. The orchestrator files each one in round 6.

1. **PM's money machinery is in the pm area, and assoc and sales may not read pm** (ADR-041(c), `src/architecture/areas.ts`).
   - These are all pm by the code map: `src/services/financial/**` (the invoice run, the payment, receipt and split services, the WaafiPay invoice payment), `src/services/owner-invoice/**`, `src/services/report/**` (statements, ageing), and Invoice and FinancialPayment.
   - So "reuse the invoice run" cannot mean "assoc calls PM's service". The build would fail the architecture test.
   - **What assoc and sales may lawfully reuse as it stands:**
     - **books**: the posting service, posting plans, journal rules, chart of accounts, money Accounts, PaymentMethod, the WaafiPay rails (`waafipay.service.ts`, `WaafiPayTransaction`), PostingFailure, DocumentNumberCounter.
     - **platform**: `src/lib/**` (prisma, logger, audit writer, Spaces), `src/utils/money.ts`, `src/utils/errors.ts`, `src/services/sms/**`, messaging, `pdf-settings`.
     - **core**: Unit, Property, Address, Person, Ownership (`ownerShare`, `personId`), UnitEvent, Document, and their services under `src/areas/core/**`.
2. **`pm.rental_unit` does not exist.** Rental fields still sit on `Unit`, and step 9 moves them, deferred to Brief 9. **The Management Mandate does not exist either** (step 8), so its `periodApportionment` (ADR-046) has no field yet.
3. **The order of the kernel split.** Round 5 (R5-B-6) and THREE-LINE-COMPLETION-PATH put the kernel split *before* any assoc or sales code. Brief 8 writes that code tonight and leaves the split as design only. The mitigation is in rule R4 below.

## 2. How sections reuse ("lift, don't copy")

When a section needs PM machinery that sits in a pm-mapped file:

- **R1. Lift it.** Move the **module-neutral part** into a home the new module may read:
  - `src/services/books/` (books) for anything that posts, numbers or touches the money rails;
  - `src/utils/<name>.ts` (platform, beside `money.ts`) for a pure function with no model.
  
  Map the new file in `code-area-map.ts`. **PM then imports the lifted code** (the old file calls it), so there is still one implementation.
- **R2. Prove the lift moved nothing.** The golden master must be **byte-identical** to the base's on the demo seed, and PM's existing tests must pass unchanged. A lift that changes the golden master has changed PM, and it is reverted.
- **R3. One owner per lift.** A section may lift only what the table below gives it. If you need a lift another section owns, write against the interface it will export, as named below, and say so.
- **R4. Kernel-split readiness.** New assoc and sales code reaches the machinery (prisma, logger, errors, audit writer, Spaces) **directly from `src/lib/**` and `src/utils/**`, as PM does**, not through a new wrapper. The kernel split then moves those files once, for every area alike. **Do not invent a per-module re-export layer.**
- **R5. Every report has a reuse table:** *reused unchanged · extended or parameterised · lifted (from → to) · new*, with a line count for each. The orchestrator totals them. "New" must be only what is genuinely about the new domain.

| Lift | Owner | Exported interface (others write against it) |
|---|---|---|
| Document numbering (counter + floor) out of `account-ledger.service.ts` | **C** | `src/services/books/document-numbering.ts`: `nextDocumentNumber(db, { companyId, kind, period, floor: () => Promise<number> })`. PM's receipt and invoice numbers keep calling it. |
| Largest-remainder apportionment, with a record of the residual cent | **C** | `src/utils/apportion.ts`: `apportionLargestRemainder(totalMinor: number, weights: {key: string, weight: number}[], tieBreak: {lastResidualKeys?: string[]})` → `{key, amountMinor, residualMinor}[]` |
| Payment application order and overpayment classification (C5 / M1 rules) out of `payment-split.service.ts` | **D** | `src/utils/payment-application.ts` (pure): `applyOldestFirst(amountMinor, openItems[])` → allocations + overpaymentMinor, plus the C5 no-exemption rule as a pure check |
| Arrears ageing buckets | **D** | `src/utils/ageing.ts` (pure): `ageBuckets(items, asOf)` |
| Owner statement: assembling lines and balances | **E** | `src/utils/statement-lines.ts` (pure); the PDF goes through sukaan-web's existing template |
| Deposit-as-liability posting plan | **G** | a books posting plan in `src/services/books/` (the `posting-plans.ts` pattern) |

## 3. Who owns which model

- **New collections are prefixed** (ADR-021): `assoc_`, `sales_`, `pm_`.
- **Add your models to the end of `prisma/schema.prisma`**, inside one block marked `// ===== brief 8 section X =====`. Register each in `area-register.ts`.
- **A section that needs a model it doesn't own** copies only the listed fields into a block marked `// ===== STUB of section Y (contract) =====`. Integration drops the stub in favour of the owner's version.
- **Owners may add fields, but not rename or retype the ones listed here.**
- **Money:** compute in integer minor units, using the representation `src/utils/money.ts` and PM already use. Never use a float sum for a total that must be exact (ADR-004, ADR-010).

| Section | Model (collection) | Fields every section may rely on |
|---|---|---|
| B | `Association` (`assoc_associations`) | id, companyId, propertyId?, name, periodApportionment `PeriodApportionment` (WHOLE_PERIOD \| PRO_RATA), isDeleted |
| B | `AssocUnit` (`assoc_units`), the role table | id, companyId, associationId, unitId, effectiveFrom, effectiveTo? (never deleted) |
| B | `ParticipationQuota` (`assoc_quotas`) | id, companyId, associationId, unitId, basisPoints Int, effectiveFrom, effectiveTo? (a change is a new row) |
| C | `AssocBudget` (`assoc_budgets`) | id, companyId, associationId, periodStart, periodEnd, totalMinor Int |
| C | `LevyRun` (`assoc_levy_runs`) | id, companyId, associationId, budgetId, periodStart, @@unique(associationId, periodStart) |
| C | `Levy` (`assoc_levies`) | id, companyId, associationId, levyRunId, unitId, personId, levyNumber, amountMinor Int, residualMinor Int, dueDate, periodStart |
| D | `LevyPayment` (`assoc_levy_payments`) | id, companyId, associationId, personId, amountMinor, receiptNumber, paidAt |
| D | `LevyAllocation` (`assoc_levy_allocations`) | id, companyId, levyPaymentId, levyId, amountMinor, sequence |
| E | `AssocReconciliation` (`assoc_reconciliations`) | id, companyId, associationId, periodStart, bankMinor, fundMinor, ownersMinor, status |
| F | `InventoryItem` (`sales_inventory_items`), the role table | id, companyId, unitId, effectiveFrom, effectiveTo? |
| F | `Listing` (`sales_listings`) | id, companyId, inventoryItemId, unitId, askingPriceMinor, state |
| F | `RentalUnit` (`pm_rental_units`), the **minimal** pm role table | id, companyId, unitId, effectiveFrom, effectiveTo?. No rental fields move: that is step 9. |
| G | `Deal` (`sales_deals`) | id, companyId, listingId, unitId, buyerPersonId, state |
| G | `DealEvent` (`sales_deal_events`) | id, companyId, dealId, fromState, toState, occurredAt, byUserId?, note |
| H | `TitleChain`, `TitleLink`, `TitleEvidence`, `DoubleSaleHold` (`sales_title_*`) | H's choice. G calls **`assertNoDoubleSale(db, { companyId, dealId })`** from `src/areas/sales/double-sale.ts`, which throws `DoubleSaleBlocked` carrying the hold record. |

**The association's money in books (C, D and E all write against this).**
- **The fund dimension is a LedgerAccount, not a new JournalLine field.** No books model changes, so PM's journals and the golden master are untouched.
- **E owns** `ensureAssociationAccounts(db, { companyId, associationId })` in `src/services/books/association-accounts.ts`. It returns `{ leviesReceivableId, fundId, ownerCreditId, bankAccountId? }`.
- **The levy is never Company income** (the same rule as an owner's rent, ADR-046 / R5-A2-1a). **C** posts a levy as Dr leviesReceivable / Cr fund. **D** posts a payment as Dr bank-or-cash / Cr leviesReceivable, and any excess as Cr ownerCredit, which is a liability.
- **B adds `moneyAccountId String?` to `Association`:** the books money `Account` the association banks into.
- **If the account codes need a decision, E takes the smaller option and records it.** C and D call the function and do not invent codes.

**Code locations:**
- New area code goes in `src/areas/assoc/**` and `src/areas/sales/**`. Map them in `code-area-map.ts` if they aren't mapped already.
- HTTP goes through controllers and routes, following the existing pattern. `src/routes/**` is the composition root.
- **A cross-module orchestration** (section I) lives where the code map lets two modules meet: the composition root or core events. It never sits in one module reading the other.

## 4. What every section does

- **Worktree:** `git -C C:\dev\sukaan-wt\three-base worktree add -b <your branch> C:\dev\sukaan-wt\b8-<x> spike/three-lines-base`.
- **Dependencies:** run `npm ci` in your own worktree. **Never use a junction or symlink for node_modules, and never run `git worktree remove`.**
- **Your own mongod:** `GM_MONGO_PORT` and `GM_MONGO_DBPATH=C:\dev\sukaan-wt\.mongo-b8-<x>`. **Stop it when you finish.**
- **The golden master:**
  - Before your first commit, run the base golden master on your mongod. Use the procedure in `docs/plans/PHASE-0-harness-proof.md`, `docs/plans/SPIKE-steps-5-7.md` and `docs/findings/TIER-2-deltas.md`: the seed is saved with the base's code, and the steps' hooks run through `GM_BEFORE_EXERCISE`.
  - **Every commit must compare identical to the base,** because new modules and lifts add nothing to PM's outputs. Put the result in the commit message.
- **The architecture test passes on every commit:** `npx vitest run src/architecture`.
- **Commits:** `git -c user.name=abdimalik -c user.email=abdimaliksaedelmi@gmail.com commit`, with no co-author or attribution line. Push your branch. **Never force-push, never delete a branch, never merge another branch.**
- **No secrets in any file.** Never print or copy anything from `copyData.js` or its history. **Execute nothing from `docs/ops/DROPLET-RUNBOOK.md`.**
- **Decisions:**
  - **Two safe options, one smaller:** take the smaller and add one line under `## RUN-DECISIONS` in your report.
  - **A candidate for round 6:** money, the client's real data, anything irreversible, a contradiction of an accepted ADR, or a difference a user would notice. Put it under `## Round 6 candidates`, with the question, the options, the default you followed, and what changes if that default is wrong.
  - **Do not write to `RUN-DECISIONS.md`, `PHASE-0-questions-round-6.md` or `BRIEF-8-progress.md` yourself.** The orchestrator files them, which is how round 6 stays short.
- **Report:** `C:\dev\sukaan property\docs\briefs\b8\<X>-report.md`. **Don't commit to the docs repo** (except section A for its own docs, and J for its own docs, and only when told to).
  - It contains: the branch and tip; what is done against the brief's "done when"; the reuse table (R5); the golden-master and architecture-test results; tests; RUN-DECISIONS lines; round 6 candidates; and anything in the brief that is wrong, with why.
- **Mongo ports:** A 27140 · B 27141 · C 27142 · D 27143 · E 27144 · F 27145 · G 27146 · H 27147 · I 27148 · J 27149 · ledger 27150 · architecture reviewer 27151 · integration 27152.

## 5. Amendment 1 (06:42), after the architecture review of the base (`b8/ARCH-REVIEW-base.md`)

These override §1–§3 where they differ. The sections have already branched, so these come as rules rather than as a new base commit.

- **A1. Rename F's `InventoryItem` to `SalesInventoryItem`** (`sales_inventory_items`), with the reference field `salesInventoryItemId`. A stock model named `InventoryItem` already exists (`schema.prisma:2900`, `area-register.ts:141`). G and I update their stubs to match.
- **A2. Every new file outside `src/areas/<area>/**` and `src/services/books/**` needs its own explicit line in `code-area-map.ts`.** `src/utils/<new>.ts` is **not** platform by default: the platform rules list files one by one. An unmapped file is silently unchecked (`code-check.ts:148-151`), so leaving a new file unmapped is a review failure. This covers new controller and validation folders too. Make sure no new name matches an existing glob by accident.
- **A3. References outside your own area are plain `String @db.ObjectId` scalars, with no `@relation`.** That is the Person and UnitEvent pattern; ADR-020 forbids new mirror lists. **Never edit `mirror-snapshot.json`.** **Read Unit only with an explicit select of physical fields:** no `status`, no rent fields, and no include of any mirror list.
- **A4. Module code reaches the machinery through these named files:** `src/lib/prisma.ts`, `src/lib/logger.ts` (or `src/utils/logger.ts`), `src/lib/audit-logger.ts`, `src/lib/digitalocean-spaces.ts`, `src/utils/money.ts`, `src/utils/errors.ts`, `src/utils/pdf-settings.ts` and `src/utils/company-*.ts`. **No raw `db.collection(...)` in module code.**
- **A5. Corrections to §1:**
  - `src/services/report/**` is **unmapped**, and so unchecked under ADR-041(k), not pm. **Don't build on it:** its importing would pass the test only because the test can't see it.
  - The owner statement's source is `src/services/owner-ledger*.ts` (pm).
  - **The ageing buckets already exist in books** (`src/services/books/books-subledgers.service.ts:253-299`). Section D **reuses them from books** and does not lift them to `src/utils/ageing.ts`.
  - **`WaafiPayTransaction` and the WaafiPay webhook are NOT reusable by assoc or sales.** The transaction requires a pm Invoice and Tenant (`schema.prisma:2830-2833`). Levy and deposit payments tonight are manual (cash, bank or mobile-money receipts recorded by staff) through the books money Accounts. The gateway is a written interface and a gap.
- **A6. Numbering (C):**
  - `nextDocumentNumber` takes `format` and `isTaken` callbacks as well, because the existing code needs them (`account-ledger.service.ts:131-155`).
  - **`RECEIPT` and `INVOICE` are reserved for PM.** Every other kind is module-prefixed (`ASSOC_LEVY`, `ASSOC_RECEIPT`, `SALES_DEPOSIT_RECEIPT`).
  - The sequence is per Company, per kind, per period. For assoc, the period key is `<associationId>:<year>`, so each association numbers its own documents; that is a round 6 candidate.
- **A7. The association's money: ADR-009 says "Books (the Company's own, plus one per Association)".** §3's "LedgerAccounts in the Company's book" contradicted that. **The new default follows the ADR:**
  - **E** adds an opaque `bookRef String?` to the books models that need it. Null means the Company's own Book, and today every row is null. Hide the field from frozen responses through `FROZEN_RESPONSE_OMIT` in `src/lib/prisma-client-options.ts`, so the golden master stays byte-identical.
  - `ensureAssociationAccounts` creates the association's accounts **in the association's Book** and also returns `bookRef`.
  - C and D post with that `bookRef`.
  - **The Company's trial balance is unchanged.** Each association Book balances on its own.
  - If this turns out larger than a few files, E takes the smaller lawful route and records why. **Don't fall back silently to the Company's Book.**
- **A8. Section I:** the composition root may only **call functions that modules export**. No Prisma delegate appears in `src/routes/**`.
- **A9. Schema and register conflicts.** Keep your additions in your marked block, and put your register and code-map lines in one marked block per section: `// ----- brief 8 section X -----`. The orchestrator merges the blocks at integration.
