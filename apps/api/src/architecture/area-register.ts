import type { Area } from "./areas";

/**
 * The area register (Phase 0 plan step 2; ADR-019, ADR-021).
 *
 * Every Prisma model in `prisma/schema.prisma` appears here exactly once, with
 * the area that owns it and the MongoDB collection it is stored in. Existing
 * collections keep their names in Phase 0 (ADR-021); only NEW collections take
 * the `<area>_` prefix. The architecture test fails when this list and the
 * schema disagree in either direction, or when a collection name differs.
 *
 * `basis` says why the model is here: an ADR, or "judgement" where no ADR
 * names the model and the placement was inferred and needs review.
 * `provisional` marks placements an ADR itself calls provisional.
 */
export interface AreaRegisterEntry {
  model: string;
  area: Area;
  collection: string;
  basis: string;
  provisional?: true;
  note?: string;
}

const e = (model: string, area: Area, basis: string, extra: { collection?: string; provisional?: true; note?: string } = {}): AreaRegisterEntry => ({
  model,
  area,
  collection: extra.collection ?? model,
  basis,
  ...(extra.provisional ? { provisional: true as const } : {}),
  ...(extra.note ? { note: extra.note } : {}),
});

export const AREA_REGISTER: readonly AreaRegisterEntry[] = [
  // ---------------------------------------------------------------- core
  e("Building", "core", "CONTEXT.md; mandate core list"),
  e("Unit", "core", "CONTEXT.md; ADR-005", { note: "Rental fields and the Occupancy cache (status) left for pm in step 9 (ADR-005, RentalProfile); their Unit columns are an ADR-018 mirror until step 13 drops them." }),
  e("UnitType", "core", "ADR-019 (unit-type catalogue is core)", { note: "serviceChargeRate goes to pm (ADR-005, ADR-019)." }),
  e("Facility", "core", "ADR-005; CONTEXT.md"),
  e("Ownership", "core", "ADR-004", { note: "occupancyType is an Occupancy cache that moves to pm (ADR-005)." }),
  e("Document", "core", "ADR-014", { note: "tenantId/leaseId are pm links, moved out in step 10 (ADR-014)." }),
  e("Property", "core", "ADR-006; CONTEXT.md; mandate core list", { collection: "core_properties", note: "Phase 0 step 3: one per Building (1:1)." }),
  e("Address", "core", "ADR-029; CONTEXT.md; mandate section 6", { collection: "core_addresses", note: "Phase 0 step 4: one per Building; old Building fields drop in step 13." }),
  e("Person", "core", "ADR-003 (Person is core identity); CONTEXT.md", { collection: "core_persons" }),
  e("UnitEvent", "core", "ADR-012 (Unit History is a core timeline; source record refs opaque)", { collection: "core_unit_events" }),

  // ------------------------------------------------------------ platform
  e("Company", "platform", "ADR-019"),
  e("CompanySettings", "platform", "ADR-019 (Company settings)", { note: "Content is mostly PM preferences (rent reminders, auto-invoice, billing period); see report." }),
  e("CompanyPdfSettings", "platform", "ADR-019 (branding)"),
  e("ImportRun", "platform", "item Z ticket 03: the spreadsheet engine is platform machinery (ADR-019); the row records an upload, not a record of any one area", { collection: "platform_import_runs", note: "Not a money row: no amount, and no balance is computed from it." }),
  e("User", "platform", "ADR-019"),
  e("AuditLog", "kernel", "ADR-019 (audit log; record refs opaque); kernel split: the audit writer is kernel machinery, so the model it writes is kernel (KERNEL-SPLIT-design.md)"),
  e("Notification", "platform", "ADR-019 (messaging)"),
  e("NotificationDelivery", "platform", "ADR-019 (messaging)"),
  e("CompanySmsSettings", "platform", "ADR-019 (messaging)"),
  e("CompanyWhatsAppSettings", "platform", "ADR-019 (messaging)"),
  e("PlatformIntegrationSettings", "platform", "ADR-019 (messaging machinery)"),
  e("PlatformEmailTemplate", "platform", "ADR-019 (messaging)", { collection: "platform_email_templates" }),
  e("EmailTemplate", "platform", "ADR-019 (messaging)", { collection: "email_templates" }),
  e("SmsBatch", "platform", "ADR-019 (messaging)"),
  e("SmsMessage", "platform", "ADR-019 (messaging)"),
  e("OutboundMessage", "platform", "ADR-019 (messaging)"),
  e("ScheduledDemoMessage", "platform", "ADR-019 (messaging)", { note: "Marked 'TEMP - remove later' in the schema." }),

  // ------------------------------------------------------------------ pm
  e("Tenant", "pm", "CONTEXT.md (Tenant is a PM role); ADR-011"),
  e("Lease", "pm", "CONTEXT.md; ADR-011"),
  e("RentalProfile", "pm", "ADR-005 (Phase 0 step 9): the Unit rents, the Occupancy cache and the Management Charge override leave core", {
    collection: "pm_rental_profiles",
    note: "1:1 with Unit on a plain unitId (no relation). The same columns stay on Unit as a read-only ADR-018 mirror until step 13 drops them.",
  }),
  e("LeaseTenant", "pm", "CONTEXT.md (Lease parties)"),
  e("RentSchedule", "pm", "CONTEXT.md (rent)"),
  e("Invoice", "pm", "ADR-009 (rent Invoice stays in pm)"),
  e("InvoiceReminder", "pm", "ADR-009 (reminders on the rent Invoice)"),
  e("UtilityCharge", "pm", "judgement: in-house Utility Charges billed to Tenants on the rent Invoice (CONTEXT.md, Utility Provider entry)"),
  e("FinancialPayment", "pm", "judgement: a Payment against a rent Invoice is a pm Source Document (CONTEXT.md, ADR-009)"),
  e("UnitFeeSettings", "pm", "ADR-023 (moves under the Management Mandate)", { note: "Phase 0 step 8: one row per Mandate (mandateId); unitId no longer unique." }),
  e("ManagementMandate", "pm", "ADR-007, ADR-023, ADR-025, ADR-046; plan step 8", { collection: "pm_management_mandates", note: "Phase 0 step 8: one open Mandate per live Unit; UnitFeeSettings hangs under it." }),
  e("OwnerLedgerTransaction", "pm", "judgement: the Owner statement ledger of rent collected and paid out for managed Units"),
  e("OwnerInvoice", "pm", "ADR-002 (Management Charge billing)"),
  e("OwnerInvoiceLine", "pm", "ADR-002"),
  e("OwnerInvoicePayment", "pm", "ADR-002"),
  e("StaffAssignment", "pm", "ADR-041(a): stays in pm until step 11 backfills it into Role Assignments (ADR-015)", {
    note: "The generalised RoleAssignment is reserved for platform (RESERVED_PLACEMENTS below).",
  }),
  e("MaintenanceRequest", "pm", "ADR-019", { provisional: true, note: "Phase 2 decides shared work-order core vs assoc-owned." }),
  e("Expense", "pm", "ADR-019", { provisional: true, note: "Phase 2 decides shared expense core vs assoc-owned." }),
  e("ExpenseCategory", "pm", "ADR-019 (part of expenses)", { provisional: true, note: "Also used by stock SupplierBill." }),
  // --------------------------------------------------------- assoc, sales
  // Their rules exist in areas.ts (ADR-041(c)). New collections take the
  // area prefix (ADR-021).
  // ----- brief 8 section B -----
  e("Association", "assoc", "ADR-041(c); CONTEXT.md (Association); brief 8 B", { collection: "assoc_associations" }),
  e("AssocUnit", "assoc", "ADR-041(c); role-object pattern: assoc's role table on core Unit (brief 8 B)", { collection: "assoc_units" }),
  e("ParticipationQuota", "assoc", "ADR-042 (Participation Quota arrives with Associations); ADR-004 basis points", { collection: "assoc_quotas" }),
  // ----- end brief 8 section B -----
  // ----- brief 8 section D -----
  e("LevyPayment", "assoc", "brief 8 D: a payment to an association, applied to levies oldest due first", { collection: "assoc_levy_payments" }),
  e("LevyAllocation", "assoc", "brief 8 D: one numbered step of a levy payment's application", { collection: "assoc_levy_allocations" }),
  // ----- brief 8 section G -----
  e("Deal", "sales", "brief 8 G (contracts §3): the sale Deal pipeline", { collection: "sales_deals" }),
  e("DealEvent", "sales", "brief 8 G (contracts §3): append-only Deal transitions", { collection: "sales_deal_events" }),
  e("DealDocument", "sales", "ADR-014 (a module attaches core Documents by its own link rows); brief 8 G", { collection: "sales_deal_documents" }),
  // ----- end brief 8 section G -----
  // ----- brief 8 section H -----
  e("TitleChain", "sales", "Brief 8 H; ADR-006 (the title chain attaches to Property and Units)", { collection: "sales_title_chains" }),
  e("TitleLink", "sales", "Brief 8 H (owners in sequence are core Persons, ADR-003)", { collection: "sales_title_links" }),
  e("TitleEvidence", "sales", "Brief 8 H; ADR-014 (a module's own attachment row to a core Document)", { collection: "sales_title_evidence" }),
  e("DoubleSaleHold", "sales", "Brief 8 H (double-sale detection)", { collection: "sales_title_holds" }),

  // --------------------------------------------------------------- books
  e("LedgerAccount", "books", "ADR-009 (ledger)"),
  e("JournalEntry", "books", "ADR-009 (ledger)"),
  e("JournalLine", "books", "ADR-009 (ledger; sourceModule/sourceId opaque)"),
  e("BooksSettings", "books", "ADR-009"),
  e("Account", "books", "ADR-009 (money Accounts: cash, bank, wallet)"),
  e("AccountTransaction", "books", "ADR-009 (money Accounts)"),
  e("BankDeposit", "books", "ADR-009 (money Accounts)"),
  e("PaymentMethod", "books", "ADR-009 (payment rails)"),
  e("CompanyWaafiPaySettings", "books", "ADR-009 (payment rails: WaafiPay)", { collection: "company_waafipay_settings" }),
  e("WaafiPayTransaction", "books", "ADR-009 (payment rails: WaafiPay)", { collection: "waafipay_transactions" }),
  e("PostingFailure", "books", "Tier 2 M4: append-only alarm rows for failed books postings (TIER-2-deltas.md)"),
  e(
    "BooksRepostGuard",
    "books",
    "the owner's ruling D (14 November 2026): one document per Company, claimed by every transaction of the Supplier-utility re-post so two processes cannot both commit. The same shape as pm's UnitLettingGuard; books, because the re-post is the books' own",
    { collection: "books_repost_guards" },
  ),
  e(
    "AlarmSeen",
    "books",
    "the owner's ruling B (14 November 2026): the seen-mark on an alarm row. books, because the Company's alarm it marks is a PostingFailure, which is books; the platform's PROCESS_FAULT row it also marks is an AuditLog, and the kernel is readable from every area. alarmId is opaque — one field, two stores — and is declared in opaque-references.ts",
    { collection: "books_alarm_seen" },
  ),
  e("DocumentNumberCounter", "books", "Tier 2 M2/M3: per-Company document sequences; module-neutral so any Module may number its Source Documents (brief 8)"),
  e("WaafiPayWebhookEvent", "books", "ADR-009 (payment rails: WaafiPay)", { collection: "waafipay_webhook_events" }),

  e(
    "UserInvitation",
    "platform",
    "phase 6 (the owner, 15 November 2026; R10-F16): the invitation by which a new login sets its own password, so a password is never e-mailed. platform, because it is about a login and a Company's onboarding, not about any Module's records. userId and createdById are opaque ids",
    { collection: "platform_user_invitations" },
  ),

  // ------------------------------------------------------------- billing
  e("SubscriptionPlan", "billing", "ADR-009 (billing = platform subscriptions); ADR-041(b) (the plan catalogue stays in billing)"),
  e("SubscriptionFeatureDefinition", "billing", "ADR-009; ADR-041(b) (plan catalogue)"),
  e("SubscriptionPlanFeature", "billing", "ADR-009; ADR-041(b) (plan catalogue)"),
  // Item 2 of the platform build (the owner, PLATFORM.md section 3): one priced snapshot of a
  // plan, so that changing a price does not change what an existing company pays.
  e("SubscriptionPlanVersion", "billing", "ADR-009; ADR-041(b) (the plan catalogue, versioned)"),
  // Item 3 of the platform build (the owner, PLATFORM.md section 2): what we gave one company on
  // top of its plan - a discount or extra buildings - as a record with a reason and a date.
  e("CompanyOverride", "billing", "ADR-009 (billing = platform subscriptions); the owner, PLATFORM.md section 2"),
  e("CompanyMembership", "billing", "ADR-009"),
  e("PlatformPayment", "billing", "ADR-009"),
  e("PromoCode", "billing", "ADR-009"),
  e("PromoCodeUsage", "billing", "ADR-009"),
  e("PlatformWaafiPayTransaction", "billing", "judgement: WaafiPay used for Sukaan's own subscription payments, not a Company's Book (ADR-009)", {
    collection: "platform_waafipay_transactions",
  }),

  // ------------------------------------------------------------- utility
  e("UtilityCompany", "utility", "ADR-011 (Utility Provider portal)"),
  e("UtilityCustomer", "utility", "ADR-011"),
  e("UtilityBill", "utility", "ADR-011"),
  e("UtilityCompanyPdfSettings", "utility", "ADR-011"),
  e("UtilityCompanySmsSettings", "utility", "ADR-011"),
  e("UtilityCompanyWhatsAppSettings", "utility", "ADR-011"),
  e("UtilityCompanyIntegrationSettings", "utility", "ADR-011"),
  e("BulkUtilityBill", "utility", "judgement: the Supplier's bill to an in-house Utility Provider (linked to UtilityCompany)", {
    note: "Could equally be stock (a supplier bill); see report.",
  }),
  e("BulkUtilityBillPayment", "utility", "judgement: follows BulkUtilityBill"),

  // ---------------------------------------------------------------- shop
  e("SaleProductCategory", "shop", "ADR-011 (sale products)"),
  e("SaleProduct", "shop", "ADR-011"),
  e("SaleProductStockReceipt", "shop", "ADR-011 (sale products)"),
  e("PosSale", "shop", "ADR-011 (POS)"),
  e("PosSaleLineItem", "shop", "ADR-011 (POS)"),
  e("PosSaleCounter", "shop", "ADR-011 (POS)"),
  e("PosTenantPayment", "shop", "ADR-011 (POS; a Tenant settling a shop account)"),

  // --------------------------------------------------------------- stock
  e("InventoryCategory", "stock", "ADR-011 (inventory)"),
  e("InventoryItem", "stock", "ADR-011"),
  e("InventoryStockReceipt", "stock", "ADR-011"),
  e("InventoryUsage", "stock", "ADR-011"),
  e("UnitOfMeasure", "stock", "ADR-011 (shared by inventory and sale products)"),
  e("StockBatch", "stock", "ADR-011"),
  e("StockBatchDraw", "stock", "ADR-011"),
  e("StockAdjustment", "stock", "ADR-011"),
  e("Supplier", "stock", "ADR-011 (suppliers)"),
  e("SupplierBill", "stock", "ADR-011 (supplier bills)"),
  e("SupplierPayment", "stock", "ADR-011 (supplier bills)"),

  // --------------------------------------------------------------- assoc
  // ----- brief 8 section E -----
  e("AssocReconciliation", "assoc", "ADR-001 / ADR-045 control 4; brief 8 contract section 3", { collection: "assoc_reconciliations" }),

  // ------------------------------------------------------------------ hr
  e("Designation", "hr", "ADR-011 (employees)"),
  e("Employee", "hr", "ADR-011"),
  e("Allowance", "hr", "ADR-011 (payroll)"),
  e("Deduction", "hr", "ADR-011 (payroll)"),
  e("SalaryStructure", "hr", "ADR-011"),
  e("SalaryStructureAllowance", "hr", "ADR-011"),
  e("SalaryStructureDeduction", "hr", "ADR-011"),
  e("SalaryAdvance", "hr", "ADR-011"),
  e("Payroll", "hr", "ADR-011"),
  e("PayrollLine", "hr", "ADR-011"),
  e("Payslip", "hr", "ADR-011"),

  // ----- brief 14 D -----
  e("Reservation", "pm", "round 10 R10-D1 (a): a PM reservation of a Unit for a prospective tenant (a core Person, D4), by pattern of the sales Deal, not by import", {
    collection: "pm_reservations",
    note: "Holds the Unit from holdFrom to holdUntil (D2, D3 (b), R10-R1); the holding deposit is a books liability (D5). Brief 15 C: converted onto the reserving Person's Lease (R10-R4, R5) or forfeited to the owners' pooled liability (R10-R6).",
  }),
  e("ReservationEvent", "pm", "round 10 R10-D1 (a): append-only Reservation transitions, as sales_deal_events", { collection: "pm_reservation_events" }),
  // brief 15 C
  e("UnitLettingGuard", "pm", "round 10 R10-R3 (a): one document per Unit that every letting or holding transaction writes, so a reservation and a lease on one Unit cannot both commit", { collection: "pm_unit_letting_guards" }),
  // ----- end brief 14 D -----
  e(
    "ReservationLink",
    "pm",
    "the owner, 18 November 2026, 15:25 section 1: a named-link reservation offer, sent to a core Person for a core Unit. pm, because it is the beginning of a letting, beside Reservation. By pattern of platform's UserInvitation, not by import",
    {
      collection: "pm_reservation_links",
      note: "No payment on it and it reserves nothing: the first deposit recorded wins and the expiry is the release. Only the SHA-256 of the token is stored. usedReservationId points at pm's own Reservation; createdById is an opaque login id.",
    },
  ),

  // ----- brief 8 section F -----
  e("RentalUnit", "pm", "brief 8 F; contracts section 3: the minimal pm role table (role-object pattern, CONTEXT.md Unit)", {
    collection: "pm_rental_units",
    note: "Period only. The rental fields move here in step 9 (ADR-005); no existing Unit has a row yet.",
  }),

  e("SalesInventoryItem", "sales", "brief 8 F; contracts section 3, renamed by amendment A1 (stock owns `InventoryItem`)", {
    collection: "sales_inventory_items",
    note: "The sales role table: a Unit in sales inventory over an effective-dated period, never deleted.",
  }),
  e("Listing", "sales", "brief 8 F; contracts section 3", { collection: "sales_listings" }),
  // ----- end brief 8 section F -----
  // ----- brief 8 section I -----
  // STUBS of sections F, B and G (BRIEF-8-contracts.md section 3, amendment A1). Integration keeps
  // the owners' entries; these name the same models, areas and collections.
  // ----- end brief 8 section I -----
  // ----- brief 8 section C -----
  // Section C's own models.
  e("AssocBudget", "assoc", "brief 8 §C: an association's budget per period", { collection: "assoc_budgets" }),
  e("LevyRun", "assoc", "brief 8 §C: one levy run per association per period (idempotency)", { collection: "assoc_levy_runs" }),
  e("Levy", "assoc", "ADR-009 (assoc Levies are assoc Source Documents); brief 8 §C", { collection: "assoc_levies" }),
  // ----- end brief 8 section C -----
  // ----- brief 9 SW -----
  // The Entitlement store, step 12 built early on a spike (SW-RD-1), in RESERVED_PLACEMENTS' area.
  e("Entitlement", "platform", "ADR-041(b), ADR-043: the Entitlement store, read on every request", { collection: "platform_entitlements" }),
  e("EntitlementChange", "platform", "ADR-043: the append-only Entitlement change log (actor, reason, payment ref)", { collection: "platform_entitlement_changes" }),
  e("UserModuleAccess", "platform", "ADR-027 (layer 2 belongs to the Company's administrator); Plan p.27 four layers", { collection: "platform_user_module_access" }),
  // ----- end brief 9 SW -----
  // ----- brief 9 AS -----
  e("AssocLevyExclusion", "assoc", "brief 9 AS, R6-B-1: a recorded, attributed exclusion of an unowned Unit from one period's levy run", { collection: "assoc_levy_exclusions" }),
  e("AssocBudgetMonth", "assoc", "brief 9 AS, A1 C-3: a budget's claim on each month it covers (no overlapping budgets)", { collection: "assoc_budget_months" }),
  e("LevyReopening", "assoc", "brief 9 AS, R6-D-1 addition: a levy reopened by a cancelled payment, with the date", { collection: "assoc_levy_reopenings" }),
  e("AssocReconciliationResolution", "assoc", "brief 9 AS, A2 E-10: the attributed resolution of a reconciliation MISMATCH", { collection: "assoc_reconciliation_resolutions" }),
  // ----- end brief 9 AS -----
  // ----- brief 11 S11 -----
  e("AssocBudgetCancellation", "assoc", "brief 11 S11, R7-AS-6: the append-only, attributed cancellation of a budget, releasing its month claims", { collection: "assoc_budget_cancellations" }),
  // ----- end brief 11 S11 -----
  // ----- brief 16 -----
  // Building-level attachments (BRIEF-16-contracts.md section 2). Each cites what its per-unit
  // sibling cites, or "judgement" where no ADR names it.
  e("PmBuildingAttachment", "pm", "judgement: Brief 16 item 4 (contract ruling D1): pm's dated attachment to a core Building, in the shape of the minimal pm role table RentalUnit (brief 8 F)", {
    collection: "pm_building_attachments",
    note: "Period only. No ADR names a building-level pm role (ADR-007 is the Mandate, per Unit). No existing Building has a row (ruling D2).",
  }),
  e("SalesBuildingAttachment", "sales", "judgement: Brief 16 item 4 (contract rulings D1, D4): sales's dated attachment to a core Building, in the shape of SalesInventoryItem (brief 8 F); ADR-010 for its money fields", {
    collection: "sales_building_attachments",
    note: "Cost and asking price are recorded facts; nothing is posted for them. The Units for sale stay in SalesInventoryItem.",
  }),
  e("AssocBuildingAttachment", "assoc", "ADR-041(c); judgement: Brief 16 item 4 (contract ruling D1): assoc's dated attachment to a core Building, in the shape of AssocUnit (brief 8 B); ADR-014 for the bylaws Document link", {
    collection: "assoc_building_attachments",
    note: "The member Units stay in AssocUnit.",
  }),
  e("AssocSharedPart", "assoc", "judgement: Brief 16 item 4: a shared part of the Building under one assoc building attachment, dated like a role row", { collection: "assoc_shared_parts" }),
  e("AssocCommitteeMember", "assoc", "judgement: Brief 16 item 4; ADR-003 (a committee member is a core Person): an office held over a term under one assoc building attachment", { collection: "assoc_committee_members" }),
  e("PmBuildingOwner", "pm", "judgement: the owner's ruling of 18 November 2026, 21:10 section 5 (BUILDINGS-AND-OWNERS section 10.2 and 10.4): who owns the Building in Property Management, dated because it is the only owner money is computed from; the shape of PmBuildingAttachment, whose attachment IS the owner's kind", {
    collection: "pm_building_owners",
    note: "The owner is a core Person. A change closes the open row and opens a new one (ADR-025's shape); nothing is edited or deleted. NOT the attachment's own period, because ending an attachment refuses while a letting is open and detaches every RentalUnit, and a building changes hands with its tenants in place. No money path reads it in this cycle: the PM owner re-key is item D.",
  }),
  // ----- end brief 16 -----
];

/**
 * Placements decided for models that do not exist yet (ADR-041(a), (b)).
 * When a model with one of these names appears in the schema, the register
 * must put it in the reserved area, or the build fails. A reservation is never
 * stale: it stays after the model arrives, so the placement cannot be moved
 * later without editing this list (and so recording a decision).
 */
export interface ReservedPlacement {
  model: string;
  area: Area;
  basis: string;
}

export const RESERVED_PLACEMENTS: readonly ReservedPlacement[] = [
  { model: "RoleAssignment", area: "platform", basis: "ADR-041(a), ADR-015: Role Assignments span Modules; built in step 11" },
  { model: "Entitlement", area: "platform", basis: "ADR-041(b): the Entitlement store is the access source every area reads; built in step 12" },
  { model: "EntitlementChange", area: "platform", basis: "ADR-041(b), Q10(b): the append-only Entitlement log; built in step 12" },
];

/**
 * Models that must hold no declared relation at all, because they describe
 * records of any area by opaque type and id (ADR-019).
 */
export const OPAQUE_REFERENCE_MODELS: readonly string[] = ["AuditLog"];
