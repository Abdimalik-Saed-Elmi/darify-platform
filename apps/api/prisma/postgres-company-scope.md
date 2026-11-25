# The Company scope column, model by model

**GENERATED** by `scripts/schema-translate/gen_scope_doc.py` in the sukaan-docs repository
from `schema.postgres.prisma`. Do not edit by hand: ADR-054 requires the scope guard's
model list to be *derived* from the schema, so that no hand-written list has to agree with
it. This file is that derivation, written out for a person to read.

**Ref:** sukaan-api origin/phase-0/boundaries 324c21cc (== darify-platform main b77c40f8, apps/api).

Every scoped table carries the scope under one name, `company_id`. The guard ADR-054
specifies is then one rule over one column.

| class | models |
|---|---|
| the scope root itself (`Company`) | 1 |
| scoped, column already present | 126 |
| scoped, renamed from `parentCompanyId` | 3 |
| scoped, column added beside a parent link | 8 |
| scoped, the scope IS the primary key | 1 |
| join tables (ADR-055 / ticket 18) | 3 |
| genuinely global, exempt | 7 |
| **unclassified (must be zero)** | **0** |
| | **149** |

## Renamed from `parentCompanyId` (3)

The scope was present under another name, so a guard keyed on the literal `companyId`
waved these through. The Prisma field is now `companyId` and the column is `company_id`.

- `UtilityBill`
- `UtilityCompany`
- `UtilityCustomer`

## Column added beside a parent link (8)

These reached the scope only through a parent, and `where: { salaryStructureId }` tells a
`$extends` hook nothing about a company. Each now carries `company_id` with a real foreign
key to `company(id)`, and a **composite foreign key** against its parent's `(id,
company_id)` pair -- in `migrations-postgres/0002_raw_ddl_prisma_cannot_express.sql`,
because Prisma cannot state it -- so the two cannot disagree. Not application code.

- `LeaseTenant` — parent `Lease` via `leaseId`
- `PayrollLine` — parent `Payroll` via `payrollId`
- `SalaryStructureAllowance` — parent `SalaryStructure` via `salaryStructureId`
- `SalaryStructureDeduction` — parent `SalaryStructure` via `salaryStructureId`
- `UtilityCompanyIntegrationSettings` — parent `UtilityCompany` via `utilityCompanyId`
- `UtilityCompanyPdfSettings` — parent `UtilityCompany` via `utilityCompanyId`
- `UtilityCompanySmsSettings` — parent `UtilityCompany` via `utilityCompanyId`
- `UtilityCompanyWhatsAppSettings` — parent `UtilityCompany` via `utilityCompanyId`

## The scope is the primary key (1)

Ticket 19 asked for a verdict on `BooksRepostGuard`. **Scoped.** Its own documentation is
the reason: *"One document per Company, its `_id` the Company's id"*. `id` keeps its name
and meaning so no call site changes; `company_id` restates it under the one name so the
guard's model list stays derivable from the schema, and a CHECK in the raw DDL refuses a
row where the two disagree.

`UnitLettingGuard` is the same shape keyed on a Unit rather than a Company, and it already
carried `companyId`, so it needed nothing.

## Genuinely global, exempt (7)

ADR-054: *"The seven globals go on an exempt list, in a file a person can read, each with
a written reason."* This is that list.

- **`PlatformEmailTemplate`** — Platform-owned e-mail bodies, one set for the whole installation; a Company never owns one.
- **`PlatformIntegrationSettings`** — The platform's own outbound credentials. One row for the installation.
- **`PromoCode`** — A code the platform issues. Its optional restriction to particular Companies is the promo_code_company join table (ADR-055), not a scope column.
- **`SubscriptionFeatureDefinition`** — The catalogue of feature keys the product sells. Same for every Company.
- **`SubscriptionPlan`** — The plans on sale. A Company's choice of plan is CompanyMembership, which is scoped.
- **`SubscriptionPlanFeature`** — A plan's feature values. Belongs to the plan, not to a Company.
- **`SubscriptionPlanVersion`** — A dated version of a plan's prices. Belongs to the plan, not to a Company.

## Join tables (3)

Each row is a link between two rows that are themselves scoped (or, for
`promo_code_company`, between a global PromoCode and a Company). `promo_code_company`
carries `company_id` because that is what the link IS; the other two are scoped through
both ends.

- `PromoCodeCompany`
- `UserUtilityCompany`
- `UtilityCompanyBuilding`

## Scoped with the column already present (126)

Listed for completeness, so that the sum of the classes is the model count and a reader
can check the arithmetic.

`Account`, `AccountTransaction`, `Address`, `AlarmSeen`, `Allowance`, `AssocBudget`, `AssocBudgetCancellation`, `AssocBudgetMonth`, `AssocBuildingAttachment`, `AssocCommitteeMember`, `AssocLevyExclusion`, `AssocReconciliation`, `AssocReconciliationResolution`, `AssocSharedPart`, `AssocUnit`, `Association`, `AuditLog`, `BankDeposit`, `BooksSettings`, `Building`, `BulkUtilityBill`, `BulkUtilityBillPayment`, `CompanyMembership`, `CompanyOverride`, `CompanyPdfSettings`, `CompanySettings`, `CompanySmsSettings`, `CompanyWaafiPaySettings`, `CompanyWhatsAppSettings`, `Deal`, `DealDocument`, `DealEvent`, `Deduction`, `Designation`, `Document`, `DocumentNumberCounter`, `DoubleSaleHold`, `EmailTemplate`, `Employee`, `Entitlement`, `EntitlementChange`, `Expense`, `ExpenseCategory`, `Facility`, `FinancialPayment`, `InventoryCategory`, `InventoryItem`, `InventoryStockReceipt`, `InventoryUsage`, `Invoice`, `InvoiceReminder`, `JournalEntry`, `JournalLine`, `Lease`, `LedgerAccount`, `Levy`, `LevyAllocation`, `LevyPayment`, `LevyReopening`, `LevyRun`, `Listing`, `MaintenanceRequest`, `ManagementMandate`, `Notification`, `NotificationDelivery`, `OutboundMessage`, `OwnerInvoice`, `OwnerInvoiceLine`, `OwnerInvoicePayment`, `OwnerLedgerTransaction`, `Ownership`, `ParticipationQuota`, `PaymentMethod`, `Payroll`, `Payslip`, `Person`, `PlatformPayment`, `PlatformWaafiPayTransaction`, `PmBuildingAttachment`, `PmBuildingOwner`, `PosSale`, `PosSaleCounter`, `PosSaleLineItem`, `PosTenantPayment`, `PostingFailure`, `PromoCodeUsage`, `Property`, `RentSchedule`, `RentalProfile`, `RentalUnit`, `Reservation`, `ReservationEvent`, `ReservationLink`, `SalaryAdvance`, `SalaryStructure`, `SaleProduct`, `SaleProductCategory`, `SaleProductStockReceipt`, `SalesBuildingAttachment`, `SalesInventoryItem`, `ScheduledDemoMessage`, `SmsBatch`, `SmsMessage`, `StaffAssignment`, `StockAdjustment`, `StockBatch`, `StockBatchDraw`, `Supplier`, `SupplierBill`, `SupplierPayment`, `Tenant`, `TitleChain`, `TitleEvidence`, `TitleLink`, `Unit`, `UnitEvent`, `UnitFeeSettings`, `UnitLettingGuard`, `UnitOfMeasure`, `UnitType`, `User`, `UserInvitation`, `UserModuleAccess`, `UtilityCharge`, `WaafiPayTransaction`, `WaafiPayWebhookEvent`
