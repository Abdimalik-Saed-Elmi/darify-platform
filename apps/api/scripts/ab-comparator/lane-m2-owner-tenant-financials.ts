/*
 * M2 lane `m2-owner-tenant-financials` (ticket 48) - THE 11 READ ROUTES OF tenant/invoices,
 * tenant/payments, property-owner/owner-invoices, property-owner/owner-invoice-payments,
 * property-owner/financials, property-owner/pdf-context AND manager/financials.
 *
 *   /api/v1/tenant/invoices                                   /api/v1/property-owner/owner-invoices
 *   /api/v1/tenant/invoices/:invoiceId                        /api/v1/property-owner/owner-invoices/:ownerInvoiceId
 *   /api/v1/tenant/invoices/:invoiceId/waafi-status/:referenceId
 *   /api/v1/tenant/payments                                   /api/v1/property-owner/owner-invoice-payments
 *   /api/v1/manager/financials                                /api/v1/property-owner/owner-invoice-payments/:paymentId
 *                                                             /api/v1/property-owner/financials
 *                                                             /api/v1/property-owner/pdf-context
 *
 * THE PLAN IS BUILT FROM THE MongoDB SIDE'S OWN ROWS: every TENANT login named by a non-deleted Tenant
 * row (the m2-leases rule), every PROPERTY_OWNER login, every MANAGER login with the Buildings his own
 * StaffAssignments give him (the m2-core-manager rule), and, per principal, every Invoice, WaafiPay
 * transaction, OwnerInvoice and OwnerInvoicePayment that is his - plus one that is NOT his (the scope
 * refusal) and one id no row has (the not-found answer). No row is manufactured.
 */
import type { Lane, LogicalRequest, Principal } from "./lanes";
import { MONEY_POINTERS } from "./normalisation";
import { OWNER_TENANT_FINANCIALS_MONEY_POINTERS, OWNER_TENANT_FINANCIALS_RULES } from "./rules-m2-owner-tenant-financials";

const id = (v: unknown) => String(v);
const NO_SUCH_ID = "000000000000000000000000";
const NO_SUCH_REFERENCE = "no-such-waafi-reference";

