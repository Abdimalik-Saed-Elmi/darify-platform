# Un-record: the survey the list was built from

The evidence behind `UN-RECORD-the-list.md`, kept whole so every line of that list can be checked
rather than believed. Read-only survey of `C:\dev\sukaan-wt15-int` on 15 November 2026: every
POST/PUT/PATCH under `src/routes/**`, every DELETE route, every `isDeleted` field, every reversal,
every required reason, with file and line for each claim.

---

# Un-record survey — API worktree `C:\dev\sukaan-wt\b15-int`

Read-only. Nothing was changed. Every claim below cites `file:line` in that worktree unless marked otherwise.

**Scope note on the plan document.** `docs/plans/PATH-TO-COMPLETE.md` is **not found** in the b15-int worktree — there is no `docs/` directory there at all (checked `find . -name "PATH-TO-COMPLETE*"` and `ls docs`). It exists in the main checkout at `C:\dev\sukaan property\docs\plans\PATH-TO-COMPLETE.md`; the Phase 2 "un-record" section is lines 46–69 there, and the four rules quoted in the brief are lines 55–64. I read it from the main checkout and surveyed only the b15-int worktree.

**Route surface surveyed.** 218 POST/PUT/PATCH registrations and 20 `router.delete` registrations under `src/routes/**`, plus the DELETEs registered on named routers (`financialRoutes`, `ExpenseRoute`, `PosRoute`, `InventoryRoute`, `ProductRoute`, `hrmRoutes`). Mounts: `src/index.ts:269-276` (`/api/v1/{auth,settings,global,admin,manager,tenant,property-owner,utility}`); admin sub-mounts `src/routes/admin/index.ts:104-222`.

---

## PART 1 — What a person can create through the HTTP API

All paths below are under `/api/v1/admin` unless stated. "Plain-English name" is the non-programmer label.

### Core property records
| Prisma model | Route | Controller fn | Plain English |
|---|---|---|---|
| `Building` | `POST /buildings` `src/routes/admin/building/Building.Routes.ts:49` | `createBuilding` | a building |
| `Unit` | `POST /buildings/:buildingId/units` `Building.Routes.ts:97`; bulk `:96` | `createUnit` / `createUnitsBulk` | a unit / flat |
| `UnitType` | `POST /unit-types` `src/routes/admin/unit-type/UnitTypeCompany.Routes.ts:15`; bulk `:14` | `createCompanyUnitType` | a unit type |
| `Facility` | `POST /facilities` `src/routes/admin/facility/FacilityCompany.Routes.ts:15`; bulk `:14` | `createCompanyFacility` | a facility (pool, lift) |
| `MaintenanceRequest` | `POST /maintenance-requests` `src/routes/admin/maintenance/MaintenanceCompany.Routes.ts:14`; also `POST /buildings/:buildingId/maintenance-requests` `Building.Routes.ts:109` | `createCompanyMaintenanceRequest` / `createMaintenanceRequest` | a repair request |
| `Document` | `POST /buildings/upload/:buildingId/image` `Building.Routes.ts:59`; `.../gallery` `:65`; unit equivalents `src/routes/admin/unit/UnitCompany.Routes.ts:17,23`; `POST /tenants/:tenantId/documents` `src/routes/admin/tenant/TenantDocuments.Routes.ts:12`; `POST /leases/:leaseId/documents` `src/routes/admin/lease/LeaseDocuments.Routes.ts:12`; company logo `src/routes/admin/setting/company-profile.Routes.ts:17`; `POST /sales/deals/:dealId/documents` `src/routes/admin/sales/Deal.Routes.ts:34`; `POST /sales/title/chains/:chainId/evidence` `src/routes/admin/sales/Title.Routes.ts:32` | `uploadBuildingImage`/`uploadBuildingGallery` (`src/controller/admin/building/BuildingController.ts:1231,1332`), `uploadTenantDocument` (`src/controller/admin/tenant/TenantDocumentController.ts:132`), `uploadLeaseDocument` (`src/controller/admin/lease/LeaseDocumentController.ts:118`), unit (`src/controller/admin/unit/UnitCompanyController.ts:503,605`) | **a photograph / a scanned paper** |
| `Person` | `POST /persons` `src/routes/admin/person/Person.Routes.ts:14` | `recordPersonHandler` → `createPerson` `src/areas/core/person.service.ts:71` | **a person** |
| `UnitEvent` | no POST route. Written only as a side effect of other writes: `src/areas/core/unit-history.service.ts:117,242,304,372,487` | `recordSourceStates`, `recordUnitRoleCorrection` | **a unit history entry** |
| `Ownership` | `POST /units/:unitId/ownerships` `src/routes/admin/unit/OwnershipUnderUnit.Routes.ts:10`; bulk `POST /owners/:ownerId/ownerships/bulk` `src/routes/admin/owner/Owner.Routes.ts:31` | `createOwnershipForUnit` / `bulkAssignUnitsToOwner` | who owns a unit |
| `ManagementMandate` + `UnitFeeSettings` | `PUT /units/:unitId/assignment` `src/routes/admin/owner/UnitOwnerExtras.Routes.ts:13`; `PUT /units/:unitId/fee-settings` `:17` | `upsertUnitAssignment` / `upsertUnitFeeSettings` (`src/areas/pm/mandate/unit-fee-settings.service.ts:98-102`) | the management agreement / its fees |
| `PmBuildingAttachment` | `POST /pm/buildings/:buildingId/attachment` `src/routes/admin/building/PmBuildingAttachment.Routes.ts:13` | `attachPmBuildingHandler` | a building put into Property Management |

### People and logins
| `User` (role PROPERTY_OWNER) | `POST /owners` `Owner.Routes.ts:24` | `createOwner` | an owner |
| `User` (staff) | `POST /users` `src/routes/admin/user/CompanyUsers.Routes.ts:16`; branch `src/routes/admin/branch/BranchUsers.Routes.ts:24`; utility `src/routes/admin/utility/UtilityCompany.Routes.ts:27` | `createCompanyUser` | a staff login |
| `Tenant` | `POST /tenants` `src/routes/admin/tenant/Tenant.Routes.ts:15`; bulk import `:16` | `createTenant` / `importTenantsBulk` | a tenant |
| `Employee` | `POST /hrm/staff` `src/routes/admin/hrm/Hrm.Routes.ts:93` | `createEmployee` | a staff member (payroll) |

### Tenancy
| `Lease` | `POST /units/:unitId/leases` `src/routes/admin/lease/LeaseUnderUnit.Routes.ts:10` | `createLeaseForUnit` | a tenancy agreement |
| `LeaseTenant` | `POST /leases/:leaseId/lease-tenants` `src/routes/admin/lease/LeaseTenant.Routes.ts:12` | `addLeaseTenant` | a named occupant on a lease |
| `RentSchedule` | `POST /leases/:leaseId/schedules` `src/routes/admin/rent/RentSchedule.Routes.ts:14`; regenerate `:12` | `createScheduleForLease` | a rent period |
| `Reservation` | `POST /units/:unitId/reservations` `src/routes/admin/lease/ReservationUnderUnit.Routes.ts:8` | `createPmReservationForUnit` | a unit held for a prospective tenant |

### Money (tenant side)
| `Account` | `POST /financial/accounts` `src/routes/admin/financial/Financial.Routes.ts:86`; opening balance `:89` | `createAccount` | a cash or bank account |
| `PaymentMethod` | `POST /financial/payment-methods` `Financial.Routes.ts:94` | `createPaymentMethod` | a way of paying |
| `Invoice` | `POST /financial/invoices` `Financial.Routes.ts:104`; bulk `:101`; auto `:102` | `createInvoice` | a rent bill |
| `FinancialPayment` | `POST /financial/payments` `Financial.Routes.ts:131`; bulk `:130`; tenant portal `POST /api/v1/tenant/invoices/:invoiceId/pay-waafi` `src/routes/tenant/TenantPortal.Routes.ts:42` | `createPayment` | **a rent payment** |
| `UtilityCharge` | `POST /financial/utility-charges` `Financial.Routes.ts:155`; bulk `:153` | `createUtilityCharge` | a meter reading / service bill |
| `BankDeposit` | `POST /financial/bank-deposits` `Financial.Routes.ts:187` | `createBankDeposit` | a transfer between accounts |
| `Expense` + `ExpenseCategory` | `POST /expenses` `src/routes/admin/expense/Expense.Routes.ts:29`; categories `:21` | `createExpense` | a bill the company paid |

### Money (owner side)
| `OwnerLedgerTransaction` (`OWNER_TOP_UP`) | `POST /owners/:ownerId/top-up` `Owner.Routes.ts:29` (legacy `/deposit` `:33`) | `recordOwnerTopUp` `src/controller/admin/owner/OwnerFinanceController.ts:314` | **money an owner put in** |
| `OwnerLedgerTransaction` (`OWNER_PAYOUT`) | `POST /owners/:ownerId/payout` `Owner.Routes.ts:30` (legacy `/withdraw` `:34`) | `recordOwnerPayout` `OwnerFinanceController.ts:389` | **money paid out to an owner** |
| `OwnerInvoice` | `POST /financial/owner-invoices` `Financial.Routes.ts:164`; generate `:162` | `createOwnerInvoiceHandler` | a bill to an owner |
| `OwnerInvoicePayment` | `POST /financial/owner-invoices/:id/payments` `Financial.Routes.ts:167` | `recordOwnerInvoicePaymentHandler` | an owner's payment of that bill |

