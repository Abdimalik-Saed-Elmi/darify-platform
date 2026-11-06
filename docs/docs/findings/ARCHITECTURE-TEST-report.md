# Architecture test (plan step 2): spike report

**Date:** 2026-11-06
**Branch:** `spike/architecture-test` in sukaan-api, commit `ddfbd54` on `bb33179`, authored by abdimalik. It was built early under ADR-035 and is merged into `phase-0/boundaries` only after that branch is cut.
**Constraints met:** no database connection, no `prisma generate`, no new dependency, and the committed `schema.prisma` is unchanged. The code check uses the TypeScript parser already in the project's dev dependencies.
**Code:** `src/architecture/`
- `areas.ts`: the dependency rules.
- `area-register.ts`: the model → area table, with the basis for each placement.
- `known-violations.ts`, `known-code-violations.ts`, `core-mirror-snapshot.json`.
- The checker: `prisma-schema.ts`, `schema-check.ts`, `code-check.ts`, `code-area-map.ts`, `load-repo.ts`.
- `architecture.test.ts` (7 tests) and `architecture-negative.test.ts` (19 tests).

## Result

- The full suite passes: **61 files and 710 tests** (684 before, plus 26 new), and `tsc --noEmit` is clean. The agent ran it, and the orchestrator re-ran the architecture tests: 26/26.
- **The test fails on both violations, and the orchestrator proved it independently** with edits different from the agent's own:

| Edit (temporary, reverted with `git checkout`) | Result |
|---|---|
| Add a stored relation `Unit.probeLease → Lease` | ✖ `New cross-area stored link: Unit.probeLease -> Lease (core -> pm) at schema.prisma:808. core may not read pm` |
| Add a mirror list `Building.probeInvoices → Invoice` (with its relation on Invoice) | ✖ `Core model gained a mirror list not in the snapshot: Building.probeInvoices -> Invoice. ADR-020 …` |
| After each revert | ✔ 7/7 passed |

  The agent's own proof used `Unit.currentLease → Lease` and `Unit.staffAssignments`, with the same outcome.

## Definitions

- **Stored link:** a relation field with `fields:`.
- **Implied link:** an `@db.ObjectId` scalar named `…Id` or `…Ids` whose trailing words name a model (for example `parentCompanyId` → Company). It is enforced the same as a stored link. The 33 that name no model (`createdById`, `sourceId`, `referenceId` and so on) are left unchecked, so the deliberately opaque references of ADR-009 and ADR-019 stay outside the check.
- **Mirror:** a relation field with no `fields:`. Mirrors are ignored for direction, and mirrors on core models are snapshotted (ADR-020).
- **AuditLog** may declare no relation at all (ADR-019).
- **Stale entries:** an allowlist or snapshot entry that no longer exists fails the build and names the line to delete. Deleting a line never fails.
- **Register drift:** the build fails if the schema and the register disagree in either direction, or if a collection name changes (ADR-021).

## Area register: all 96 models placed

| Area | Count | Models |
|---|---|---|
| core | 6 | Building, Unit, UnitType, Facility, Ownership, Document |
| platform | 16 | Company, CompanySettings, CompanyPdfSettings, User, AuditLog, Notification, NotificationDelivery, CompanySmsSettings, CompanyWhatsAppSettings, PlatformIntegrationSettings, PlatformEmailTemplate, EmailTemplate, SmsBatch, SmsMessage, OutboundMessage, ScheduledDemoMessage |
| pm | 17 | Tenant, Lease, LeaseTenant, RentSchedule, Invoice, InvoiceReminder, UtilityCharge\*, FinancialPayment\*, UnitFeeSettings, OwnerLedgerTransaction\*, OwnerInvoice, OwnerInvoiceLine, OwnerInvoicePayment, StaffAssignment\*, MaintenanceRequest (P), Expense (P), ExpenseCategory (P) |
| books | 11 | LedgerAccount, JournalEntry, JournalLine, BooksSettings, Account, AccountTransaction, BankDeposit, PaymentMethod, CompanyWaafiPaySettings, WaafiPayTransaction, WaafiPayWebhookEvent |
| billing | 8 | SubscriptionPlan, SubscriptionFeatureDefinition, SubscriptionPlanFeature, CompanyMembership, PlatformPayment, PromoCode, PromoCodeUsage, PlatformWaafiPayTransaction\* |
| utility | 9 | UtilityCompany, UtilityCustomer, UtilityBill, UtilityCompanyPdfSettings, UtilityCompanySmsSettings, UtilityCompanyWhatsAppSettings, UtilityCompanyIntegrationSettings, BulkUtilityBill\*, BulkUtilityBillPayment\* |
| shop | 7 | SaleProductCategory, SaleProduct, SaleProductStockReceipt, PosSale, PosSaleLineItem, PosSaleCounter, PosTenantPayment |
| stock | 11 | InventoryCategory, InventoryItem, InventoryStockReceipt, InventoryUsage, UnitOfMeasure, StockBatch, StockBatchDraw, StockAdjustment, Supplier, SupplierBill, SupplierPayment |
| hr | 11 | Designation, Employee, Allowance, Deduction, SalaryStructure, SalaryStructureAllowance, SalaryStructureDeduction, SalaryAdvance, Payroll, PayrollLine, Payslip |