export const m2OwnerTenantFinancials: Lane = {
  name: "m2-owner-tenant-financials",
  // EXACTLY scripts/m2/model-set-owner-tenant-financials.txt, in its order: every model loaded is counted on both sides.
  fixtureModels: [
    "Company",
    "CompanyPdfSettings",
    "CompanyWaafiPaySettings",
    "Supplier",
    "UtilityCompany",
    "User",
    "Person",
    "UnitType",
    "Building",
    "PmBuildingAttachment",
    "Unit",
    "StaffAssignment",
    "Ownership",
    "Tenant",
    "Lease",
    "LeaseTenant",
    "RentSchedule",
    "Account",
    "PaymentMethod",
    "Invoice",
    "UtilityCharge",
    "UtilityCustomer",
    "UtilityBill",
    "FinancialPayment",
    "WaafiPayTransaction",
    "OwnerInvoice",
    "OwnerInvoiceLine",
    "OwnerInvoicePayment",
    "OwnerLedgerTransaction",
    "MaintenanceRequest",
    "ExpenseCategory",
    "Expense",
  ],
  mongoCollections: {
    CompanyWaafiPaySettings: "company_waafipay_settings",
    Person: "core_persons",
    PmBuildingAttachment: "pm_building_attachments",
    WaafiPayTransaction: "waafipay_transactions",
  },
  rules: OWNER_TENANT_FINANCIALS_RULES,
  moneyPointers: { ...MONEY_POINTERS, ...OWNER_TENANT_FINANCIALS_MONEY_POINTERS },
  plan: async (ctx) => {
    const out: LogicalRequest[] = [];
    const users = await ctx.db.collection("User").find({}).sort({ email: 1 }).toArray();
    const tenants = await ctx.db.collection("Tenant").find({}).sort({ _id: 1 }).toArray();
    const invoices = await ctx.db.collection("Invoice").find({}).sort({ _id: 1 }).toArray();
    const waafi = await ctx.db.collection("waafipay_transactions").find({}).sort({ _id: 1 }).toArray();
    const ownerInvoices = await ctx.db.collection("OwnerInvoice").find({}).sort({ _id: 1 }).toArray();
    const ownerPayments = await ctx.db.collection("OwnerInvoicePayment").find({}).sort({ _id: 1 }).toArray();
    const assignments = await ctx.db.collection("StaffAssignment").find({}).sort({ _id: 1 }).toArray();
    const add = (route: string, by: string, name: string, template: string, reason: string, as: Principal) =>
      out.push({ route, name: `${by}: ${name}`, template, reason, as });

    // ---- tenants: TenantPortal.Routes.ts's invoice and payment reads ----------------------------
    const tenantRowOf = (u: Record<string, unknown>) => tenants.find((t) => t.userId && id(t.userId) === id(u._id) && t.isDeleted !== true);
    const tenantLogins = users.filter((u) => u.role === "TENANT" && !u.isDeleted && tenantRowOf(u));
    if (!tenantLogins.length) throw new Error("m2-owner-tenant-financials: the fixture holds no TENANT user named by a Tenant row, so the tenant routes have no real principal");
    const T = "/api/v1/tenant";
    for (const u of tenantLogins) {
      const as: Principal = { userMongoId: id(u._id), role: "TENANT" };
      const by = `tenant ${String(u.email)}`;
      const t = tenantRowOf(u)!;
      const mine = invoices.filter((i) => id(i.tenantId) === id(t._id));
      const notMine = invoices.find((i) => id(i.tenantId) !== id(t._id));
      add(`${T}/invoices`, by, "my invoices", `${T}/invoices`, "MONEY: THE TENANT SCOPE - his non-deleted Invoices by dueDate desc, less those hidden after an owner handover, with waafiPayAvailable.", as);
      for (const i of mine)
        add(`${T}/invoices/:invoiceId`, by, `invoice ${id(i._id)}`, `${T}/invoices/{Invoice:${id(i._id)}}`, "MONEY: one invoice with its utility charges, payments and the chronological charge allocation (charges, collected).", as);
      if (notMine)
        add(`${T}/invoices/:invoiceId`, by, `another tenant's invoice ${id(notMine._id)}`, `${T}/invoices/{Invoice:${id(notMine._id)}}`, "THE SCOPE REFUSAL: an invoice that exists but is not his answers 404.", as);
      add(`${T}/invoices/:invoiceId`, by, "invoice that does not exist", `${T}/invoices/${NO_SUCH_ID}`, "The not-found answer.", as);
      add(`${T}/payments`, by, "my payments", `${T}/payments`, "MONEY: THE TENANT SCOPE - his FinancialPayments by createdAt desc with method, invoice and unit.", as);
      for (const w of waafi.filter((x) => id(x.tenantId) === id(t._id)))
        add(`${T}/invoices/:invoiceId/waafi-status/:referenceId`, by, `waafi ${String(w.referenceId)}`, `${T}/invoices/{Invoice:${id(w.invoiceId)}}/waafi-status/${encodeURIComponent(String(w.referenceId))}`, "MONEY: one WaafiPay transaction of his, presented for the client, with its invoice's balance/total/paid.", as);
      const firstInv = mine[0] ?? invoices[0];
      if (firstInv)
        add(`${T}/invoices/:invoiceId/waafi-status/:referenceId`, by, "waafi reference that does not exist", `${T}/invoices/{Invoice:${id(firstInv._id)}}/waafi-status/${NO_SUCH_REFERENCE}`, "The not-found answer for a reference no transaction has.", as);
    }
    const otherTenantsWaafi = waafi.filter((w) => !tenantLogins.some((u) => id(tenantRowOf(u)!._id) === id(w.tenantId)));
    if (otherTenantsWaafi.length && tenantLogins.length) {
      const u = tenantLogins[0];
      const w = otherTenantsWaafi[0];
      add(`${T}/invoices/:invoiceId/waafi-status/:referenceId`, `tenant ${String(u.email)}`, `another tenant's waafi ${String(w.referenceId)}`, `${T}/invoices/{Invoice:${id(w.invoiceId)}}/waafi-status/${encodeURIComponent(String(w.referenceId))}`, "THE SCOPE REFUSAL: a transaction that is not his answers 404.", { userMongoId: id(u._id), role: "TENANT" });
    }

    // ---- property owners: PropertyOwner.Routes.ts's invoice, payment, financials and pdf reads ---
    const owners = users.filter((u) => u.role === "PROPERTY_OWNER" && !u.isDeleted);
    if (!owners.length) throw new Error("m2-owner-tenant-financials: the fixture holds no PROPERTY_OWNER user, so the owner routes have no real principal");
    const P = "/api/v1/property-owner";
    for (const o of owners) {
      const as: Principal = { userMongoId: id(o._id), role: "PROPERTY_OWNER" };
      const by = `owner ${String(o.email)}`;
      const invs = ownerInvoices.filter((i) => id(i.ownerId) === id(o._id));
      const pays = ownerPayments.filter((p) => id(p.ownerId) === id(o._id));
      add(`${P}/owner-invoices`, by, "my owner invoices", `${P}/owner-invoices`, "MONEY: his Owner Invoices by periodStart desc, invoiceNumber desc, with isOverdue against the frozen clock and meta.outstanding.", as);
      add(`${P}/owner-invoices`, by, "my owner invoices page 2 limit 2", `${P}/owner-invoices?page=2&limit=2`, "Paging, translated by the database.", as);
      for (const i of invs)
        add(`${P}/owner-invoices/:ownerInvoiceId`, by, `owner invoice ${id(i._id)}`, `${P}/owner-invoices/{OwnerInvoice:${id(i._id)}}`, "MONEY: one Owner Invoice with its lines, payments and the owner's ledger balance.", as);
      const notMineInv = ownerInvoices.find((i) => id(i.ownerId) !== id(o._id));
      if (notMineInv)
        add(`${P}/owner-invoices/:ownerInvoiceId`, by, `another owner's invoice ${id(notMineInv._id)}`, `${P}/owner-invoices/{OwnerInvoice:${id(notMineInv._id)}}`, "THE SCOPE REFUSAL.", as);
      add(`${P}/owner-invoices/:ownerInvoiceId`, by, "owner invoice that does not exist", `${P}/owner-invoices/${NO_SUCH_ID}`, "The not-found answer.", as);
      add(`${P}/owner-invoice-payments`, by, "my owner invoice payments", `${P}/owner-invoice-payments`, "MONEY: his Owner Invoice Payments by paidAt desc, createdAt desc.", as);
      for (const p of pays)
        add(`${P}/owner-invoice-payments/:paymentId`, by, `owner payment ${id(p._id)}`, `${P}/owner-invoice-payments/{OwnerInvoicePayment:${id(p._id)}}`, "MONEY: one Owner Invoice Payment with account, method, recorder and invoice.", as);
      const notMinePay = ownerPayments.find((p) => id(p.ownerId) !== id(o._id));
      if (notMinePay)
        add(`${P}/owner-invoice-payments/:paymentId`, by, `another owner's payment ${id(notMinePay._id)}`, `${P}/owner-invoice-payments/{OwnerInvoicePayment:${id(notMinePay._id)}}`, "THE SCOPE REFUSAL.", as);
      add(`${P}/owner-invoice-payments/:paymentId`, by, "owner payment that does not exist", `${P}/owner-invoice-payments/${NO_SUCH_ID}`, "The not-found answer.", as);
      add(`${P}/financials`, by, "my financials", `${P}/financials`, "MONEY: the owner's units' collected rent (charge splits), outstanding and overdue schedules.", as);
      add(`${P}/pdf-context`, by, "pdf context", `${P}/pdf-context`, "A VERBATIM-RECORD READ: the Company's effective PDF branding exactly as stored.", as);
    }

    // ---- managers: Manager.Routes.ts:66, each with his own Buildings ----------------------------
    const managers = users.filter((u) => u.role === "MANAGER" && !u.isDeleted);
    if (!managers.length) throw new Error("m2-owner-tenant-financials: the fixture holds no MANAGER user, so /manager/financials has no real principal");
    const M = "/api/v1/manager/financials";
    for (const m of managers) {
      const mine = assignments
        .filter((a) => id(a.userId) === id(m._id) && a.isActive !== false && a.isDeleted !== true)
        .map((a) => id(a.buildingId));
      const as: Principal = { userMongoId: id(m._id), role: "MANAGER", buildingMongoIds: mine };
      const by = `manager ${String(m.email)} (${mine.length} building(s))`;
      add(M, by, "financials, all time", M, "MONEY: the dashboard financials scoped to his buildings, no period.", as);
      add(M, by, "financials periodMode=all", `${M}?periodMode=all`, "MONEY: the rent-collection period resolver, all time.", as);
      add(M, by, "financials month 2026-11", `${M}?periodMode=month&month=2026-11`, "MONEY: one month in the Company's time zone.", as);
      add(M, by, "financials year 2026", `${M}?periodMode=year&year=2026`, "MONEY: one year in the Company's time zone.", as);
      add(M, by, "financials from 2026-01-01 to 2026-06-30", `${M}?from=2026-01-01&to=2026-06-30`, "MONEY: an explicit range through resolveReportDateRange.", as);
    }
    return out;
  },
};