### Suppliers, utilities, stock, shop
| `Supplier` | `POST /suppliers` `src/routes/admin/supplier/Supplier.Routes.ts:15` | `createSupplier` | a supplier |
| `SupplierBill` | `POST /supplier-accounts/:supplierId/bills` `src/routes/admin/supplier/SupplierAccount.Routes.ts:23` | `postSupplierBill` | a supplier's bill |
| `SupplierPayment` | `POST /supplier-accounts/bills/:billId/payments` `SupplierAccount.Routes.ts:19`; payout `:24` | `postSupplierPayment` | a payment to a supplier |
| `BulkUtilityBill` | `POST /bulk-utility-bills` `src/routes/admin/utility/BulkUtilityBill.Routes.ts:17` | `createBill` | a bulk water/power bill |
| `BulkUtilityBillPayment` | `POST /bulk-utility-bills/:billId/payments` `BulkUtilityBill.Routes.ts:20` | `payBill` | its payment |
| `UtilityCompany` / `UtilityCustomer` / `UtilityBill` | `POST /utility-companies` `src/routes/admin/utility/UtilityCompany.Routes.ts:21`; `POST /api/v1/utility/bills` `src/routes/utility/index.ts:69`, bulk `:68`, customers `:61` | `createUtilityCompany`, `createUtilityBill` | a utility provider / its customer / its bill |
| `InventoryCategory` / `InventoryItem` | `POST /inventory/categories` `src/routes/admin/inventory/Inventory.Routes.ts:31`; items `:40` | `createInventoryCategory` / `createInventoryItem` | a supply |
| `StockBatch` | `POST /inventory/items/:itemId/stock-in` `Inventory.Routes.ts:51`; shop `src/routes/admin/pos/Product.Routes.ts:30` | `recordInventoryStockIn` | stock received |
| `InventoryUsage` | `POST /inventory/items/:itemId/usages` `Inventory.Routes.ts:43` | `recordInventoryUsage` (`src/services/stock/supply-usage.service.ts:224`) | a supply used |
| `StockAdjustment` | `POST /inventory/items/:itemId/adjustments` `Inventory.Routes.ts:45` | `recordInventoryAdjustment` (`src/services/stock/stock.service.ts:702`) | stock written off |
| `UnitOfMeasure` | `POST /units-of-measure` `src/routes/admin/inventory/UnitsOfMeasure.Routes.ts:17` | `createUnitOfMeasure` | a unit of measure |
| `SaleProductCategory` / `SaleProduct` | `POST /pos/products/categories` `Product.Routes.ts:24`; products `:29` | `createSaleProduct` | a shop product |
| `PosSale` (+ `PosSaleLineItem`) | `POST /pos/sales` `src/routes/admin/pos/Pos.Routes.ts:24` | `createPosSale` | a shop sale |
| `PosTenantPayment` | `POST /pos/ledger/:tenantId/payments` `Pos.Routes.ts:31` | `recordPosTenantPayment` (`src/services/shop/shop-account.service.ts:185`) | a tenant's payment of a shop account |

### HRM
| `Designation` / `Allowance` / `Deduction` / `SalaryStructure` | `POST /hrm/designations|allowances|deductions|salary-structures` `Hrm.Routes.ts:65,72,79,86` | respective `create*` | a job title / an allowance / a deduction / a salary structure |
| `SalaryAdvance` | `POST /hrm/advances` `Hrm.Routes.ts:100` | `createAdvance` | a salary advance |
| `Payroll` / `PayrollLine` / `Payslip` | `POST /hrm/payrolls` `Hrm.Routes.ts:106`; process `:110`; pay `:111` | `createPayroll`, `bulkProcessPayrollLines` (payslips at `src/controller/admin/hrm/PayrollController.ts:414,699`) | a payroll run / one person's pay line / **a payslip** |

### Books
| `LedgerAccount` | `POST /accounting/ledger-accounts` `src/routes/admin/accounting/Accounting.Routes.ts:51` | `postLedgerAccount` | a ledger account |
| `JournalEntry` (manual) | `POST /accounting/manual-journals` `Accounting.Routes.ts:57` | `postManualJournal` | a hand-written book entry |

### Sales module
| `Listing` | `POST /sales/listings` `src/routes/admin/sales/Sales.Routes.ts:36` | `salesController.create` | a unit put up for sale |
| `SalesInventoryItem` | `POST /sales/units/:unitId/inventory-item` `Sales.Routes.ts:24` | `salesController.attachInventory` | a unit entered into sales |
| `Deal` (+ `DealEvent`) | `POST /sales/deals` `Deal.Routes.ts:24` | `createSalesOffer` | an offer on a unit |
| `DealDocument` | `POST /sales/deals/:dealId/documents` `Deal.Routes.ts:34` | `attachSalesDealPaper` | a deal paper |
| `TitleChain` | `POST /sales/title/units/:unitId/chain` `Title.Routes.ts:29`; building-wide `Sales.Routes.ts:32` | `createChainForUnit` | a chain of title |
| `TitleLink` | `POST /sales/title/chains/:chainId/links` `Title.Routes.ts:31` | `addLink` | one owner in the chain |
| `TitleEvidence` | `POST /sales/title/chains/:chainId/evidence` `Title.Routes.ts:32` | `addEvidence` | a piece of title evidence |
| `DoubleSaleHold` | `POST /sales/title/deals/:dealId/double-sale` `Title.Routes.ts:35` | `checkDoubleSale` | a hold on a possible double sale |

### Association module
| `Association` | `POST /associations` `src/routes/admin/association/Association.Routes.ts:27` | `createAssociationHandler` | an owners' association |
| `AssocBuildingAttachment` / `AssocSharedPart` / `AssocCommitteeMember` / `AssocUnit` | `POST /associations/buildings/:buildingId/attachment` `:30`, `/shared-parts` `:32`, `/committee` `:33`, `/membership` `:38` | `attachBuildingHandler` etc. | a building in an association / shared parts / a committee member |
| `AssocBudget` (+ `AssocBudgetMonth`) | `POST /assoc/associations/:associationId/budgets` `src/routes/admin/assoc/Levy.Routes.ts:23` | `postBudget` | an association budget |
| `LevyRun` + `Levy` | `POST /assoc/associations/:associationId/levy-runs` `Levy.Routes.ts:26` | `postLevyRun` (`src/areas/assoc/levy-run.service.ts:500`) | a levy run / **one unit's levy** |
| `AssocLevyExclusion` | `POST /assoc/associations/:associationId/levy-exclusions` `Levy.Routes.ts:29` | `postLevyExclusion` | a unit excluded from a levy |
| `LevyPayment` (+ `LevyAllocation`) | `POST /associations/:associationId/levy-payments` `src/routes/admin/assoc/LevyPayment.Routes.ts:19` | `createLevyPayment` | a levy payment |
| `AssocReconciliation` (+ `…Resolution`) | `POST /associations/:associationId/reconciliations` `src/routes/admin/association/AssociationStatement.Routes.ts:21` | `runAssociationReconciliation` | a three-way reconciliation |

### Messaging and settings (created, never a money record)
| `OutboundMessage` | `POST /messages` `src/routes/admin/message/OutboundMessage.Routes.ts:11` | `sendOutboundMessageHandler` | a message sent to someone |
| `SmsBatch` + `SmsMessage` | `POST /sms/bulk` `src/routes/admin/sms/SmsAdmin.Routes.ts:12` | `postSmsBulk` | a bulk SMS send |
| `EmailTemplate` | `POST /settings/email-templates` `src/routes/admin/setting/email-templates.Routes.ts:17` | `createTemplate` | an email template |
| `UserModuleAccess` | `PUT /module-access/users/:userId/:capability` `src/routes/admin/module-access/ModuleAccess.Routes.ts:13` | `putUserModuleAccess` | which modules a user may use |

### Platform-staff only (`/api/v1/global`) — listed for completeness
`SubscriptionPlan` (`src/routes/global/plansRoutes.ts:18`), `SubscriptionFeatureDefinition` (`:20`), `PromoCode` (`src/routes/global/promoCodesRoutes.ts:14`), `PlatformPayment` (`src/routes/global/billingRoutes.ts:23,24`), `CompanyMembership` (`:20,21`), `Entitlement` + `EntitlementChange` (`src/routes/global/entitlementRoutes.ts:11`), `PlatformEmailTemplate` (`src/routes/global/email-templates.Routes.ts:19`), `Company` (`src/controller/global/company/CompanyController.ts:251`).

**Excluded as internal/derived, not created by a person:** `JournalEntry`/`JournalLine` (automatic), `AccountTransaction`, `StockBatchDraw`, `AuditLog`, `Notification`/`NotificationDelivery`, `InvoiceReminder`, `PostingFailure`, `BooksRepostGuard`, `AlarmSeen`, `DocumentNumberCounter`, `PosSaleCounter`, `UnitLettingGuard`, `WaafiPayTransaction`/`WaafiPayWebhookEvent`, `Property`/`Address`/`RentalProfile`/`RentalUnit` (backfilled), `ParticipationQuota`, `LevyReopening`, `ReservationEvent`, `DealEvent`, all `*Settings` models.

---

## PART 2 — What exists today for removing or correcting each one

### 2a. The reversal pattern in the books (the shape the owner says to follow)

