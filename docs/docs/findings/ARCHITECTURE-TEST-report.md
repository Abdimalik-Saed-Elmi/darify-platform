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