(P) marks a placement ADR-019 calls provisional. \* marks a judgement call that needs your decision (see "Placements needing a decision").

## Dependency rules (`areas.ts`)

An area may always read itself. Otherwise:
- platform reads nothing.
- core reads platform.
- books reads platform and core.
- billing reads platform.
- pm, utility, shop, stock and hr each read platform, core and books.

Where the ADRs don't settle a direction, the most restrictive reading was taken and today's crossings were allowlisted. Those directions are: line → stock/hr, stock ↔ hr, line → line, billing → core/books, and core/hr → billing.

## Shrink-only allowlists

- **Schema: 26 entries** (19 relation links and 7 implied ids).
  - platform → billing: `Company.currentPlan`, `Company.currentMembership`
  - platform → utility: `User.utilityCompany`, `User.utilityCompanyIds`
  - platform → core: `SmsBatch.building`, `SmsMessage.building`
  - core → pm: `Document.tenant`, `Document.lease` (ADR-014, removed in plan step 10)
  - books → pm: `WaafiPayTransaction.invoice`, `.tenant`, `.financialPaymentId`
  - books → stock: `JournalLine.supplierId`
  - utility → pm: `UtilityCustomer.tenant`, `UtilityBill.tenant`
  - shop → pm: `PosSale.tenant`, `PosTenantPayment.tenant`
  - stock → pm: `InventoryUsage.maintenanceRequest`, `InventoryUsage.ownerLedgerTransactionId`, `SupplierBill.category`
  - pm → stock: `Expense.supplier`
  - pm → utility: `UtilityCharge.utilityCompanyId`
  - utility → stock: `UtilityCompany.supplier`, `BulkUtilityBill.supplier`
  - shop → stock: `SaleProduct.baseUnit`, `.buyingUnit`, `SaleProductStockReceipt.stockBatchId`
- **Code: 226 entries.**
  - By source area: books 107, platform 37, core 22, stock 18, shop 16, utility 11, pm 9, billing 5, hr 1.
  - By kind: 174 model accesses, 49 imports and 3 uses of a core mirror.
- **Core mirror snapshot: 28 entries** (Building 11, Unit 15, UnitType 1, Facility 1). Of these, 22 point at areas core may not read.

## Code-check coverage

460 production files are scanned. Tests and `src/architecture` are excluded.

| Group | Files | Detail |
|---|---|---|
| Mapped and checked | 314 | platform 100, pm 82, books 34, utility 30, stock 18, billing 17, core 16, hr 9, shop 8 |
| Composition roots, unchecked by design | 80 | `src/index.ts` and `src/routes/**` |
| Unmapped | 66 | `services/report` (28), dashboards, branch and automation controllers, `services/ai`, the jobs runner and scheduler, `src/prisma`, types, generic utils |

Any future file under `src/areas/<area>/**` is mapped automatically.

**Detected:**
- Prisma delegate access through any receiver, including calls split over several lines.
- Imports, `require()` and dynamic `import()`, resolved through `@/` and relative paths.
- Mirror-named keys in core files.

**Limits:**
- Mirror use is matched by field name, not by type, so it can raise false alarms. The agent's second proof edit flagged `BuildingController.ts:206`. It shouldn't miss a real use.
- Prisma type references are not checked.
- Dynamic `prisma[x]` access is not detected.
- Nested relation loads in non-core files are not checked.
- `scripts/` is not scanned.

## Placements needing a decision