`reverseJournalEntry` `src/services/books/books.service.ts:651-665`; by id `:668-675`; `syncJournalEntry` (reverse + re-post on edit) `:682`. The contract is stated at `books.service.ts:48-50`: *"Entries are never deleted: `reverseJournalEntry` writes the opposite entry … `syncJournalEntry` does reverse + re-post only when the lines changed."* The schema carries it: `JournalEntry.reversalOfId` `prisma/schema.prisma:3788`, `reversedById` `:3790`, `reversedAt` `:3791`, `reason` `:3792`, `createdById` `:3793`.

**Who follows it (callers of `reverseJournalEntry` / `syncJournalEntry`):** expenses `src/services/financial/expense-money.service.ts:115,124`; invoices and payments `src/services/financial/rent-postings.service.ts:175,188,474,519`; owner top-up/payout `src/services/books/owner-postings.service.ts:44,90`; supplier bills and payments `src/services/supplier/supplier-bill.service.ts:362,395`; bulk utility bills `src/services/utility/bulk-utility-bill.service.ts:281,316`; shop sales `src/services/shop/shop-postings.service.ts:52`; stock `src/services/stock/stock-postings.service.ts:131`; levy payments `src/areas/assoc/levy-payments.service.ts:368`; manual journals `src/services/books/accounting.service.ts:834`; opening balances `src/services/books/opening-balances.service.ts:631,644`; account opening `src/services/books/account-opening.service.ts:113,140`; books-start change `src/services/books/books-start-change.service.ts:135`; supplier/utility re-post `src/services/financial/supplier-utility-repost.service.ts:132,236`; event postings `src/services/books/event-postings.service.ts:128`.

### 2b. Required free-text reason — the complete list

These are **every** place in the worktree that refuses a removal/correction without a typed sentence:

- Payment cancel: `src/services/financial/payment-delete.service.ts:68` `"Give a reason for cancelling this payment"` (code `REASON_REQUIRED`); route-level duplicate `src/controller/admin/financial/PaymentController.ts:1003-1005`; books-level `src/services/financial/rent-postings.service.ts:448` `"A reason is required to cancel a Payment"`.
- Expense cancel: `src/controller/admin/expense/ExpenseController.ts:1029-1030`.
- Levy payment cancel/correct: `src/areas/assoc/levy-payments.service.ts:320`; zod `src/areas/assoc/levy-payment.controller.ts:38` `z.string().trim().min(1, …)`.
- Manual journal reversal: `src/services/books/accounting.service.ts:831` `"Give a reason for the Reversal"`.
- Books-start change: `src/services/books/books-start-change.service.ts:98`.
- Re-open opening balances: `src/services/books/opening-balances.service.ts:628`.
- Owner invoice cancel / owner-invoice-payment cancel: `src/services/owner-invoice/owner-invoice.service.ts:847,1095` `"A reason is required to cancel"`; zod `src/validation/admin/financial/OwnerInvoiceValidation.ts:63` `min(3)`.
- Supplier bill / supplier payment cancel: `src/services/supplier/supplier-bill.service.ts:345,378`.
- Bulk utility bill / its payment cancel: `src/services/utility/bulk-utility-bill.service.ts:254,297`.
- Shop sale void: `src/services/shop/shop-account-rules.ts:184` `"A reason is required to void a sale"`.
- Stock adjustment: `src/services/stock/stock-adjustment-rules.ts:82` (note: this is a dropdown-plus-text — `enum StockAdjustmentReason` `prisma/schema.prisma:3414`).
- Lease termination: `src/services/lease.service.ts:657`; `src/controller/admin/lease/LeaseController.ts:490`; zod `src/validation/admin/lease/LeaseValidation.ts:183`.
- PM building-period start correction: `src/areas/pm/building-attachment.service.ts:421-423`.
- Levy exclusion: `src/areas/assoc/levy-run.service.ts:344` (minimum length).
- Entitlement change (platform staff): `src/areas/platform/entitlements/entitlement.service.ts:111` `"A reason is required for every Entitlement change (ADR-043)."`

**Reason is accepted but optional (silently defaulted):**
- Invoice cancel `src/controller/admin/financial/InvoiceController.ts:1013` — `reason: … req.body.reason.trim() : "Invoice cancelled"`. A cancelled invoice can have no stated reason.
- POS sale void/remove `src/controller/admin/pos/PosController.ts:678,724` pass `req.body?.reason` straight through; `shop-account-rules.ts:184` does refuse an empty one on **void**, but `removePosSale` skips `voidShopSale` entirely when `saleTouchedNothing` (`PosController.ts:673`), so that path takes no reason.
- Reservation refund / forfeit `src/controller/admin/lease/ReservationController.ts:146,203` — no `reason` parameter at all.

### 2c. The removal audit trail

Two separate mechanisms, and neither is universal:

1. **`AuditLog`** (`prisma/schema.prisma:2882-2911`) — has `action`, `entityType`, `entityId`, `oldData`, `userId`/`userName`/`userEmail`/`userRole`, `ipAddress`, `timestamp`. It has **no `reason` field**; the only free text is `description`, which callers compose. It is written by `createAuditLog` `src/lib/audit-log-writer.ts:12`. Read at `GET /audit-logs` `src/routes/admin/index.ts:202`. It is itself soft-deletable (`AuditLog.isDeleted` `:2900`).
2. **Per-row cancellation columns** — `cancelledAt` / `cancelReason` / `cancelledById` on: `Expense` `:1844-1846`; `FinancialPayment` `:2153-2155`; `OwnerInvoice` `:2219-2221`; `OwnerInvoicePayment` `:2292-2294`; `SupplierBill` `:3319-3321`; `SupplierPayment` `:3357-3359`; `BulkUtilityBill` `:3964-3966`; `BulkUtilityBillPayment` `:4002-4004`; `LevyPayment` `:4432-4434`; `AssocBudgetCancellation` `:4851-4852`. `PosSale` uses `voidedAt`/`voidedById`/`voidedBy`/`voidReason` `:3609-3612`.

**The soft-delete deletes carry who+when (AuditLog) but no reason at all.** Example: `deleteBuilding` `src/controller/admin/building/BuildingController.ts:915-931` — audit log with `description: "Deleted building: …"`, no reason field anywhere. Same shape at `deleteUnit` `src/controller/admin/building/BuildingUnitController.ts:1055-1067`, `deleteTenant` `src/controller/admin/tenant/TenantController.ts:1065-1072`, `deleteOwner` `src/controller/admin/owner/OwnerController.ts:470-488`, `deleteOwnership` `src/controller/admin/unit/OwnershipController.ts:283-297`, `deleteLease` `src/controller/admin/lease/LeaseController.ts:944-951`, `deleteRentSchedule` `src/controller/admin/rent/RentScheduleController.ts:369-376`, `deleteLeaseTenant` `src/controller/admin/lease/LeaseTenantController.ts:320-327`, `deleteMaintenanceRequest` `src/controller/admin/building/BuildingMaintenanceController.ts:430-441`, `deleteCompanyFacility` `src/controller/admin/facility/FacilityCompanyController.ts:368-379`, `deleteCompanyUser` `src/controller/admin/user/CompanyUsers.Routes.ts`→`src/controller/admin/user/*:1046-1049`.

**No audit log at all** on: `deleteAccount` `src/controller/admin/financial/AccountController.ts:293-299`, `deletePaymentMethod` `src/controller/admin/financial/PaymentMethodController.ts:118-124`, `deleteEmployee` `src/controller/admin/hrm/EmployeeController.ts:530-536`, `deleteAdvance` `src/controller/admin/hrm/AdvanceController.ts:170-178`, `deleteUtilityBill` `src/controller/utility/UtilityBillController.ts:725-730`, `removePosSale` `src/controller/admin/pos/PosController.ts:672-683`.

### 2d. Soft-delete fields (`isDeleted`) in the schema

52 models carry it: `Company:27`, `UtilityCompany:145`, `UtilityCustomer:178`, `User:616`, `Property:685`, `Address:723`, `Building:762`, `StaffAssignment:797`, `UnitType:830`, `Unit:869`, `Ownership:919`, `UnitFeeSettings:975`, `ManagementMandate:1041`, `OwnerLedgerTransaction:1064`, `Facility:1091`, `MaintenanceRequest:1114`, `Notification:1151`, **`Document:1470`**, `Tenant:1526`, **`Person:1666`**, `Lease:1724`, `LeaseTenant:1754`, `RentSchedule:1778`, `ExpenseCategory:1799`, `Account:1926`, `PaymentMethod:1960`, `Invoice:2025`, `UtilityCharge:2070`, `FinancialPayment:2156`, `BankDeposit:2324`, `Designation:2406`, `Allowance:2427`, `Deduction:2449`, `Employee:2483`, `SalaryStructure:2519`, `SalaryAdvance:2570`, `Payroll:2595`, `SubscriptionPlan:2721`, `SubscriptionFeatureDefinition:2740`, `PromoCode:2827`, `AuditLog:2900`, `InventoryCategory:3047`, `InventoryItem:3067`, `SaleProductCategory:3468`, `SaleProduct:3490`, `PosSale:3575`, `PosTenantPayment:3690`, `Association:4131`.

**Models with `isDeleted` but no route that ever sets it true: `Document`, `Person`, `OwnerLedgerTransaction` (for top-up/payout), `PosTenantPayment`, `Association`, `Notification`, `StaffAssignment`.** (Grep for `isDeleted: true` on `document` in non-test `src` returns nothing.)

