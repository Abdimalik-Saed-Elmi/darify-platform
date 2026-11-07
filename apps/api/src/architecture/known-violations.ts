import type { AllowlistEntry } from "./schema-check";

/**
 * Known cross-area links in `schema.prisma` that exist today (ADR-011). This
 * list may only shrink: the architecture test fails on a link not listed here,
 * and on an entry whose link no longer exists, so fixing one forces its line
 * to be deleted (ADR-041(l)).
 *
 * Key: `Model.field -> TargetModel`. "stored" links are relation fields with
 * `fields:`; "implied" ones are `@db.ObjectId` scalars named after a model
 * with no declared relation (ADR-041(j)).
 *
 * `basis` names what the entry rests on and what removes it.
 *
 * Removed by ADR-041 (round 2, Q9):
 * - (d) Modules, utility and shop may read stock and hr: Expense.supplier,
 *   UtilityCompany.supplier, BulkUtilityBill.supplier, SaleProduct.baseUnit,
 *   SaleProduct.buyingUnit, SaleProductStockReceipt.stockBatchId.
 * - (g) JournalLine.supplierId is a declared opaque reference
 *   (opaque-references.ts), not a link.
 */
export const KNOWN_SCHEMA_VIOLATIONS: readonly AllowlistEntry[] = [
  // ----- kernel split residue (KERNEL-SPLIT-design.md §3, §5). Named by key in the design.
  // Not machinery: each is core holding a login (User) where it will hold a Person. Removed by
  // the owner-identity move (design §3) and the login link reversal; none may be added to.
  { key: "Ownership.owner -> User", reason: "stored, core -> platform: the Owner is still a login (ADR-003); step 6 added personId beside it", basis: "Kernel split residue K-S1 (design §3.1): readers repointed to Person (ADR-026), then the relation is dropped; ownerId stays as an opaque login id" },
  { key: "Document.uploadedBy -> User", reason: "stored, core -> platform: who uploaded the file, a staff login with no Person", basis: "Kernel split residue K-S2 (design §3.2): the relation is dropped and uploadedById becomes an opaque actor id like createdById; one nested connect write to rewrite" },
  { key: "Person.userId -> User", reason: "implied, core -> platform: the login a Person signs in with (ADR-003)", basis: "Kernel split residue K-S3 (design §3.3): the link is reversed to User.personId (platform -> core, allowed), with the partial unique index moved; not in round 5's count" },
  // platform reads nothing (ADR-019)
  { key: "Company.currentPlan -> SubscriptionPlan", reason: "stored, platform -> billing: Company caches its current plan; ADR-019 says platform reads nothing", basis: "ADR-019; ADR-041(b): Entitlements (platform) become the access source in step 12, but no Phase 0 step drops this cached plan link" },
  { key: "Company.currentMembership -> CompanyMembership", reason: "stored, platform -> billing: Company caches its current membership; ADR-019", basis: "ADR-019; ADR-041(b): as Company.currentPlan; no Phase 0 step drops it" },
  { key: "User.utilityCompany -> UtilityCompany", reason: "stored, platform -> utility: Utility Provider portal logins hang off User; ADR-019, ADR-011", basis: "ADR-041(f): moves in Phase 1" },
  { key: "User.utilityCompanyIds -> UtilityCompany", reason: "implied, platform -> utility: id list of Utility Providers a User may act for; ADR-019, ADR-011", basis: "ADR-041(f): moves in Phase 1" },

  // core reads only platform (ADR-014)
  { key: "Document.tenant -> Tenant", reason: "stored, core -> pm: becomes a Person link in step 10 (ADR-014)", basis: "ADR-014: removed in step 10" },
  { key: "Document.lease -> Lease", reason: "stored, core -> pm: moves to pm attachment rows in step 10 (ADR-014)", basis: "ADR-014: removed in step 10" },

  // books depends on no module (ADR-009)
  { key: "WaafiPayTransaction.invoice -> Invoice", reason: "stored, books -> pm: payment-rail row points at the rent Invoice; ADR-009 wants an opaque source reference", basis: "ADR-009; ADR-041(h) inversion (books stops depending on module Source Documents) before Phase 2; no Phase 0 step" },
  { key: "WaafiPayTransaction.tenant -> Tenant", reason: "stored, books -> pm: payment-rail row points at the Tenant; ADR-009", basis: "ADR-009; ADR-041(h) inversion before Phase 2; no Phase 0 step" },
  { key: "WaafiPayTransaction.financialPaymentId -> FinancialPayment", reason: "implied, books -> pm: payment-rail row points at the pm Payment; ADR-009", basis: "ADR-009; ADR-041(h) inversion before Phase 2; no Phase 0 step" },

  // existing lines referencing pm (ADR-011)
  { key: "UtilityCustomer.tenant -> Tenant", reason: "stored, utility -> pm: ADR-011 known violation", basis: "ADR-011: line -> Module not decided (restrictive reading); no step scheduled" },
  { key: "UtilityBill.tenant -> Tenant", reason: "stored, utility -> pm: ADR-011 known violation", basis: "ADR-011: line -> Module not decided (restrictive reading); no step scheduled" },
  { key: "PosSale.tenant -> Tenant", reason: "stored, shop -> pm: sale on a Tenant's shop account; ADR-011 known violation", basis: "ADR-011: line -> Module not decided (restrictive reading); no step scheduled" },
  { key: "PosTenantPayment.tenant -> Tenant", reason: "stored, shop -> pm: Tenant settling a shop account; ADR-011 known violation", basis: "ADR-011: line -> Module not decided (restrictive reading); no step scheduled" },
  { key: "InventoryUsage.maintenanceRequest -> MaintenanceRequest", reason: "stored, stock -> pm: supplies used on a maintenance job; ADR-011 known violation", basis: "ADR-011; ADR-041(d): stock may not read Modules; no step scheduled (maintenance placement is a Phase 2 question, ADR-019)" },
  { key: "InventoryUsage.ownerLedgerTransactionId -> OwnerLedgerTransaction", reason: "implied, stock -> pm: supply cost charged to the Owner ledger; ADR-011 known violation", basis: "ADR-011; ADR-041(d): stock may not read Modules; no step scheduled" },
  { key: "SupplierBill.category -> ExpenseCategory", reason: "stored, stock -> pm: expense categories sit in pm provisionally (ADR-019); ADR-011", basis: "ADR-019 (provisional), ADR-041(d): stock may not read Modules; Phase 2 decides the expense home" },

  // directions no decision settles (most restrictive rule applied)
  { key: "UtilityCharge.utilityCompanyId -> UtilityCompany", reason: "implied, pm -> utility: in-house Utility Charge names its in-house Utility Provider; module -> line unsettled", basis: "ADR-011: Module -> line not decided (restrictive reading); no step scheduled" },
];