- **StaffAssignment → pm.** Today it is MANAGER-only and is backfilled as PM Role Assignments. The generalised Role Assignment (ADR-015) spans Modules, so platform or core are the alternatives.
- **UtilityCharge → pm.** It is the in-house charge billed on the rent Invoice.
- **BulkUtilityBill and BulkUtilityBillPayment → utility.** In substance they are supplier bills, which would make them stock.
- **FinancialPayment → pm.** It is a pm Source Document.
- **OwnerLedgerTransaction → pm.** It could be books, but ADR-009 doesn't list it.
- **PlatformWaafiPayTransaction → billing.** It is Sukaan's own subscription money.
- **CompanySettings → platform**, as ADR-019 says, although its content is almost all PM preferences.
- **ExpenseCategory** is provisional with Expense. Stock's SupplierBill uses it.

## Rule questions (copied into the round-2 draft)

1. May pm, utility and shop read stock and hr? CONTEXT.md says any Module may use them. Today this is denied, which costs 6 schema and 19 code allowlist entries.
2. Plan limits: Company points at billing, and core and hr call plan-limit checks. Should the limit check be a platform port?
3. Which area do Role Assignments (ADR-015) belong to: platform, core or pm?
4. Should SmsBatch and SmsMessage refer to a Building opaquely, or may platform read core?
5. Should `User.utilityCompany` and `utilityCompanyIds` move to the utility side?
6. Should journal-line dimensions such as `JournalLine.supplierId` be opaque, like `sourceId`?
7. Books code reads module Source Documents in 107 places. Is read-only reconciliation acceptable, or must it be inverted?
8. Should the mirror snapshot also cover platform models (Company has 72 mirrors, User 29) and books models?
9. Should an id-named `@db.ObjectId` field with no declared relation count as a stored link? It is enforced as one today.
10. Do reports and dashboards need a convention that allows cross-area reads? Is leaving routes unchecked right?
11. Should stale allowlist and snapshot entries fail the build, as they do now, or only warn?

---

# Revision 2: the ADR-041 rules (round 2 Q9 (a)–(l))

**Date:** 2026-11-06 · **Commit:** `dfd3459` on `spike/architecture-test` (on `ddfbd54`), pushed and not merged. Authored by abdimalik.
**Result:** the architecture tests go from 26 to **55**. The full suite is **61 files and 739 tests**, all passing; `tsc --noEmit` is clean.

## What changed

- **Areas.** `assoc` and `sales` now exist, empty, and are mapped from `src/areas/assoc/**` and `src/areas/sales/**`.
- **The rules table** (`areas.ts`) changed in exactly two ways:
  - the Modules (pm, assoc, sales) and utility and shop gain `stock` and `hr` (rule d);
  - the new areas get their rules (rule c).
- **A rule-invariant test** fails the build if the table is ever loosened beyond the ADRs. It covers:
  - platform reading anything;
  - core reading beyond platform;
  - books reading a Module or a Shared Capability;
  - billing reading beyond platform;
  - Module ↔ Module;
  - stock or hr reading a Module, utility, shop, each other or billing;
  - anything reading billing;
  - Module ↔ utility or shop, and utility ↔ shop.

  Seven loosening edits are tested, and each one fails.
- **Reserved placements (a, b).** `RoleAssignment`, `Entitlement` and `EntitlementChange` → platform. A reserved model registered elsewhere fails the build, even before the model exists. So does one present in the schema but unregistered.
- **The opaque-reference list (e, g).** It is new and holds one entry, `JournalLine.supplierId`. It fails on any of these:
  - a missing field, or an empty rationale;
  - a listed field that gains a relation;
  - an entry that isn't needed.
- **The mirror snapshot (i)** now covers platform and books: 28 → 152 entries (core 28, platform 103, books 21). The file was renamed `mirror-snapshot.json`.
- **Every remaining allowlist entry carries a `basis`**: the rule letter or ADR, and the step that removes it, or "no step scheduled". A test fails if any entry lacks one.

## The allowlist diff: nothing was weakened

| | Before | After |
|---|---|---|
| Schema allowlist | 26 | **19** |
| Code allowlist | 226 | **207** |
| Mirror snapshot | 28 | 152 (only (i) coverage was added) |
| Opaque list | — | 1 |

**26 entries were removed, and every removal is explained by a rule:**
- **(d), 6 schema:** `Expense.supplier`, `UtilityCompany.supplier`, `BulkUtilityBill.supplier`, `SaleProduct.baseUnit`, `SaleProduct.buyingUnit`, `SaleProductStockReceipt.stockBatchId`.
- **(d), 19 code:** pm, utility and shop reaching stock services and models.
- **(g), 1 schema:** `JournalLine.supplierId` moved to the opaque list.