**Models with no `isDeleted` at all:** `UnitEvent`, `Payslip`, `PayrollLine`, `JournalEntry`/`JournalLine`, `TitleChain`/`TitleLink`/`TitleEvidence`, `DoubleSaleHold`, `Listing`, `Deal`/`DealEvent`/`DealDocument`, `Reservation`/`ReservationEvent`, `Levy`/`LevyRun`/`LevyAllocation`/`AssocBudget`, `SupplierBill`/`SupplierPayment`, `BulkUtilityBill`/`BulkUtilityBillPayment`, `LevyPayment`, `StockBatch`/`StockBatchDraw`/`StockAdjustment`/`InventoryUsage`/`InventoryStockReceipt`/`SaleProductStockReceipt`, `OwnerInvoice`/`OwnerInvoiceLine`/`OwnerInvoicePayment`, `Supplier`, `UnitOfMeasure`, `UnitLettingGuard` (explicitly, `:4965`: *"Never deleted and no isDeleted: a period ends by effectiveTo, and a new period is a new row."*), `AssocUnit`, all attachments.

### 2e. Hard deletes anywhere in application code

Complete list (`grep '\.\(delete\|deleteMany\)({' src/controller src/areas src/services`, tests excluded):

| Model | Site | Reachable by | Guard |
|---|---|---|---|
| `Expense` | `src/services/financial/expense-delete.service.ts:65` | `DELETE /expenses/:expenseId/permanent` `src/routes/admin/expense/Expense.Routes.ts:33` → `deleteExpensePermanentlyHandler` `src/controller/admin/expense/ExpenseController.ts:977` | admin only (`:982`); `expenseDeleteBlocker` `expense-delete.service.ts:23-34` refuses while in the books. No reason required. |
| `PayrollLine` | `src/controller/admin/hrm/PayrollController.ts:897` | `DELETE /hrm/payrolls/:payrollId/lines/:lineId` `Hrm.Routes.ts:129` | — |
| `SalaryStructureAllowance`/`Deduction` | `src/controller/admin/hrm/SalaryStructureController.ts:41,44` | replaced on structure update | child rows |
| `Company` | `src/controller/global/company/CompanyController.ts:588` | platform staff | refused while any `Building`/`UnitType`/`Unit`/`Ownership`/`Facility`/**`Document`** row exists `:575-587` |
| `User` | `src/controller/global/user/UserController.ts:337` | platform staff | **refused if the login ever uploaded a `Document`** `:328-335` |
| `EmailTemplate` | `src/services/integration/email-template.service.ts:531` | `DELETE /settings/email-templates/:id` | defaults refused `:522` |
| `PlatformEmailTemplate` | `src/services/integration/platform-email-template.service.ts:349` | platform staff | defaults refused `:340` |
| `SubscriptionPlanFeature` | `src/services/subscription-plan.service.ts:138` | platform staff | child rows |
| `AssocBudgetMonth` | `src/areas/assoc/levy-run.service.ts:231` | internal (budget release) | child rows |
| `UtilityCompany*Settings` | `src/services/utility/utility-integration-resolver.ts:90,98,106` | settings replacement | — |
| `Address` / `Property` / `RentalProfile` | `src/areas/core/address/address-backfill.ts:195`, `src/areas/core/property/property-backfill.ts:223`, `src/areas/pm/rental-profile/rental-profile-backfill.ts:177` | backfill down-scripts, not HTTP | — |

**Off-API total wipe:** `src/prisma/purge-company-data.ts` (`npm run db:purge`, `package.json:20`) deletes every collection including `Document` `:124`, `OwnerLedgerTransaction` `:120`, `PosTenantPayment` `:112`, `Payslip` `:49`. It is a shell script, not a route. `scripts/phase0-step7-unit-history-down.ts:64` raw-deletes `core_unit_events`, refusing unless `--include-live-events --confirm` `:50-56`.

### 2f. Edit routes and whether they refuse when money depends

| Model | Edit route | Refusal (quoted) |
|---|---|---|
| `Invoice` | `PUT /financial/invoices/:invoiceId` `Financial.Routes.ts:106` | `"Cancelled invoices cannot be edited"` `InvoiceController.ts:599`; `"Tenant, unit, and lease cannot be changed after payments are recorded"` `:634`; `` `Total cannot be less than amount already paid (${paidAmount})` `` `:779`; `"This invoice carries several rent periods (back rent); its rent and periods cannot be edited. Cancel it and generate it again."` `:807` |
| `Expense` | `PUT /expenses/:expenseId` `Expense.Routes.ts:31` | `"A cancelled expense cannot be changed"` `ExpenseController.ts:788`; otherwise edits re-post via `syncJournalEntry` `src/services/financial/expense-money.service.ts:124` |
| `Lease` | `PUT /leases/:leaseId` `Lease.Routes.ts:23`; unit change `:19` | `"Cannot change unit on a terminated, cancelled, or expired lease"` `src/services/lease.service.ts:936`; `"terminationReason is required when setting status to TERMINATED"` `LeaseController.ts:490` |
| `FinancialPayment` | **no edit route.** Only cancel. |
| `Building` / `Unit` / `Tenant` / `Owner` / `UnitType` / `Facility` / `MaintenanceRequest` / `User` / `Supplier` / `Employee` | `PUT`/`PATCH` exist (`Building.Routes.ts:76,99,111`; `Tenant.Routes.ts:19`; `Owner.Routes.ts:36`; `UnitTypeCompany.Routes.ts:17`; `FacilityCompany.Routes.ts:17`; `CompanyUsers.Routes.ts:18`; `Supplier.Routes.ts:16`; `Hrm.Routes.ts:95`) | **no money/history refusal found** |
| `Person` | **no edit route.** `Person.Routes.ts:14-17` is GET, POST, GET, POST only. `updatePersonIdentity` `src/areas/core/person.service.ts:88` exists but is called only by the Tenant/Owner sync paths, never by a Person route. |
| `UnitEvent` | **no edit route.** `unitHistoryRoutes.get("/")` only — `src/routes/admin/unit/UnitHandover.Routes.ts:55-56`. |
| `Document` | **no edit route.** |
| `TitleChain` | `PATCH /sales/title/chains/:chainId` `Title.Routes.ts:30` | — |
| `TitleLink` / `TitleEvidence` | **no edit and no delete route.** `Title.Routes.ts:31,32` are POST-only. |
| `Listing` | `PATCH /sales/listings/:listingId` `Sales.Routes.ts:38`; state `:39` | — |
| `LedgerAccount` | `PATCH /accounting/ledger-accounts/:id` `Accounting.Routes.ts:52` | — |
| `OwnerLedgerTransaction` | **no edit route.** |
| `InventoryUsage` / `StockAdjustment` / `StockBatch` | **no edit route.** Cost can be back-filled: `PATCH /inventory/items/:itemId/batches/:batchId/cost` `Inventory.Routes.ts:53` → `src/services/stock/stock.service.ts:580-642`, which re-posts the batch and every draw. |

### 2g. Statuses that mean withdrawn

`UtilityBillStatus.CANCELLED` `prisma/schema.prisma:165-171`; `LeaseStatus` (incl. `TERMINATED`) `:562`; `Lease.isArchived` (set by `PATCH /leases/:leaseId/archive` `Lease.Routes.ts:21`, guarded `"Only expired or terminated leases can be archived"` `LeaseController.ts:986`); `InvoiceStatus` `:1888`; `FinancialPaymentStatus` `:1896`; `SalaryAdvanceStatus` (CANCELLED) `:2379`; `PayrollStatus`/`PayrollLineStatus` `:2387,2394`; `SupplierBillStatus` (CANCELLED) `:3293`; `PosSaleStatus` (VOIDED) `:3555`; `BulkUtilityBillStatus` `:3926`; `ListingState.WITHDRAWN` `:4071`; `SalesDealState.WITHDRAWN|FALLEN_THROUGH|FORFEITED` `:4199-4201`; `LevyPaymentStatus` (CANCELLED) `:4402`; `PmReservationState.REFUNDED|FORFEITED` `:4866-4868`; `DoubleSaleHoldStatus`/`DoubleSaleResolution` `:4537,4543`; `EntitlementStatus` `:4678`.

### 2h. Correcting-record patterns beyond the journal reversal

- **`LevyPayment` correction** — `POST /associations/:associationId/levy-payments/:levyPaymentId/correct` `LevyPayment.Routes.ts:20` → `cancelLevyPayment` + optional replacement in one transaction, `src/areas/assoc/levy-payments.service.ts:311-379`. Comment `:313-316`: *"It is never erased: it stays listed as CANCELLED with the reason, its allocations stay (they no longer count), its money leaves the Cash & Bank Account and its journal entry is reversed."* It also writes a `LevyReopening` row per allocation `:346-358`.
- **`Deal` deposit correction** — `POST /sales/deals/:dealId/deposit-correction` `Deal.Routes.ts:33`; journal source `SALES_DEPOSIT_CORRECTION` `src/services/books/posting-plans.ts:119`.
- **`AssocBudgetCancellation`** — a separate row recording the cancellation, `prisma/schema.prisma:4841-4863`, written by `POST /assoc/associations/:associationId/budgets/:budgetId/cancel` `Levy.Routes.ts:25`.
- **`LevyReopening`** `:4798`; **`AssocReconciliationResolution`** `:4818`; **`EntitlementChange`** `:4711`.
- **`UnitEvent` type `CORRECTION`** `:1566` — the designed correcting record for unit history. Written in two places only: `recordSourceStates` `src/areas/core/unit-history.service.ts:164` (automatic withdrawal when a lease moves off the unit — no human reason), and `recordUnitRoleCorrection` `:290`, whose header (`:265-277`) quotes the owner's 13 Nov ruling and stores *"what was changed, from what, to what, why and by whom"* in `facts.correction`. **The one route that reaches it** is `POST /pm/buildings/:buildingId/attachment/start` `src/routes/admin/building/PmBuildingAttachment.Routes.ts:17`, which does require a reason (`src/areas/pm/building-attachment.service.ts:421-423`). No other record type can be corrected this way.
- **`Manual journal reversal`** — `POST /accounting/manual-journals/:entryId/reverse` `Accounting.Routes.ts:58` → `src/services/books/accounting.service.ts:823-845`, reason required `:831`.

---

## PART 3 — What depends on each record

### Which record types cause a journal entry (so money is involved)

`JOURNAL_SOURCE` `src/services/books/posting-plans.ts:40-133` is the authoritative list. Mapped to Part-1 record types:

| Record type | Journal source | Owner-ledger row? |
|---|---|---|
| `Expense` | `EXPENSE` `:41` | **yes** — `OWNER_CHARGE` when owner-chargeable (`src/services/owner-charge.service.ts:172`) |
| `Invoice` | `INVOICE` `:57` | no directly |
| `FinancialPayment` | `PAYMENT` `:59`, `PAYMENT_REFUND_KEPT` `:61` | **yes** — `RENT_INCOME`/`SERVICE_FEE`/`OTHER_FEE` (`src/services/owner-ledger.service.ts:97`) |
| `OwnerLedgerTransaction` top-up | `OWNER_TOP_UP` `:65` (`sourceId = OwnerLedgerTransaction.id`) | **yes, it *is* the row** |
| `OwnerLedgerTransaction` payout | `OWNER_PAYOUT` `:63` | **yes** |
| `Lease` (deposit settlement / refund) | `DEPOSIT_SETTLEMENT` `:67`, `SECURITY_DEPOSIT_REFUND` `:69` | **yes** — `DAMAGE_DEDUCTION` |
| `OwnerInvoice` / `OwnerInvoicePayment` | `OWNER_INVOICE` `:71`, `OWNER_INVOICE_PAYMENT` `:73` | **yes** — `OWNER_INVOICE_PAYMENT` (`src/services/owner-invoice/owner-invoice.service.ts:1131`) |
| `BulkUtilityBill` / its payment | `BULK_UTILITY_BILL` `:75`, `…_PAYMENT` `:77` | no |
| `SupplierBill` / `SupplierPayment` | `SUPPLIER_BILL` `:79`, `SUPPLIER_PAYMENT` `:81` | no |
| `StockBatch` (stock-in / opening) | `STOCK_IN` `:83`, `STOCK_OPENING` `:85` | no |
| `InventoryUsage` | `SUPPLY_USAGE` `:87` | no |
| `StockAdjustment` | `STOCK_ADJUSTMENT` `:93` | no |
| `PosSale` | `SHOP_SALE` `:89` | no |
| `PosTenantPayment` | `SHOP_ACCOUNT_PAYMENT` `:91` | no |
| `BankDeposit` | `TRANSFER` `:51` | no |
| `Account` (opening balance) | `CASH_AND_BANK_OPENING` `:53`, `ACCOUNT_OPENING` `:95` | no |
| `SalaryAdvance` | `SALARY_ADVANCE` `:47`, `SALARY_ADVANCE_CANCEL` `:49` | no |
| `PayrollLine` | `PAYROLL_LINE` `:43`, `ADVANCE_RECOVERY` `:45` | no |
| `Levy` / `LevyPayment` | `ASSOC_LEVY` `:105`, `LEVY_JOURNAL_SOURCE.LEVY_PAYMENT` (assoc book, `bookRef` `prisma/schema.prisma:3771`) | no |
| `Deal` deposits | `SALES_DEPOSIT_RECEIVED|REFUND|FORFEIT|APPLIED|CORRECTION` `:107-119` | no |
| `Reservation` deposit | `HOLDING_DEPOSIT_RECEIVED|REFUND|FORFEIT` `:123-133` | no |
| Manual journal | `MANUAL` `:55` | no |

Record types with **no** journal entry: `Building`, `Unit`, `UnitType`, `Facility`, `MaintenanceRequest`, `Document`, `Person`, `UnitEvent`, `Tenant`, `User`, `LeaseTenant`, `RentSchedule`, `Ownership`, `ManagementMandate`/`UnitFeeSettings`, `UtilityCharge` (becomes an invoice line), `Supplier`, `Listing`, `TitleChain`/`TitleLink`/`TitleEvidence`, `Association` and its attachments, `AssocBudget`, `Designation`/`Allowance`/`Deduction`/`SalaryStructure`, `OutboundMessage`/`SmsBatch`, `EmailTemplate`, `Payslip`.

### What dangles if a record is simply deleted

**`Building`** — `Unit[]`, `MaintenanceRequest[]`, `StaffAssignment[]`, `SmsBatch[]`, `SmsMessage[]`, `Document[]`, `Invoice[]`, `BulkUtilityBill[]`, `SupplierBill[]`, `UtilityCustomer[]`, `Expense[]` (`prisma/schema.prisma:774-785`), plus the opaque `Property`/`Address` rows synced at `BuildingController.ts:908-910`, plus `PmBuildingAttachment`/`SalesBuildingAttachment`/`AssocBuildingAttachment` (`:4980,5018,5078`, no declared relation so nothing cascades).

**`Unit`** — `Ownership[]`, `MaintenanceRequest[]`, `Lease[]`, `Invoice[]`, `FinancialPayment[]`, `Document[]`, `UtilityCustomer[]`, `UtilityBill[]`, `UnitFeeSettings[]`, `OwnerLedgerTransaction[]`, `Expense[]`, `PosSale[]`, `PosTenantPayment[]`, `OwnerInvoiceLine[]`, `InventoryUsage[]` (`:888-902`). Plus, undeclared and therefore silently orphaned: `UnitEvent.unitId` (`:1613`), `RentalUnit`, `AssocUnit`, `SalesInventoryItem`, `Listing.unitId`, `Reservation.unitId`, `TitleChain`, `UnitLettingGuard`.

**`Tenant`** — `LeaseTenant[]`, `Document[]` (`:1540-1549` relation `TenantDocuments`), `Invoice`, `FinancialPayment`, `PosTenantPayment`, `PosSale`, plus the `Person` row synced by `syncTenantPerson` (`TenantController.ts:1063`).

**`User` (owner)** — `Ownership[]`, `OwnerLedgerTransaction[]` (both relations `OwnerLedgerOwner` and `OwnerLedgerRecordedBy`, `:1077-1081`), `Document.uploadedById` (opaque, `:1475`), `Employee.userId`, `Person.userId`. `deleteOwner` explicitly does **not** carry the flag to the Person — `OwnerController.ts:461-466`.

**`Lease`** — `LeaseTenant[]`, `RentSchedule[]`, `Invoice[]`, `FinancialPayment[]`, `Document[]` (`LeaseDocuments`), `Reservation.convertedLeaseId`, and `UnitEvent` rows of `sourceKind "LEASE"` (read at `src/areas/pm/lease-history.ts:35`). `deleteLease` cascades `LeaseTenant` and `RentSchedule` soft-deletes `LeaseController.ts:930-942`.

**`Invoice`** — `FinancialPayment[]`, `UtilityCharge[]`, `InvoiceReminder[]`, `RentSchedule` (resynced via `syncRentScheduleFromInvoice`), and its `INVOICE` journal entry.

**`FinancialPayment`** — `AccountTransaction` rows (`CASH_AND_BANK_REFERENCE`), `OwnerLedgerTransaction` rows, the `Invoice` balance, the `RentSchedule` paid amount, the `PAYMENT` journal entry, and `WaafiPayTransaction` for gateway payments.

**`Document`** — nothing points *at* a Document; a Document points at Building/Tenant/Lease/Unit. But it is read by 18 non-test files, including `src/areas/pm/building-attachment.service.ts`, `src/areas/assoc/reconciliation.service.ts`, `src/areas/sales/deal.service.ts`, `src/areas/sales/title/title-chain.service.ts`, `src/controller/global/company/company-core-lists.ts`, `src/utils/tenant-identity-files.ts`, and — critically — the two platform-staff delete guards (`CompanyController.ts:580`, `UserController.ts:328`).

**`Person`** — pointed at, with no declared relation (ADR-020/041(i), `prisma/schema.prisma:1641-1643`), by: `UnitEvent.personIds[]` and `UnitEvent.authorisedByPersonId` (`:1610-1612`), `Reservation.personId` (`:4885`), `Deal` buyer, `TitleLink` owner, `AssocCommitteeMember`, and `Person.userId → User`. Owner-ness is derived through `src/areas/pm/person-links.ts` (which can even *un*-delete a Person, `:103`).

**`UnitEvent`** — nothing points at it. It is the thing that is read: `src/areas/core/unit-history.service.ts:68,181,421,513`, `src/areas/pm/lease-history.ts:35`, `src/areas/sales/double-sale.ts:275,362,799`. The double-sale check at `double-sale.ts:275-362` reads `TITLE_CHAIN` and `TITLE_LINK` events to decide whether a sale is a double sale, so a missing event silently weakens that check.

**`OwnerLedgerTransaction`** — it *is* the owner statement. `recalculateOwnerRunningBalances` `src/services/owner-ledger.service.ts:344-376` rewrites every later row's `runningBalance` when one is soft-deleted. `JOURNAL_SOURCE.OWNER_TOP_UP`/`OWNER_PAYOUT` use its `id` as `sourceId` (`posting-plans.ts:62-65`), so deleting the row orphans the journal entry's `postingKey` and the entry can never be found for reversal again.

**`Payslip`** — read for payroll reports; no removal path at all.

---

## PART 4 — The known-bad cases

### 4.1 A photograph

**Model** `Document` `prisma/schema.prisma:1456-1502`.
**Created by** any admin (and a manager, within building scope) through seven POST routes — see Part 1. Each writes `prisma.document.create` directly in the controller (`BuildingController.ts:1231,1332`; `UnitCompanyController.ts:503,605`; `TenantDocumentController.ts:132`; `LeaseDocumentController.ts:118`; `CompanyProfileController.ts:287`) or via `src/areas/core/document/document.service.ts:67`.

**Can it be removed? No. By nobody. Through no route.**
- There is no `DELETE` route for a document, a building image, a unit image, a gallery item, a tenant paper or a lease paper. Searched: all 20 `router.delete` registrations plus every DELETE on named routers; grep for `deleteDocument|removeDocument|deleteBuildingImage|removeGallery|deletePhoto|removePhoto|deleteImage` across `src` — **no match**.
- `Document.isDeleted` exists (`:1470`) and is read as a filter (`document.service.ts:101,150`), but **nothing in `src` ever sets it to `true`** (grep for `isDeleted: true` on `document` in non-test `src` returns empty).
- The only hard delete is `src/prisma/purge-company-data.ts:124` (`npm run db:purge`, `package.json:20`) — a shell script that wipes the whole company.

**What happens to anything that pointed at it.** Nothing points at a Document, but two platform-staff deletes point at the *count*:
- `src/controller/global/user/UserController.ts:328-335`: *"user … uploaded N document(s); the delete is refused (Document.uploadedById)"* — and it answers **500**, not a readable refusal. Because a document can never be removed, **any login that ever uploaded a photograph can never be hard-deleted.**
- `src/controller/global/company/CompanyController.ts:575-587`: the company delete is refused — also **500** — while any `Document` row exists, *"soft-deleted rows included"*.
- `Building.imageUrl` (`:751`) and `Unit.imageUrl` (`:853`) are plain strings set alongside the Document row (`BuildingController.ts:1250`); a wrong cover image can be overwritten by a new upload through `PUT /buildings/:buildingId`, but the Document row for the wrong one stays for ever.

### 4.2 A unit history entry

**Model** `UnitEvent` `prisma/schema.prisma:1589-1624`, collection `core_unit_events` (`:1623`).
**Created by** no POST route. Written as a side effect, inside the same transaction as the record it describes: `src/areas/core/unit-history.service.ts:117` (`recordSourceStates`), `:242`, `:304`, `:372`, `:487`. Callers include `syncOwnershipHistory` `:280`, `syncLeaseHistoryForLease` (called from `LeaseTenantController.ts:317`), the unit handover, and the sales title/double-sale paths.

**Can it be removed? No. By nobody. Through no route.** The only route on the collection is `GET /units/:unitId/history` (`src/routes/admin/unit/UnitHandover.Routes.ts:55-56`). There is no `update`, `delete`, `updateMany` or `deleteMany` on `unitEvent` anywhere in non-test `src` (only create). The schema states the intent at `:1583-1584`: *"Written by application code. No backfill can recreate it, and nothing deletes it (ADR-012)."* There is no `isDeleted` field.

**The only correction path.** `UnitEventType.CORRECTION` (`:1566`) is the designed remedy, and `recordUnitRoleCorrection` `src/areas/core/unit-history.service.ts:290` implements the owner's 13 Nov ruling in full — *"Record who changed it, from what, to what, and the reason — and mark the row as a correction"* (`:265-277`), with `facts.correction` holding *"what was changed, from what, to what, why and by whom"*. **But exactly one HTTP route reaches it**: `POST /pm/buildings/:buildingId/attachment/start` (`src/routes/admin/building/PmBuildingAttachment.Routes.ts:17` → `src/areas/pm/building-attachment.service.ts:415-435`), admin only (`:417`), reason required (`:421-423`). It corrects only the *start date of a PM building period*. No route can correct an ownership event, a lease event, a role attach/detach, a title event or a double-sale event.

The other `CORRECTION` writer is automatic and reason-less: `unit-history.service.ts:164` withdraws an event when its source row is no longer on this unit (a lease moved) — *"Periods the events show on this Unit but that are no longer among `rows` … are withdrawn by a CORRECTION"* (`:81-83`).

**Off-API.** `scripts/phase0-step7-unit-history-down.ts:64` raw-deletes `core_unit_events`; it deletes `origin: "BACKFILL"` only, and refuses to touch application-written events without `--include-live-events --confirm` (`:50-56`).

### 4.3 A person

**Model** `Person` `prisma/schema.prisma:1645-1678`, collection `core_persons` (`:1677`).
**Created by** `POST /admin/persons` `src/routes/admin/person/Person.Routes.ts:14` → `recordPersonHandler` → `createPerson` `src/areas/core/person.service.ts:71`. Admin only (admin router chain, `src/routes/admin/index.ts:98-101`). Also created indirectly by the Tenant and Owner sync paths (`person.service.ts:197`).

**Can it be removed? No. By nobody. Through no route.**
- `Person.Routes.ts:14-17` is the entire surface: `GET /`, `POST /`, `GET /:personId`, `POST /:personId/owner-login`. **No PUT, no PATCH, no DELETE.**
- `setPersonDeleted` exists at `src/areas/core/person.service.ts:95-97` and its own comment says *"Carries a source row's soft-delete flag across (ADR-030). A Person is never hard-deleted by the app."* — but it has **zero callers** in `src` or `scripts` (grep `setPersonDeleted|markPersonDeleted` returns only the definition). It is dead code.
- The two sync paths that *used* to carry the flag: `syncTenantPerson` still does (`TenantController.ts:1063`), so deleting a Tenant soft-deletes its Person. `syncOwnerPerson` deliberately **no longer does** — `OwnerController.ts:461-466` quotes the owner's R10-B4(a) ruling: *"A Person is never deleted by a login deletion."*
- `src/areas/pm/person-links.ts:103` goes the other way: it sets `isDeleted: false`, resurrecting a Person.
- A Person created by `POST /persons` with no Tenant and no Owner login behind it therefore has **no removal path and no edit path at all** — the exact case the owner names ("a person who was never attached to anything").

**What happens to anything that pointed at it.** Every link to a Person is an undeclared `ObjectId` scalar (`:1641-1643`), so Prisma enforces nothing: `UnitEvent.personIds[]`/`authorisedByPersonId` (`:1610-1612`), `Reservation.personId` (`:4885`), `Deal` buyer, `TitleLink` owner, `AssocCommitteeMember`, `Person.userId → User`. A Person soft-deleted via the Tenant path stays named in every unit history event and every reservation.

### 4.4 Other record types a person can create and then cannot remove or correct by any route

Found by cross-checking every Part-1 create against the route table. Each of these has a POST that a person can call and **no** DELETE, no cancel/void route, no correction route, and no edit route:

**Money-bearing (these write a journal entry):**
1. **`OwnerLedgerTransaction` — an Owner Top-up.** `POST /owners/:ownerId/top-up` `Owner.Routes.ts:29`; `recordOwnerTopUp` `OwnerFinanceController.ts:314`. Writes the owner-ledger credit + a `Cash & Bank` movement + an `OWNER_TOP_UP` journal entry in one transaction (`OwnerFinanceController.ts:344-355`). `Owner.Routes.ts` has no cancel/correct route. `isDeleted` exists (`:1064`) but the only writer is the rent-share reversal (`src/services/owner-ledger.service.ts:314-317`), which filters `type: { in: [RENT_INCOME, SERVICE_FEE, OTHER_FEE] }` — top-ups and payouts are excluded.
2. **`OwnerLedgerTransaction` — an Owner Payout.** `POST /owners/:ownerId/payout` `Owner.Routes.ts:30`; `recordOwnerPayout` `OwnerFinanceController.ts:389`. Same: no reversal route.
3. **`PosTenantPayment` — a tenant's payment of a shop account.** `POST /pos/ledger/:tenantId/payments` `Pos.Routes.ts:31`; `src/services/shop/shop-account.service.ts:185`. `SHOP_ACCOUNT_PAYMENT` journal entry (`posting-plans.ts:91`). `isDeleted` exists (`:3690`) but is only ever *read* (`src/services/shop/shop-books-adapter.ts:59`).
4. **`InventoryUsage` — a supply used.** `POST /inventory/items/:itemId/usages` `Inventory.Routes.ts:43`; `src/services/stock/supply-usage.service.ts:224`. `SUPPLY_USAGE` journal entry. No reverse route; no `isDeleted`.
5. **`StockAdjustment` — stock written off.** `POST /inventory/items/:itemId/adjustments` `Inventory.Routes.ts:45`; `src/services/stock/stock.service.ts:702`. `STOCK_ADJUSTMENT` journal entry. No reverse route.
6. **`StockBatch` — stock received.** `POST /inventory/items/:itemId/stock-in` `Inventory.Routes.ts:51`; shop `Product.Routes.ts:30`. `STOCK_IN`/`STOCK_OPENING` journal entry. Its *cost* can be corrected (`PATCH …/batches/:batchId/cost` `Inventory.Routes.ts:53`, re-posting via `stock.service.ts:642`), but the receipt itself cannot be undone.
7. **`Levy` — one unit's levy charge.** Created by `POST /assoc/associations/:associationId/levy-runs` `Levy.Routes.ts:26` → `src/areas/assoc/levy-run.service.ts:500`. `ASSOC_LEVY` journal entry in the association's book. `Levy.Routes.ts` has a cancel for the *budget* (`:25`) but none for a levy run or a levy. No `isDeleted`.
8. **`Payslip`.** Created by `POST /hrm/payrolls/:payrollId/process` `Hrm.Routes.ts:110` → `PayrollController.ts:414,699`. No route removes it; no `isDeleted` field.

**Not money-bearing, but history:**
9. **`TitleLink` — one owner in the chain of title.** `POST /sales/title/chains/:chainId/links` `Title.Routes.ts:31`. No DELETE, no PATCH on a link. Read by the double-sale check `src/areas/sales/double-sale.ts:362`.
10. **`TitleEvidence` — a piece of title evidence.** `POST /sales/title/chains/:chainId/evidence` `Title.Routes.ts:32`. No DELETE, no PATCH. (And its uploaded file is a `Document`, which is also unremovable.)
11. **`TitleChain`.** `POST /sales/title/units/:unitId/chain` `Title.Routes.ts:29`. `PATCH` exists (`:30`) so it is editable, but there is no DELETE and no withdrawal state.
12. **`DoubleSaleHold`.** `POST /sales/title/deals/:dealId/double-sale` `Title.Routes.ts:35`. Resolvable (`POST /holds/:holdId/resolve` `:39`, states at `prisma/schema.prisma:4537-4547`) but never removable.
13. **`Association`.** `POST /associations` `Association.Routes.ts:27`. `isDeleted` exists (`:4131`) but there is no DELETE route in `Association.Routes.ts` and nothing sets the flag. Only its *building attachment* can be ended (`:34`).
14. **`Supplier`.** `POST /suppliers` `Supplier.Routes.ts:15`, `PATCH /:supplierId` `:16`. No DELETE route, no `isDeleted` field.
15. **`UnitOfMeasure`.** `POST /units-of-measure` `UnitsOfMeasure.Routes.ts:17`, `PATCH /:unitId` `:18`. No DELETE, no `isDeleted`.
16. **`Listing` / `SalesInventoryItem`.** `POST /sales/listings` `Sales.Routes.ts:36`, `POST /sales/units/:unitId/inventory-item` `:24`. No DELETE for either; a listing can reach `WITHDRAWN` via `POST /listings/:listingId/state` `:39`, and inventory can be detached (`:25`), so these are *withdrawable* but never deletable.
17. **`OutboundMessage` / `SmsBatch` / `SmsMessage`.** `POST /messages` `OutboundMessage.Routes.ts:11`, `POST /sms/bulk` `SmsAdmin.Routes.ts:12`. No removal of any kind anywhere (grep for `delete`/`isDeleted: true` on `outboundMessage`/`smsBatch`/`notification` in non-test `src` returns empty).
18. **`StaffAssignment`.** `isDeleted` exists (`:797`) and is counted as a delete blocker for a building (`BuildingController.ts:883-889`), but no route sets it.
19. **`AssocReconciliation`.** `POST /associations/:associationId/reconciliations` `AssociationStatement.Routes.ts:21`. Resolvable (`:24`) but never removable.
20. **`UserModuleAccess`.** `PUT /module-access/users/:userId/:capability` `ModuleAccess.Routes.ts:13` — upsert only, no DELETE.
21. **`DealEvent` / `ReservationEvent`.** Append-only by design (`prisma/schema.prisma:4921` *"Append-only: one row per Reservation transition … Never edited or deleted"*), written whenever a person moves a deal or reservation.

---

## FINAL TABLE

"Corrected" = a correcting record stands beside the original (reversal / correction row / re-post), reachable by a route. "Withdrawn" = a status or soft-delete marks it void while it stays visible. "Deleted" = the row goes, or is hidden such that nothing lists it.

| Record type | Can be corrected today? | Can be withdrawn today? | Can be deleted today? |
|---|---|---|---|
| **a photograph / scanned paper** (`Document`) | **no** | **no** (`isDeleted` at `prisma/schema.prisma:1470` never written) | **no** (no DELETE route anywhere) |
| **a unit history entry** (`UnitEvent`) | partly — only a PM building-period start (`src/routes/admin/building/PmBuildingAttachment.Routes.ts:17`, `src/areas/core/unit-history.service.ts:290`); **no** for every other event type | **no** | **no** (`prisma/schema.prisma:1583-1584`) |
| **a person** (`Person`) | **no** (no PUT/PATCH; `Person.Routes.ts:14-17`) | only as a side effect of deleting its Tenant (`src/controller/admin/tenant/TenantController.ts:1063`); **no** for a standalone Person | **no** (`src/areas/core/person.service.ts:95` has zero callers) |
| **a rent payment** (`FinancialPayment`) | yes (`src/services/financial/payment-delete.service.ts:57`, reason required `:68`) | yes (`src/controller/admin/financial/PaymentController.ts:972`, `POST /financial/payments/:paymentId/cancel`) | yes — soft (`prisma/schema.prisma:2156`, set by `cancelPaymentRecord`) |
| **a rent bill** (`Invoice`) | yes (`src/controller/admin/financial/InvoiceController.ts:1013` `syncInvoiceBooks`, reason **optional**) | yes (`InvoiceController.ts:992`, status `CANCELLED`) | **no** — explicitly refused, `InvoiceController.ts:1057-1058` |
| **a bill the company paid** (`Expense`) | yes (`src/controller/admin/expense/ExpenseController.ts:1004`, reason required `:1029`) | yes (`cancelledAt`/`cancelReason` `prisma/schema.prisma:1844-1846`) | yes — hard, once out of the books (`src/services/financial/expense-delete.service.ts:65`, guard `:23-34`) |
| **money an owner put in** (Owner Top-up) | **no** | **no** | **no** (`src/routes/admin/owner/Owner.Routes.ts` has no cancel route) |
| **money paid out to an owner** (Owner Payout) | **no** | **no** | **no** (same) |
| **a bill to an owner** (`OwnerInvoice`) | yes (`src/services/owner-invoice/owner-invoice.service.ts:847`, reason required) | yes (`POST /financial/owner-invoices/:id/cancel` `src/routes/admin/financial/Financial.Routes.ts:166`) | **no** |
| **an owner's payment of that bill** (`OwnerInvoicePayment`) | yes (`owner-invoice.service.ts:1095`) | yes (`isCancelled`, `prisma/schema.prisma:2292-2294`) | **no** |
| **a transfer between accounts** (`BankDeposit`) | yes (`undoTransfer`, `src/controller/admin/financial/BankDepositController.ts:149`) | yes (same) | yes — soft (`prisma/schema.prisma:2324`) |
| **a meter reading / service bill** (`UtilityCharge`) | **no** | **no** | yes — soft, only while pending (`src/controller/admin/financial/UtilityChargeController.ts:376` `deletePendingUtilityCharge`) |
| **a cash or bank account** (`Account`) | **no** | **no** | yes — soft (`src/controller/admin/financial/AccountController.ts:293`); refused for an association's account `:286-289` |
| **a way of paying** (`PaymentMethod`) | **no** | **no** | yes — soft (`src/controller/admin/financial/PaymentMethodController.ts:118`) |
| **a hand-written book entry** (manual `JournalEntry`) | yes (`POST /accounting/manual-journals/:entryId/reverse` `src/routes/admin/accounting/Accounting.Routes.ts:58`, reason required `src/services/books/accounting.service.ts:831`) | yes (`reversedAt` `prisma/schema.prisma:3791`) | **no** (`src/services/books/books.service.ts:48`) |
| **a ledger account** (`LedgerAccount`) | yes — editable (`Accounting.Routes.ts:52`) | **no** | **no** |
| **a building** (`Building`) | **no** (editable, no refusal when money depends: `src/routes/admin/building/Building.Routes.ts:76`) | **no** | yes — soft (`src/controller/admin/building/BuildingController.ts:905`), refused while units/staff/maintenance exist `:901` |
| **a unit** (`Unit`) | **no** (editable `Building.Routes.ts:99`) | **no** | yes — soft (`src/controller/admin/building/BuildingUnitController.ts:1049`), refused on active ownerships/maintenance `:1044` |
| **a unit type** (`UnitType`) | **no** | **no** | yes — soft (`src/routes/admin/unit-type/UnitTypeCompany.Routes.ts:18`) |
| **a facility** (`Facility`) | **no** | **no** | yes — soft (`src/controller/admin/facility/FacilityCompanyController.ts:363`) |
| **a repair request** (`MaintenanceRequest`) | **no** | **no** | yes — soft (`src/controller/admin/building/BuildingMaintenanceController.ts:425`) |
| **who owns a unit** (`Ownership`) | **no** | **no** | yes — soft (`src/controller/admin/unit/OwnershipController.ts:282`) |
| **the management agreement** (`ManagementMandate` / `UnitFeeSettings`) | yes — upsert (`src/routes/admin/owner/UnitOwnerExtras.Routes.ts:13,17`) | **no** | **no** route sets `isDeleted` (`prisma/schema.prisma:1041,975`) |
| **a building put into Property Management** (`PmBuildingAttachment`) | yes — start date, reason required (`src/areas/pm/building-attachment.service.ts:421`) | yes — period end (`src/routes/admin/building/PmBuildingAttachment.Routes.ts:15`) | **no** |
| **a tenant** (`Tenant`) | **no** (editable `src/routes/admin/tenant/Tenant.Routes.ts:19`) | **no** | yes — soft (`src/controller/admin/tenant/TenantController.ts:1060`), refused with an active lease `:1054` |
| **an owner** (`User` PROPERTY_OWNER) | **no** (editable `Owner.Routes.ts:36`) | **no** | yes — soft (`src/controller/admin/owner/OwnerController.ts:459`), refused while ownerships exist `:454` |
| **a staff login** (`User`) | **no** | yes — `PATCH /users/:userId/status` `src/routes/admin/user/CompanyUsers.Routes.ts:20` | yes — soft (`deleteCompanyUser`, `CompanyUsers.Routes.ts:21`); hard by platform staff only, refused if it uploaded a Document (`src/controller/global/user/UserController.ts:328-337`) |
| **a tenancy agreement** (`Lease`) | yes — termination with required reason (`src/routes/admin/lease/Lease.Routes.ts:20`, `src/services/lease.service.ts:657`) | yes — `TERMINATED`, and archive `Lease.Routes.ts:21` | yes — soft (`src/controller/admin/lease/LeaseController.ts:938`), refused with recorded payments `:923` |
| **a named occupant on a lease** (`LeaseTenant`) | **no** (editable `src/routes/admin/lease/LeaseTenant.Routes.ts:16`) | **no** | yes — soft (`src/controller/admin/lease/LeaseTenantController.ts:313`), PRIMARY refused `:310` |
| **a rent period** (`RentSchedule`) | yes — regenerate (`src/routes/admin/rent/RentSchedule.Routes.ts:12`) and edit `:18` | **no** | yes — soft (`src/controller/admin/rent/RentScheduleController.ts:364`), refused once paid `:359` |
| **a unit held for a prospective tenant** (`Reservation`) | **no** | yes — `REFUNDED` / `FORFEITED` (`src/routes/admin/lease/Reservation.Routes.ts:9,12`), **no reason captured** (`src/controller/admin/lease/ReservationController.ts:146,203`) | **no** |
| **a supplier** (`Supplier`) | yes — editable (`src/routes/admin/supplier/Supplier.Routes.ts:16`) | **no** | **no** |
| **a supplier's bill** (`SupplierBill`) | yes (`src/services/supplier/supplier-bill.service.ts:372`, reason required `:345`) | yes — `CANCELLED` (`prisma/schema.prisma:3319-3321`) | **no** |
| **a payment to a supplier** (`SupplierPayment`) | yes (`supplier-bill.service.ts:340`, reason required) | yes — `isCancelled` (`:3357-3359`) | **no** |
| **a bulk water/power bill** (`BulkUtilityBill`) | yes (`src/services/utility/bulk-utility-bill.service.ts:254`) | yes (`:3964-3966`) | **no** |
| **its payment** (`BulkUtilityBillPayment`) | yes (`bulk-utility-bill.service.ts:297`) | yes (`:4002-4004`) | **no** |
| **a utility provider's bill** (`UtilityBill`) | yes — editable (`src/routes/utility/index.ts:71`) | yes — `CANCELLED` (`src/controller/utility/UtilityBillController.ts:727`) | **no** — the DELETE route only cancels (`src/routes/utility/index.ts:77`) |
| **a utility provider** (`UtilityCompany`) | yes — editable (`src/routes/admin/utility/UtilityCompany.Routes.ts:23`) | **no** | yes — soft (`:24`) |
| **a supply** (`InventoryItem`) | yes — editable (`src/routes/admin/inventory/Inventory.Routes.ts:55`) | **no** | yes — soft (`:56`) |
| **stock received** (`StockBatch`) | yes — cost only (`Inventory.Routes.ts:53`, re-posts at `src/services/stock/stock.service.ts:642`) | **no** | **no** |
| **a supply used** (`InventoryUsage`) | **no** | **no** | **no** |
| **stock written off** (`StockAdjustment`) | **no** | **no** | **no** |
| **a unit of measure** (`UnitOfMeasure`) | yes — editable (`src/routes/admin/inventory/UnitsOfMeasure.Routes.ts:18`) | **no** | **no** |
| **a shop product** (`SaleProduct`) | yes — editable (`src/routes/admin/pos/Product.Routes.ts:41`) | **no** | yes — soft (`:42`) |
| **a shop sale** (`PosSale`) | yes (`src/controller/admin/pos/PosController.ts:700`, reason required at `src/services/shop/shop-account-rules.ts:184`) | yes — `VOIDED` (`prisma/schema.prisma:3609-3612`) | yes — soft (`PosController.ts:678`), and bypasses the void (and the reason) when `saleTouchedNothing` `:673` |
| **a tenant's shop-account payment** (`PosTenantPayment`) | **no** | **no** | **no** |
| **a staff member** (`Employee`) | **no** (editable `src/routes/admin/hrm/Hrm.Routes.ts:95`) | **no** | yes — soft (`src/controller/admin/hrm/EmployeeController.ts:526`) |
| **a job title / allowance / deduction / salary structure** | yes — editable (`Hrm.Routes.ts:67,74,81,88`) | **no** | yes — soft (`:68,75,82,89`) |
| **a salary advance** (`SalaryAdvance`) | yes (`cancelSalaryAdvance`, `src/controller/admin/hrm/AdvanceController.ts:166`) | yes — `CANCELLED` (`prisma/schema.prisma:2379`) | yes — soft (`:2570`) |
| **a payroll run** (`Payroll`) | yes — editable (`Hrm.Routes.ts:108`) | **no** | yes — soft (`:109`) |
| **one person's pay line** (`PayrollLine`) | yes — editable (`Hrm.Routes.ts:121`) | **no** | yes — **hard** (`src/controller/admin/hrm/PayrollController.ts:897`) |
| **a payslip** (`Payslip`) | **no** | **no** | **no** |
| **a unit put up for sale** (`Listing`) | yes — editable (`src/routes/admin/sales/Sales.Routes.ts:38`) | yes — `WITHDRAWN` (`:39`, `prisma/schema.prisma:4071`) | **no** |
| **a unit entered into sales** (`SalesInventoryItem`) | **no** | yes — detach (`Sales.Routes.ts:25`) | **no** |
| **an offer on a unit** (`Deal`) | yes — deposit correction (`src/routes/admin/sales/Deal.Routes.ts:33`) | yes — `WITHDRAWN`/`FALLEN_THROUGH`/`FORFEITED` (`:27,28,29`) | **no** |
| **a deal paper** (`DealDocument`) | **no** | **no** | **no** (and its `Document` is unremovable) |
| **a chain of title** (`TitleChain`) | yes — editable (`src/routes/admin/sales/Title.Routes.ts:30`) | **no** | **no** |
| **one owner in the chain** (`TitleLink`) | **no** | **no** | **no** |
| **a piece of title evidence** (`TitleEvidence`) | **no** | **no** | **no** |
| **a hold on a possible double sale** (`DoubleSaleHold`) | **no** | yes — resolve (`Title.Routes.ts:39`, `prisma/schema.prisma:4543`) | **no** |
| **an owners' association** (`Association`) | yes — editable (`src/routes/admin/association/Association.Routes.ts:37`) | **no** | **no** (`isDeleted` at `:4131` never written) |
| **a building in an association** (`AssocBuildingAttachment`) | yes — `PATCH` (`Association.Routes.ts:31`) | yes — end (`:34`) | **no** |
| **an association budget** (`AssocBudget`) | **no** | yes — `AssocBudgetCancellation` (`src/routes/admin/assoc/Levy.Routes.ts:25`, `prisma/schema.prisma:4841`) | **no** |
| **a levy run** (`LevyRun`) | **no** | **no** | **no** |
| **one unit's levy** (`Levy`) | **no** | **no** | **no** |
| **a unit excluded from a levy** (`AssocLevyExclusion`) | **no** | **no** | **no** |
| **a levy payment** (`LevyPayment`) | yes (`POST …/correct` `src/routes/admin/assoc/LevyPayment.Routes.ts:20`, reason required `src/areas/assoc/levy-payments.service.ts:320`) | yes — `CANCELLED` (`prisma/schema.prisma:4432-4434`) | **no** |
| **a three-way reconciliation** (`AssocReconciliation`) | **no** | yes — resolve (`src/routes/admin/association/AssociationStatement.Routes.ts:24`) | **no** |
| **a message sent to someone** (`OutboundMessage` / `SmsBatch`) | **no** | **no** | **no** |
| **an email template** (`EmailTemplate`) | yes — editable (`src/routes/admin/setting/email-templates.Routes.ts:19`) and restore-default `:21` | **no** | yes — **hard** (`src/services/integration/email-template.service.ts:531`), defaults refused `:522` |
| **which modules a user may use** (`UserModuleAccess`) | yes — upsert (`src/routes/admin/module-access/ModuleAccess.Routes.ts:13`) | **no** | **no** |

**Two cross-cutting facts for the ruling.** (1) The required-reason discipline covers 16 money paths (Part 2b) and nothing else — every one of the 30+ soft-delete routes records who and when in `AuditLog` but has no reason field to record at all (`AuditLog` has no `reason` column, `prisma/schema.prisma:2882-2902`). (2) Bulk removal exists today in two places: `deleteLease` cascades `leaseTenant.updateMany` + `rentSchedule.updateMany` (`src/controller/admin/lease/LeaseController.ts:930-942`), and `cancelLevyPayment` cascades `levyPayment.updateMany` (`src/areas/assoc/levy-payments.service.ts:336`); plus `src/prisma/purge-company-data.ts` off-API.
