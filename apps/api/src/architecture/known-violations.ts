import type { AllowlistEntry } from "./schema-check";

/**
 * Known cross-area links in `schema.prisma` that exist today (ADR-011). This
 * list may only shrink: the architecture test fails on a link not listed here,
 * and on an entry whose link no longer exists, so fixing one forces its line
 * to be deleted.
 *
 * Key: `Model.field -> TargetModel`. "stored" links are relation fields with
 * `fields:`; "implied" ones are `@db.ObjectId` scalars named after a model
 * with no declared relation.
 */
export const KNOWN_SCHEMA_VIOLATIONS: readonly AllowlistEntry[] = [
  // platform reads nothing (ADR-019)
  { key: "Company.currentPlan -> SubscriptionPlan", reason: "stored, platform -> billing: Company caches its current plan; ADR-019 says platform reads nothing" },
  { key: "Company.currentMembership -> CompanyMembership", reason: "stored, platform -> billing: Company caches its current membership; ADR-019" },
  { key: "User.utilityCompany -> UtilityCompany", reason: "stored, platform -> utility: Utility Provider portal logins hang off User; ADR-019, ADR-011" },
  { key: "User.utilityCompanyIds -> UtilityCompany", reason: "implied, platform -> utility: id list of Utility Providers a User may act for; ADR-019, ADR-011" },
  { key: "SmsBatch.building -> Building", reason: "stored, platform -> core: messaging targets a Building scope; ADR-019 puts messaging in platform" },
  { key: "SmsMessage.building -> Building", reason: "stored, platform -> core: as SmsBatch.building; ADR-019" },

  // core reads only platform (ADR-014)
  { key: "Document.tenant -> Tenant", reason: "stored, core -> pm: becomes a Person link in step 10 (ADR-014)" },
  { key: "Document.lease -> Lease", reason: "stored, core -> pm: moves to pm attachment rows in step 10 (ADR-014)" },

  // books depends on no module (ADR-009)
  { key: "WaafiPayTransaction.invoice -> Invoice", reason: "stored, books -> pm: payment-rail row points at the rent Invoice; ADR-009 wants an opaque source reference" },
  { key: "WaafiPayTransaction.tenant -> Tenant", reason: "stored, books -> pm: payment-rail row points at the Tenant; ADR-009" },
  { key: "WaafiPayTransaction.financialPaymentId -> FinancialPayment", reason: "implied, books -> pm: payment-rail row points at the pm Payment; ADR-009" },
  { key: "JournalLine.supplierId -> Supplier", reason: "implied, books -> stock: supplier dimension on journal lines; ADR-009 (books depends on no module or shared area)" },

  // existing lines referencing pm (ADR-011)
  { key: "UtilityCustomer.tenant -> Tenant", reason: "stored, utility -> pm: ADR-011 known violation" },
  { key: "UtilityBill.tenant -> Tenant", reason: "stored, utility -> pm: ADR-011 known violation" },
  { key: "PosSale.tenant -> Tenant", reason: "stored, shop -> pm: sale on a Tenant's shop account; ADR-011 known violation" },
  { key: "PosTenantPayment.tenant -> Tenant", reason: "stored, shop -> pm: Tenant settling a shop account; ADR-011 known violation" },
  { key: "InventoryUsage.maintenanceRequest -> MaintenanceRequest", reason: "stored, stock -> pm: supplies used on a maintenance job; ADR-011 known violation" },
  { key: "InventoryUsage.ownerLedgerTransactionId -> OwnerLedgerTransaction", reason: "implied, stock -> pm: supply cost charged to the Owner ledger; ADR-011 known violation" },
  { key: "SupplierBill.category -> ExpenseCategory", reason: "stored, stock -> pm: expense categories sit in pm provisionally (ADR-019); ADR-011" },

  // directions no ADR settles (most restrictive rule applied; round-2 questions)
  { key: "Expense.supplier -> Supplier", reason: "stored, pm -> stock: may a module read a Shared Capability? Unsettled (CONTEXT.md vs ADR-011)" },
  { key: "UtilityCharge.utilityCompanyId -> UtilityCompany", reason: "implied, pm -> utility: in-house Utility Charge names its in-house Utility Provider; module -> line unsettled" },
  { key: "UtilityCompany.supplier -> Supplier", reason: "stored, utility -> stock: in-house provider bought from a Supplier; line -> Shared Capability unsettled" },
  { key: "BulkUtilityBill.supplier -> Supplier", reason: "stored, utility -> stock: as UtilityCompany.supplier" },
  { key: "SaleProduct.baseUnit -> UnitOfMeasure", reason: "stored, shop -> stock: shop products share stock units of measure; line -> Shared Capability unsettled" },
  { key: "SaleProduct.buyingUnit -> UnitOfMeasure", reason: "stored, shop -> stock: as SaleProduct.baseUnit" },
  { key: "SaleProductStockReceipt.stockBatchId -> StockBatch", reason: "implied, shop -> stock: shop stock is held in stock batches; line -> Shared Capability unsettled" },
];