**No allowlist entry was added.** The stale-entry rule (l) means an entry can only disappear once the rules table permits its crossing. I read the rules table myself, and it changed only as (c) and (d) require.

## Failure modes re-proved by the orchestrator

I used fresh edits, different from the agent's. Each was reverted with `git checkout`, and the clean tree gave 55/55 again.

| Edit | Result |
|---|---|
| `InventoryItem.probeTenant → Tenant` (stock → pm, a direction still denied after (d)) | ✖ `New cross-area stored link: InventoryItem.probeTenant -> Tenant (stock -> pm) at schema.prisma:2708. stock may not read pm` |
| Mirror `User.probeLeases → Lease` (platform, newly covered by (i)) | ✖ `Platform model gained a mirror list not in the snapshot: User.probeLeases -> Lease. ADR-020, ADR-041(i)…` |
| Mirror `Unit.probeSaleProducts → SaleProduct` (core) | ✖ `Core model gained a mirror list not in the snapshot: Unit.probeSaleProducts -> SaleProduct. ADR-020…` |
| `import "@/services/financial/charges"` added to `services/stock/stock.service.ts` | ✖ `New cross-area code dependency: src/services/stock/stock.service.ts:1 (stock) imports src/services/financial/charges.ts (pm). stock may not read pm.` |

The agent's own proofs used `Ownership.probeLease → Lease` (core → pm) and the mirror `Facility.probeExpenses → Expense`, with the same outcome.

## (h): books reaching into module documents, counted exactly

- **107 allowlist entries.**
  - By target area: pm 59, stock 23, utility 10, shop 9, hr 6.
  - By kind: 85 model accesses, 22 imports.
- **143 call sites in 17 files.** That is 111 model reads, **10 model writes** and 22 imports. The schema side adds 3 more entries: `WaafiPayTransaction` → Invoice, Tenant and FinancialPayment.
- **The 10 writes break (h)'s "read-only" premise.** I verified them by reading the code:
  - `ExpenseCategory` create and update: `accounting.service.ts:302, 307, 347`; `books.service.ts:255, 286`.
  - `PayrollLine` marked paid: `event-postings.service.ts:193`.
  - `SalaryAdvance` repaid or cancelled: `event-postings.service.ts:247, 333`.
  - `FinancialPayment` voided or refunded: `rent-postings.service.ts:309, 362`.

  These 5 entries are tagged "not covered by ADR-041(h)". **They need a decision** (round 3, R3-1).
- **Estimate: 8 to 12 engineer-days plus review.** It is in `docs/plans/PHASE-2-prerequisites.md`, P2-1.

## (k): unchecked surfaces, listed exactly

Of 460 production files, 314 are checked and **146 are not**.
- **80 composition roots:** `src/routes/**` (79) and `src/index.ts`.
- **66 unmapped files:**
  - `services/report/**`: 27
  - admin controllers (automation, branch, dashboard, reports): 7
  - utils: 7
  - `src/prisma`: 5
  - `services/jobs/**`: 4
  - validation: 8
  - global controllers: 3
  - types: 3
  - `services/ai`: 2
- **Exports.** 8 files produce Excel, CSV or PDF files. Three are unmapped (`utils/pdfGenerator.ts`, `AdminCommunicationReportController.ts`, `global/reports/ReportsController.ts`).

The task is `docs/plans/PHASE-1-tasks.md`, P1-T1.

## Known limits, read restrictively

- **`JournalLine.ownerId` is a User id**, and its name resolves to no model, so it is unchecked rather than "typed" as (g) intends. It is enforceable only after a relation or a rename to `ownerUserId` (round 3, R3-2).
- **Mirror *use* in code is still checked only in core files.** Extending the check to platform and books code would have needed new allowlist entries, which the non-weakening rule forbids, and name matching on Company's 72 mirrors would raise many false alarms. So (i) covers the schema only. This goes into P1-T1.
- **Directions still denied, because nothing decides them:** Module ↔ utility/shop, utility ↔ shop, stock ↔ hr, billing → core/books, and anything → billing.
- **`Company.currentPlan` and `currentMembership`** (platform → billing) are tagged (b), but no Phase 0 step removes them (round 3, R3-3).
- **A reservation never goes stale.** Moving a reserved placement later means editing the reservation list too.
