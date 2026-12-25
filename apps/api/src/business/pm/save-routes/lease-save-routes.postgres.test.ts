/**
 * THE SAVE ROUTES OF LEASES, RENT SCHEDULES, RESERVATIONS AND OWNER LOGINS STILL ON EXPRESS, ON A REAL POSTGRESQL.
 *
 * What each case proves, and how, is in src/test-support/pg-save-routes.ts. Admin and manager mounts share their
 * handlers, so a case is written once and runs on both. The gate in it fails when a save route of this group, read from
 * scripts/m2/route-inventory.json, is neither a case here nor in `named`.
 *
 * Not covered: a discount is tested as an amount with a type; which other discounts the two lease saves should accept is
 * left to their own change.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (CI's gate job sets it; scripts/suite-shards.js registers
 * this file in POSTGRES_SUITES, so a skip fails the gate). It makes and drops its own schema in it.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { expect } from "vitest";
import { hexId } from "@/test-support/pg-race";
import type { ReadAsk, ReadRouteCase } from "@/test-support/pg-read-routes";
import { booked, changesOf, day, NOW, proveSaveRoutes, Upload, type Actor, type SaveRouteApp, type SaveRouteCase } from "@/test-support/pg-save-routes";

const C = hexId(0xc07); // Hamar Homes
const D = hexId(0xd07); // another Company
const P = hexId(0xe07); // a Company without Property Management
const staff = (n: number, name: string, role: string, companyId: string): Actor => ({ id: hexId(0xa000 + n), name, role, companyId, email: `${name.toLowerCase()}@example.test` });
const ADMIN = staff(1, "Ahmed", "ADMIN", C);
const MANAGER = staff(2, "Hassan", "MANAGER", C); // of HODAN
const OTHER_MANAGER = staff(3, "Yusuf", "MANAGER", C); // of BAKARA
const D_ADMIN = staff(4, "Farah", "ADMIN", D);
const D_MANAGER = staff(5, "Liban", "MANAGER", D);
const P_ADMIN = staff(9, "Idil", "ADMIN", P);
const P_MANAGER = staff(10, "Warsame", "MANAGER", P);
const OWNER = staff(6, "Nimco", "PROPERTY_OWNER", C);

const HODAN = hexId(0xb01);
const BAKARA = hexId(0xb02);
const D_BUILDING = hexId(0xb03);
const P_BUILDING = hexId(0xb04);
const UNIT = { let: hexId(0x1001), let2: hexId(0x1002), vacant: hexId(0x1003), ended: hexId(0x1004), held: hexId(0x1005), bakara: hexId(0x1006), foreign: hexId(0x1007) };
const TENANT = { amina: hexId(0x2001), bile: hexId(0x2002), cali: hexId(0x2003), hodo: hexId(0x2005), bakara: hexId(0x2006), foreign: hexId(0x2007), free: hexId(0x2008) };
const personOf = (tenant: string) => tenant.replace(/2(...)$/, "3$1");
const LEASE = { let: hexId(0x4001), let2: hexId(0x4002), ended: hexId(0x4003), archived: hexId(0x4004), held: hexId(0x4005), bakara: hexId(0x4006), foreign: hexId(0x4007) };
const primary = (lease: string) => lease.replace(/4(...)$/, "5$1");
const CO_TENANT = hexId(0x5101);
const SCHEDULE = { paid: hexId(0x6001), due: hexId(0x6002), due2: hexId(0x6003), foreign: hexId(0x6007) };
const INVOICE = { paid: hexId(0x7001), due: hexId(0x7002), held: hexId(0x7003) };
const PAYMENT = hexId(0x7101);
const CASH = { bank: hexId(0x8001), foreign: hexId(0x8007) };
const METHOD = hexId(0x8101);
const LINK = hexId(0x9001);
const LINK_TOKEN = "ab".repeat(32);
let reservation = "";
const HELD = { get reservationId() { return reservation; } }; // the app makes the id, in the seed

const db = async () => (await import("@/lib/prisma")).default;
const one = async (app: SaveRouteApp, table: string, id: string) => (await app.raw.$queryRawUnsafe<Array<{ r: Record<string, any> }>>(`SELECT to_jsonb(t) AS r FROM "${table}" t WHERE id = $1`, id))[0]?.r;

/**
 * Some reads list rows with no ORDER BY (a Building's Units, a Lease's tenants), so their order is the order on disk, which
 * the harness's DELETE and INSERT may change. After each restore the tables are laid out by id, so that order is always one.
 */
let raw: SaveRouteApp["raw"];
async function layOutById() {
  for (const t of ["building", "unit", "lease", "lease_tenant", "rent_schedule", "ownership"]) await raw.$executeRawUnsafe(`CLUSTER "${t}" USING "${t}_pkey"`);
}

async function seed(app: SaveRouteApp) {
  raw = app.raw;
  const add = (table: string, row: Record<string, unknown>) => app.insert(table, row);
  const at = { updated_at: day("2026-11-20") };
  // P does not hold Property Management: its Entitlement is suspended, so the pm write gate refuses its saves, its manager's as its admin's.
  await add("company", { id: P, name: "Kaaraan Homes", email: `${P}@example.test`, timezone: "Africa/Mogadishu", currency: "USD", is_active: true, ...at });
  await add("company_settings", { id: P, company_id: P, ...at });
  await add("platform_entitlements", { id: P, company_id: P, capability: "pm", source: "plan", status: "suspended", starts_on: day("2026-01-01"), ...at });
  for (const [id, name] of [[C, "Hamar Homes"], [D, "Banadir Homes"]]) {
    await add("company", { id, name, email: `${id}@example.test`, timezone: "Africa/Mogadishu", currency: "USD", is_active: true, ...at });
    await add("company_settings", { id, company_id: id, ...at });
    await add("books_settings", { id, company_id: id, books_start_date: day("2026-01-01"), ...at });
    await add("platform_entitlements", { id, company_id: id, capability: "pm", source: "plan", status: "active", starts_on: day("2026-01-01"), ...at });
  }
  for (const u of [ADMIN, MANAGER, OTHER_MANAGER, D_ADMIN, D_MANAGER, P_ADMIN, P_MANAGER, OWNER]) {
    await add("user", { id: u.id, company_id: u.companyId, email: u.email, name: u.name, role: u.role, is_active: true, ...at });
  }
  for (const [id, companyId, name, manager] of [[HODAN, C, "Hodan Towers", MANAGER], [BAKARA, C, "Bakara Plaza", OTHER_MANAGER], [D_BUILDING, D, "Lido House", D_MANAGER], [P_BUILDING, P, "Kaaraan Court", P_MANAGER]] as const) {
    await add("building", { id, company_id: companyId, name, ...at });
    await add("staff_assignment", { id, company_id: companyId, user_id: manager.id, building_id: id, role: "MANAGER", is_active: true, ...at });
  }
  for (const [key, id] of Object.entries(UNIT)) {
    const companyId = key === "foreign" ? D : C;
    const isLet = ["let", "let2", "bakara", "foreign"].includes(key);
    const status = isLet ? "OCCUPIED" : "AVAILABLE";
    await add("unit", { id, company_id: companyId, building_id: key === "foreign" ? D_BUILDING : key === "bakara" ? BAKARA : HODAN, unit_number: key, floor_number: 1, status, ...at });
    await add("pm_rental_profiles", { id, unit_id: id, company_id: companyId, status, ...at });
    await add("pm_unit_letting_guards", { id, company_id: companyId });
  }
  await add("core_persons", { id: hexId(0x3999), company_id: C, user_id: OWNER.id, kind: "INDIVIDUAL", origin: "RECORDED", name: OWNER.name, ...at });
  for (const unit of [UNIT.let, UNIT.let2]) {
    await add("ownership", { id: unit, company_id: C, unit_id: unit, owner_id: OWNER.id, person_id: hexId(0x3999), start_date: day("2025-01-01"), is_active: true, occupancy_type: "RENTAL", updated_at: day(unit === UNIT.let ? "2026-11-19" : "2026-11-18") });
  }
  for (const [name, id] of Object.entries(TENANT)) {
    const companyId = name === "foreign" ? D : C;
    await add("core_persons", { id: personOf(id), company_id: companyId, kind: "INDIVIDUAL", origin: "RECORDED", name, phone: "+252615550101", ...at });
    await add("tenant", { id, company_id: companyId, person_id: personOf(id), display_name: name, contact_phone: "+252615550101", is_active: true, ...at });
  }
  for (const [id, unit, tenant, status, extra] of [
    [LEASE.let, UNIT.let, TENANT.amina, "ACTIVE", { security_deposit: 500 }],
    [LEASE.let2, UNIT.let2, TENANT.cali, "ACTIVE", {}],
    [LEASE.ended, UNIT.ended, TENANT.cali, "TERMINATED", { termination_reason: "Moved", terminated_at: day("2026-06-30") }],
    [LEASE.archived, UNIT.ended, TENANT.cali, "EXPIRED", { is_archived: true }],
    [LEASE.held, UNIT.held, TENANT.hodo, "PENDING", { security_deposit: 150, start_date: day("2027-01-01"), end_date: day("2027-12-31") }],
    [LEASE.bakara, UNIT.bakara, TENANT.bakara, "ACTIVE", {}],
    [LEASE.foreign, UNIT.foreign, TENANT.foreign, "ACTIVE", {}],
  ] as const) {
    const companyId = id === LEASE.foreign ? D : C;
    await add("lease", { id, company_id: companyId, unit_id: unit, status, start_date: day("2026-01-01"), end_date: day("2026-12-31"), rent_amount: 400, billing_period_months: 1, currency: "USD", ...extra, updated_at: day(`2026-11-1${id.slice(-1)}`) }); // the list is sorted by it: no two alike
    await add("lease_tenant", { id: primary(id), company_id: companyId, lease_id: id, tenant_id: tenant, role: "PRIMARY", is_active: status !== "TERMINATED", ...at });
  }
  await add("lease_tenant", { id: CO_TENANT, company_id: C, lease_id: LEASE.let, tenant_id: TENANT.bile, role: "CO_TENANT", ...at });
  for (const [id, lease, month, paid] of [[SCHEDULE.paid, LEASE.let, "11", 400], [SCHEDULE.due, LEASE.let, "12", 0], [SCHEDULE.due2, LEASE.let2, "12", 0], [SCHEDULE.foreign, LEASE.foreign, "12", 0]] as const) {
    await add("rent_schedule", { id, company_id: lease === LEASE.foreign ? D : C, lease_id: lease, period_start_date: day(`2026-${month}-01`), period_end_date: day(`2026-${month}-30`), due_date: day(`2026-${month}-01`), expected_amount: 400, paid_amount: paid, status: paid ? "PAID" : "OVERDUE", ...at });
  }
  await add("account", { id: CASH.bank, company_id: C, name: "Main bank", type: "BANK", balance: 0, ...at });
  await add("account", { id: CASH.foreign, company_id: D, name: "Other bank", type: "BANK", balance: 0, ...at });
  await add("document_number_counter", { id: C, company_id: C, kind: "RECEIPT", period: "2026", last_number: 0, ...at });
  await add("payment_method", { id: METHOD, company_id: C, name: "Bank transfer", ...at });
  // November: rent 400 and the deposit 500, paid. December: rent 400, owed. And the deposit due on the held Unit's lease.
  for (const [id, lease, unit, tenant, rent, deposit, month] of [
    [INVOICE.paid, LEASE.let, UNIT.let, TENANT.amina, 400, 500, "2026-11"],
    [INVOICE.due, LEASE.let, UNIT.let, TENANT.amina, 400, 0, "2026-12"],
    [INVOICE.held, LEASE.held, UNIT.held, TENANT.hodo, 0, 150, "2027-01"],
  ] as const) {
    await add("invoice", {
      id, company_id: C, invoice_number: `T-${id.slice(-4)}`, lease_id: lease, unit_id: unit, tenant_id: tenant, building_id: HODAN, rent_amount: rent, security_deposit_amount: deposit, includes_security_deposit: deposit > 0,
      total_amount: rent + deposit, balance: rent + deposit, status: "PENDING", invoice_date: day("2026-11-01"), due_date: day(`${month}-05`), period_start_date: day(`${month}-01`), period_end_date: day(`${month}-28`), ...at,
    });
  }
  const prisma = await db();
  const { recordPaymentInBooks, syncInvoiceBooks } = await import("@/services/financial/rent-postings.service");
  const { postCashAndBank } = await import("@/services/financial/cash-and-bank-posting.service");
  await (await import("@/services/books/books.service")).ensureChartOfAccounts(prisma, C);
  await prisma.$transaction(async (tx) => {
    for (const invoiceId of Object.values(INVOICE)) await syncInvoiceBooks(tx, { companyId: C, invoiceId });
    const payment = await tx.financialPayment.create({
      data: { id: PAYMENT, companyId: C, invoiceId: INVOICE.paid, tenantId: TENANT.amina, unitId: UNIT.let, leaseId: LEASE.let, amount: 900, billedAmount: 900, allocatedRent: 400, allocatedDeposit: 500, receiptNumber: "T-1", paymentMonth: "2026-11", paidAt: day("2026-11-05"), accountId: CASH.bank, paymentMethodId: METHOD },
    });
    await postCashAndBank(tx, { companyId: C, entries: [{ accountId: CASH.bank, type: "CREDIT", amount: 900 }], referenceType: "PAYMENT", referenceId: PAYMENT });
    await recordPaymentInBooks(tx, { companyId: C, payment, allocation: { RENT: 400, SECURITY_DEPOSIT: 500, WATER: 0, ELECTRICITY: 0, WASTE: 0 } });
  });
  const { encryptSmsSecret } = await import("@/utils/sms-credentials-crypto");
  await add("company_sms_settings", { id: C, company_id: C, username: "hamar", api_password_encrypted: encryptSmsSecret("stand-in"), sender_id: "HAMAR", ...at });
  await add("pm_reservation_links", {
    id: LINK, company_id: C, unit_id: UNIT.vacant, person_id: personOf(TENANT.free), token_hash: createHash("sha256").update(LINK_TOKEN).digest("hex"), hold_from: day("2027-02-01"), hold_until: day("2027-02-10"), deposit_minor: 10_000, currency: "USD",
    sent_to: "+252615550101", channel: "SMS", expires_at: day("2027-01-31"), created_by_id: ADMIN.id,
  });
  const { createReservation } = await import("@/business/pm/reservation/reservation.service");
  reservation = (await createReservation({ companyId: C, byUserId: ADMIN.id, unitId: UNIT.held, personId: personOf(TENANT.hodo), holdFrom: "2027-01-01", holdUntil: "2027-01-15", depositMinor: 20_000, moneyAccountId: CASH.bank })).id;
}

const NO_PM = "the admin of a Company whose Property Management is suspended";
/** The pm write gate's own answer (src/platform/access/pm-write-gate.ts), on both mounts. */
const NO_PM_ADMIN = { who: NO_PM, actor: P_ADMIN, status: 403, error: "This needs the Property Management module." };
const NO_PM_MANAGER = { ...NO_PM_ADMIN, who: "the manager of a Company whose Property Management is suspended", actor: P_MANAGER };
const FOREIGN_ADMIN = "another Company's admin";
const FOREIGN_MANAGER = "another Company's manager";
const cases: SaveRouteCase[] = [
  {
    route: "PUT /leases/:leaseId",
    params: { leaseId: LEASE.let2 },
    body: { rentAmount: 450, notes: "New rent agreed" },
    status: 200,
    writes: { lease: "~1", rent_schedule: "~1", core_unit_events: "+1" },
    audit: { action: "UPDATE", entity_type: "LEASE", entity_id: LEASE.let2 },
    saved({ changes }) {
      expect(changes.lease.changed[0].after).toMatchObject({ id: LEASE.let2, rent_amount: 450, notes: "New rent agreed", status: "ACTIVE" });
      expect(changes.rent_schedule.changed[0].after).toMatchObject({ id: SCHEDULE.due2, expected_amount: 450, status: "OVERDUE" });
    },
    refuses: [
      { why: "a negative rent", body: { rentAmount: -1 }, status: 400, error: '{"rentAmount":["Too small: expected number to be >=0"]}' },
      { why: "another Company's lease", params: { leaseId: LEASE.foreign }, status: 404, error: "Lease not found" },
    ],
  },
  {
    route: "POST /leases/:leaseId/terminate",
    params: { leaseId: LEASE.let },
    body: {
      terminationDate: "2026-12-08", moveOutDate: "2026-12-08", terminationReason: "Moving abroad", depositDeductionUnpaidRent: 100, depositDeductionDamages: 50, depositDeductionCleaning: 25,
      refundStatus: "REFUNDED", refundAmount: 325, refundDate: "2026-12-09", refundAccountId: CASH.bank,
    },
    status: 200,
    money: true,
    writes: {
      lease: "~1", lease_tenant: "~2", rent_schedule: "~1", unit: "~1", ownership: "~1", pm_rental_profiles: "~1", core_unit_events: "+2", invoice: "~1", financial_payment: "+1", payment_method: "+1",
      document_number_counter: "~1", account: "~1", account_transaction: "+1", owner_ledger_transaction: "+2", journal_entry: "+3", journal_line: "+9",
    },
    audit: { action: "UPDATE", entity_type: "LEASE", entity_id: LEASE.let, description: "Lease terminated" },
    async saved({ changes, app }) {
      // Deposit 500: 100 pays December's rent, 50 damage is the Owner's, 25 cleaning the Company's, 325 is paid back.
      expect(changes.invoice.changed[0].after).toMatchObject({ id: INVOICE.due, paid_amount: 100, balance: 300, status: "PARTIALLY_PAID" });
      expect(changes.financial_payment.added[0]).toMatchObject({ amount: 100, from_security_deposit: true, invoice_id: INVOICE.due });
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.bank, type: "DEBIT", amount: 325 });
      expect(changes.owner_ledger_transaction.added.map((o) => [o.owner_id, o.type, o.amount]).sort()).toEqual([[OWNER.id, "DAMAGE_DEDUCTION", 50], [OWNER.id, "RENT_INCOME", 100]]);
      expect(await booked(app, changes)).toEqual({
        PAYMENT: ["OWNER_FUNDS_PAYABLE -100", "RENT_RECEIVABLE -100", "SECURITY_DEPOSITS_HELD 100", "UNCOLLECTED_OWNER_RENT 100"],
        DEPOSIT_SETTLEMENT: ["OTHER_INCOME -25", "OWNER_FUNDS_PAYABLE -50", "SECURITY_DEPOSITS_HELD 75"],
        SECURITY_DEPOSIT_REFUND: ["Cash & Bank -325", "SECURITY_DEPOSITS_HELD 325"],
      });
      expect(changes.unit.changed[0].after).toMatchObject({ id: UNIT.let, status: "AVAILABLE" });
      expect(changes.lease_tenant.changed.map((t) => t.after.is_active)).toEqual([false, false]);
      expect(changes.lease.changed[0].after).toMatchObject({ id: LEASE.let, status: "TERMINATED", termination_reason: "Moving abroad", refund_amount: 325, refund_status: "REFUNDED" });
    },
    refuses: [
      { why: "no reason", body: { terminationDate: "2026-12-08", moveOutDate: "2026-12-08" }, status: 400, error: '{"terminationReason":["Invalid input: expected string, received undefined"]}' },
      { why: "another Company's lease", params: { leaseId: LEASE.foreign }, status: 404, error: "Lease not found" },
    ],
  },
  {
    route: "POST /leases/:leaseId/documents",
    params: { leaseId: LEASE.let },
    body: new Upload({ documentType: "OTHER", name: "Signed lease" }, { field: "file", name: "lease.pdf", type: "application/pdf", bytes: Buffer.from("%PDF-1.4 signed lease") }),
    status: 200,
    writes: { document: "+1" },
    audit: { action: "CREATE", entity_type: "DOCUMENT" },
    saved({ changes, actor, app }) {
      const [doc] = changes.document.added;
      expect(doc).toMatchObject({ company_id: C, lease_id: LEASE.let, name: "Signed lease", file_name: "lease.pdf", type: "OTHER", status: "PENDING", uploaded_by_id: actor.id, file_size: 21 });
      expect(app.stored.map((s) => s.bytes.toString())).toEqual(["%PDF-1.4 signed lease"]);
      expect(doc.url).toContain(app.stored[0].path);
    },
    refuses: [
      { why: "no file", body: new Upload({ documentType: "OTHER" }), status: 400, error: "No document file uploaded" },
      { why: "a file that is not what it says", body: new Upload({}, { field: "file", name: "lease.pdf", type: "application/pdf", bytes: Buffer.from("\x89PNG\r\n\x1a\n....", "latin1") }), status: 400, error: "File content type (image/png) does not match declared type (application/pdf)" },
      { why: "another Company's lease", params: { leaseId: LEASE.foreign }, status: 404, error: "Lease not found" },
    ],
  },
  {
    route: "POST /units/:unitId/leases",
    params: { unitId: UNIT.vacant },
    body: { startDate: "2026-12-01", endDate: "2027-02-28", rentAmount: 300, billingPeriodMonths: 1, securityDeposit: 300, discountType: "FIXED", discountAmount: 20, status: "ACTIVE", tenants: [{ tenantId: TENANT.free, role: "PRIMARY" }] },
    status: 201,
    writes: { lease: "+1", lease_tenant: "+1", rent_schedule: "+3", unit: "~1", pm_rental_profiles: "~1", pm_unit_letting_guards: "~1", core_unit_events: "+1" },
    audit: { action: "CREATE", entity_type: "LEASE" },
    saved({ changes, answer }) {
      const [lease] = changes.lease.added;
      expect(answer.body?.data.id).toBe(lease.id);
      expect(lease).toMatchObject({ company_id: C, unit_id: UNIT.vacant, status: "ACTIVE", rent_amount: 300, security_deposit: 300, discount_type: "FIXED", discount_amount: 20 });
      expect(changes.lease_tenant.added[0]).toMatchObject({ lease_id: lease.id, tenant_id: TENANT.free, role: "PRIMARY", company_id: C });
      // 20 off the whole lease, spread over its three months; the last takes the rounding.
      expect(changes.rent_schedule.added.map((r) => [r.lease_id, r.expected_amount]).sort((a, b) => b[1] - a[1])).toEqual([[lease.id, 293.34], [lease.id, 293.34], [lease.id, 293.32]]);
      expect(changes.unit.changed[0].after).toMatchObject({ id: UNIT.vacant, status: "OCCUPIED" });
    },
    strangers: { [FOREIGN_ADMIN]: [404, "Unit not found"], [FOREIGN_MANAGER]: [404, "Unit not found"] },
    refuses: [
      { why: "no rent and no tenant", body: { startDate: "2026-12-01" }, status: 400, error: '{"rentAmount":["Invalid input: expected number, received NaN"]}' },
      { why: "another Company's unit", params: { unitId: UNIT.foreign }, status: 404, error: "Unit not found" },
      { why: "another Company's tenant", body: { startDate: "2026-12-01", rentAmount: 300, tenants: [{ tenantId: TENANT.foreign }] }, status: 400, error: "Tenant 000000000000000000002007 not found or inactive in this company" },
      { why: "a unit that is let", params: { unitId: UNIT.let }, status: 400, error: "Unit already has an active lease" },
      { why: "a unit held for someone else", params: { unitId: UNIT.held }, status: 400, error: "The unit is reserved for someone else from 2027-01-01 until 2027-01-15; it is not available to another person on those dates" },
      { why: "a tenant of another Building", body: { startDate: "2026-12-01", rentAmount: 300, tenants: [{ tenantId: TENANT.bakara }] }, status: 403, error: "Tenant is not in your assigned buildings", mounts: ["manager"] },
    ],
  },
  {
    route: "DELETE /leases/:leaseId",
    params: { leaseId: LEASE.let2 },
    status: 200,
    writes: { lease: "~1", lease_tenant: "~1", rent_schedule: "~1", unit: "~1", ownership: "~1", pm_rental_profiles: "~1", core_unit_events: "+1" },
    audit: { action: "DELETE", entity_type: "LEASE", entity_id: LEASE.let2 },
    saved({ changes }) {
      for (const t of ["lease", "lease_tenant", "rent_schedule"]) expect(changes[t].changed[0].after.is_deleted, t).toBe(true);
      expect(changes.unit.changed[0].after).toMatchObject({ id: UNIT.let2, status: "AVAILABLE" });
    },
    refuses: [
      { why: "a lease with a payment", params: { leaseId: LEASE.let }, status: 400, error: "Cannot delete lease with recorded payments" },
      { why: "another Company's lease", params: { leaseId: LEASE.foreign }, status: 404, error: "Lease not found" },
    ],
  },
  {
    route: "PATCH /leases/:leaseId/archive",
    params: { leaseId: LEASE.ended },
    status: 200,
    writes: { lease: "~1" },
    audit: { action: "UPDATE", entity_type: "LEASE", entity_id: LEASE.ended, description: "Lease archived" },
    saved: ({ changes }) => expect(changes.lease.changed[0].after).toMatchObject({ id: LEASE.ended, is_archived: true, status: "TERMINATED" }),
    refuses: [
      { why: "a lease still running", params: { leaseId: LEASE.let }, status: 400, error: "Only expired or terminated leases can be archived" },
      { why: "another Company's lease", params: { leaseId: LEASE.foreign }, status: 404, error: "Lease not found" },
    ],
  },
  {
    route: "PATCH /leases/:leaseId/unarchive",
    params: { leaseId: LEASE.archived },
    status: 200,
    writes: { lease: "~1" },
    audit: { action: "UPDATE", entity_type: "LEASE", entity_id: LEASE.archived },
    saved: ({ changes }) => expect(changes.lease.changed[0].after).toMatchObject({ id: LEASE.archived, is_archived: false, status: "EXPIRED" }),
    refuses: [
      { why: "another Company's lease", params: { leaseId: LEASE.foreign }, status: 404, error: "Lease not found" },
      { why: "a lease that does not exist", params: { leaseId: hexId(0x4fff) }, status: 404, error: "Lease not found" },
    ],
  },
  {
    route: "POST /leases/:leaseId/lease-tenants",
    params: { leaseId: LEASE.let },
    body: { tenantId: TENANT.free, role: "OCCUPANT", startDate: "2026-12-01" },
    status: 201,
    writes: { lease_tenant: "+1", pm_unit_letting_guards: "~1", core_unit_events: "+1" },
    audit: { action: "CREATE", entity_type: "LEASE_TENANT" },
    saved: ({ changes }) => expect(changes.lease_tenant.added[0]).toMatchObject({ company_id: C, lease_id: LEASE.let, tenant_id: TENANT.free, role: "OCCUPANT", is_active: true }),
    refuses: [
      { why: "no tenant", body: {}, status: 400, error: '{"tenantId":["Invalid input: expected string, received undefined"]}' },
      { why: "a role that does not exist", body: { tenantId: TENANT.free, role: "FRIEND" }, status: 400, error: '{"role":["Invalid option: expected one of \\"PRIMARY\\"|\\"CO_TENANT\\"|\\"GUARANTOR\\"|\\"OCCUPANT\\""]}' },
      { why: "another Company's tenant", body: { tenantId: TENANT.foreign }, status: 400, error: "Tenant not found in your company" },
      { why: "another Company's lease", params: { leaseId: LEASE.foreign }, status: 404, error: "Lease not found" },
      { why: "a tenant already on it", body: { tenantId: TENANT.bile }, status: 400, error: "Tenant is already on this lease" },
      { why: "a second main tenant", body: { tenantId: TENANT.free, role: "PRIMARY" }, status: 400, error: "Lease already has a PRIMARY tenant" },
      { why: "a tenant of another Building", body: { tenantId: TENANT.bakara }, status: 403, error: "Tenant is not in your assigned buildings", mounts: ["manager"] },
    ],
  },
  {
    route: "PUT /lease-tenants/:leaseTenantId",
    params: { leaseTenantId: CO_TENANT },
    body: { role: "GUARANTOR", endDate: "2026-12-31" },
    status: 200,
    writes: { lease_tenant: "~1", pm_unit_letting_guards: "~1" },
    audit: { action: "UPDATE", entity_type: "LEASE_TENANT", entity_id: CO_TENANT },
    saved: ({ changes }) => expect(changes.lease_tenant.changed[0].after).toMatchObject({ id: CO_TENANT, role: "GUARANTOR", tenant_id: TENANT.bile }),
    strangers: { [FOREIGN_ADMIN]: [404, "Lease tenant not found"], [FOREIGN_MANAGER]: [404, "Lease tenant not found"] },
    refuses: [
      { why: "a role that does not exist", body: { role: "FRIEND" }, status: 400, error: '{"role":["Invalid option: expected one of \\"PRIMARY\\"|\\"CO_TENANT\\"|\\"GUARANTOR\\"|\\"OCCUPANT\\""]}' },
      { why: "another Company's lease tenant", params: { leaseTenantId: primary(LEASE.foreign) }, status: 404, error: "Lease tenant not found" },
      { why: "a second main tenant", body: { role: "PRIMARY" }, status: 400, error: "Another PRIMARY tenant already exists on this lease" },
    ],
  },
  {
    route: "DELETE /lease-tenants/:leaseTenantId",
    params: { leaseTenantId: CO_TENANT },
    status: 200,
    writes: { lease_tenant: "~1", pm_unit_letting_guards: "~1", core_unit_events: "+1" },
    audit: { action: "DELETE", entity_type: "LEASE_TENANT", entity_id: CO_TENANT },
    saved: ({ changes }) => expect(changes.lease_tenant.changed[0].after).toMatchObject({ id: CO_TENANT, is_deleted: true, is_active: false }),
    strangers: { [FOREIGN_ADMIN]: [404, "Lease tenant not found"], [FOREIGN_MANAGER]: [404, "Lease tenant not found"] },
    refuses: [
      { why: "the main tenant", params: { leaseTenantId: primary(LEASE.let) }, status: 400, error: "Cannot remove the PRIMARY tenant from the lease" },
      { why: "another Company's lease tenant", params: { leaseTenantId: primary(LEASE.foreign) }, status: 404, error: "Lease tenant not found" },
    ],
  },
  {
    route: "POST /leases/:leaseId/schedules",
    params: { leaseId: LEASE.let2 },
    body: { periodStartDate: "2027-01-01", periodEndDate: "2027-01-31", dueDate: "2027-01-05", expectedAmount: 400, notes: "By hand" },
    status: 201,
    writes: { rent_schedule: "+1" },
    audit: { action: "CREATE", entity_type: "RENT_SCHEDULE" },
    saved: ({ changes }) => expect(changes.rent_schedule.added[0]).toMatchObject({ company_id: C, lease_id: LEASE.let2, expected_amount: 400, paid_amount: 0, status: "PENDING", notes: "By hand" }),
    refuses: [
      { why: "an amount of nothing", body: { periodStartDate: "2027-01-01", periodEndDate: "2027-01-31", dueDate: "2027-01-05", expectedAmount: 0 }, status: 400, error: '{"expectedAmount":["Too small: expected number to be >0"]}' },
      { why: "a period that ends before it starts", body: { periodStartDate: "2027-01-31", periodEndDate: "2027-01-01", dueDate: "2027-01-05", expectedAmount: 400 }, status: 400, error: '{"periodEndDate":["The period cannot end before it starts"]}' },
      { why: "another Company's lease", params: { leaseId: LEASE.foreign }, status: 404, error: "Lease not found" },
    ],
  },
  {
    route: "POST /leases/:leaseId/schedules/regenerate",
    params: { leaseId: LEASE.let2 },
    body: { scope: "unpaid" },
    status: 200,
    writes: { rent_schedule: "+12 ~1" },
    audit: { action: "UPDATE", entity_type: "RENT_SCHEDULE", entity_id: LEASE.let2 },
    strangers: { [FOREIGN_ADMIN]: [404, "Lease not found"], [FOREIGN_MANAGER]: [404, "Lease not found"] },
    saved({ changes }) {
      expect(changes.rent_schedule.changed[0].after).toMatchObject({ id: SCHEDULE.due2, is_deleted: true });
      expect(changes.rent_schedule.added.every((r) => r.lease_id === LEASE.let2 && r.expected_amount === 400 && r.paid_amount === 0)).toBe(true);
    },
    refuses: [
      { why: "a scope that does not exist", body: { scope: "some" }, status: 400, error: '{"scope":["Invalid option: expected one of \\"unpaid\\"|\\"future\\"|\\"all\\""]}' },
      { why: "another Company's lease", params: { leaseId: LEASE.foreign }, status: 404, error: "Lease not found" },
      { why: "a lease that has ended", params: { leaseId: LEASE.ended }, status: 400, error: "Schedules can only be regenerated for ACTIVE leases" },
    ],
  },
  {
    route: "PUT /rent-schedules/:scheduleId",
    params: { scheduleId: SCHEDULE.due2 },
    body: { expectedAmount: 380, dueDate: "2026-12-20", notes: "Agreed" },
    status: 200,
    writes: { rent_schedule: "~1" },
    audit: { action: "UPDATE", entity_type: "RENT_SCHEDULE", entity_id: SCHEDULE.due2 },
    saved: ({ changes }) => expect(changes.rent_schedule.changed[0].after).toMatchObject({ id: SCHEDULE.due2, expected_amount: 380, status: "PENDING", notes: "Agreed" }),
    strangers: { [FOREIGN_ADMIN]: [404, "Schedule not found"], [FOREIGN_MANAGER]: [404, "Schedule not found"] },
    refuses: [
      { why: "a period that ends before it starts", body: { periodEndDate: "2026-11-30" }, status: 400, error: "The period cannot end before it starts" },
      { why: "a status that does not exist", body: { status: "LATE" }, status: 400, error: '{"status":["Invalid option: expected one of \\"PENDING\\"|\\"PAID\\"|\\"PARTIALLY_PAID\\"|\\"OVERDUE\\"|\\"WAIVED\\""]}' },
      { why: "another Company's schedule", params: { scheduleId: SCHEDULE.foreign }, status: 404, error: "Schedule not found" },
      { why: "the amount of a paid period", params: { scheduleId: SCHEDULE.paid }, status: 400, error: "Cannot change period amounts or dates when completed payments exist; adjust status or notes only" },
    ],
  },
  {
    route: "DELETE /rent-schedules/:scheduleId",
    params: { scheduleId: SCHEDULE.due2 },
    status: 200,
    writes: { rent_schedule: "~1" },
    audit: { action: "DELETE", entity_type: "RENT_SCHEDULE", entity_id: SCHEDULE.due2 },
    saved: ({ changes }) => expect(changes.rent_schedule.changed[0].after).toMatchObject({ id: SCHEDULE.due2, is_deleted: true }),
    strangers: { [FOREIGN_ADMIN]: [404, "Schedule not found"], [FOREIGN_MANAGER]: [404, "Schedule not found"] },
    refuses: [
      { why: "a paid period", params: { scheduleId: SCHEDULE.paid }, status: 400, error: "Cannot delete a schedule period that has been paid through its invoice" },
      { why: "another Company's schedule", params: { scheduleId: SCHEDULE.foreign }, status: 404, error: "Schedule not found" },
    ],
  },
  {
    route: "PUT /leases/:leaseId/unit",
    params: { leaseId: LEASE.let2 },
    body: { unitId: UNIT.vacant },
    status: 200,
    writes: { lease: "~1", unit: "~2", ownership: "~1", pm_rental_profiles: "~2", pm_unit_letting_guards: "~1", core_unit_events: "+1" },
    audit: { action: "UPDATE", entity_type: "LEASE", entity_id: LEASE.let2, description: "Lease unit changed" },
    saved({ changes }) {
      expect(changes.lease.changed[0].after).toMatchObject({ id: LEASE.let2, unit_id: UNIT.vacant });
      expect(changes.core_unit_events.added[0]).toMatchObject({ unit_id: UNIT.vacant, source_ref: LEASE.let2 });
      expect(Object.fromEntries(changes.unit.changed.map((u) => [u.after.id, u.after.status]))).toEqual({ [UNIT.let2]: "AVAILABLE", [UNIT.vacant]: "OCCUPIED" });
    },
    refuses: [
      { why: "no unit", body: {}, status: 400, error: '{"unitId":["Invalid input: expected string, received undefined"]}' },
      { why: "another Company's unit", body: { unitId: UNIT.foreign }, status: 404, error: "Unit not found" },
      { why: "another Company's lease", params: { leaseId: LEASE.foreign }, status: 404, error: "Lease not found" },
      { why: "a unit that is let", body: { unitId: UNIT.let }, status: 400, error: "Unit already has another active lease" },
      { why: "a unit of another Building", body: { unitId: UNIT.bakara }, status: 403, error: "Building not in your assignments", mounts: ["manager"] },
    ],
  },
  {
    route: "POST /leases/swap-units",
    body: { leaseIdA: LEASE.let, leaseIdB: LEASE.let2 },
    status: 200,
    writes: { lease: "~2", pm_unit_letting_guards: "~2", core_unit_events: "+2" },
    audit: { action: "UPDATE", entity_type: "LEASE", entity_id: LEASE.let, description: "Lease units swapped" },
    saved: ({ changes }) => expect(Object.fromEntries(changes.lease.changed.map((l) => [l.after.id, l.after.unit_id]))).toEqual({ [LEASE.let]: UNIT.let2, [LEASE.let2]: UNIT.let }),
    strangers: { [FOREIGN_ADMIN]: [404, "One or both leases were not found"], [FOREIGN_MANAGER]: [404, "One or both leases were not found"] },
    refuses: [
      { why: "one lease twice", body: { leaseIdA: LEASE.let, leaseIdB: LEASE.let }, status: 400, error: '{"leaseIdB":["Select two different leases"]}' },
      { why: "another Company's lease", body: { leaseIdA: LEASE.let, leaseIdB: LEASE.foreign }, status: 404, error: "One or both leases were not found" },
      { why: "a lease that has ended", body: { leaseIdA: LEASE.let, leaseIdB: LEASE.ended }, status: 400, error: "Both leases must be active to swap units" },
      { why: "a lease of another Building", body: { leaseIdA: LEASE.let, leaseIdB: LEASE.bakara }, status: 403, error: "Building not in your assignments", mounts: ["manager"] },
    ],
  },
  {
    route: "POST /persons/:personId/owner-login",
    mounts: ["admin"],
    params: { personId: personOf(TENANT.cali) },
    body: { email: "Cali@Example.test", password: "a-long-password" },
    status: 201,
    writes: { user: "+1", core_persons: "~1" },
    audit: { action: "CREATE", entity_type: "USER", user_id: ADMIN.id },
    saved({ changes, answer }) {
      const [user] = changes.user.added;
      expect(user).toMatchObject({ company_id: C, email: "cali@example.test", role: "PROPERTY_OWNER", is_active: true });
      expect(user.password).toMatch(/^\$2[aby]\$/);
      expect(changes.core_persons.changed[0].after).toMatchObject({ id: personOf(TENANT.cali), user_id: user.id });
      expect(JSON.stringify([answer.body, changes.audit_log])).not.toMatch(/\$2[aby]\$|a-long-password/);
    },
    // platform's route, behind no pm gate.
    strangers: { [FOREIGN_ADMIN]: [404, "No person with that id in this company."], [NO_PM]: [404, "No person with that id in this company."] },
    refuses: [
      { why: "a short password", body: { email: "cali@example.test", password: "short" }, status: 400, error: '{"password":["Password must be at least 10 characters"]}' },
      { why: "another Company's person", params: { personId: personOf(TENANT.foreign) }, status: 404, error: "No person with that id in this company." },
      { why: "a person who has a login", params: { personId: hexId(0x3999) }, status: 409, error: "Nimco already has a login, so a second one cannot be given yet." },
      { why: "an email in use", body: { email: ADMIN.email, password: "a-long-password" }, status: 400, error: "Email already registered" },
    ],
  },
  {
    route: "POST /units/:unitId/reservations",
    mounts: ["admin"],
    params: { unitId: UNIT.vacant },
    body: { personId: personOf(TENANT.free), holdFrom: "2027-02-01", holdUntil: "2027-02-10", depositMinor: 12_550, moneyAccountId: CASH.bank, paymentMethodId: METHOD },
    status: 201,
    money: true,
    writes: { pm_reservations: "+1", pm_reservation_events: "+1", pm_unit_letting_guards: "~1", account: "~1", account_transaction: "+1", journal_entry: "+1", journal_line: "+2" },
    audit: { action: "CREATE", entity_type: "RESERVATION", user_id: ADMIN.id },
    async saved({ changes, app }) {
      expect(changes.pm_reservations.added[0]).toMatchObject({ company_id: C, unit_id: UNIT.vacant, person_id: personOf(TENANT.free), state: "HELD", deposit_minor: 12_550 });
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.bank, type: "CREDIT", amount: 125.5 });
      expect(await booked(app, changes)).toEqual({ HOLDING_DEPOSIT_RECEIVED: ["2070 -125.5", "Cash & Bank 125.5"] });
    },
    strangers: { [FOREIGN_ADMIN]: [404, "Unit not found"] },
    refuses: [
      { why: "no deposit", body: { personId: personOf(TENANT.free), holdFrom: "2027-02-01", holdUntil: "2027-02-10", depositMinor: 0, moneyAccountId: CASH.bank }, status: 400, error: "The holding deposit must be a whole, positive amount in minor units (cents)" },
      { why: "a deposit larger than its column holds", body: { personId: personOf(TENANT.free), holdFrom: "2027-02-01", holdUntil: "2027-02-10", depositMinor: 2_147_483_648, moneyAccountId: CASH.bank }, status: 400, error: "The holding deposit cannot be more than 21,474,836.47 (2,147,483,647 minor units)" },
      { why: "another Company's unit", params: { unitId: UNIT.foreign }, status: 404, error: "Unit not found" },
      { why: "another Company's person", body: { personId: personOf(TENANT.foreign), holdFrom: "2027-02-01", holdUntil: "2027-02-10", depositMinor: 100, moneyAccountId: CASH.bank }, status: 400, error: "The prospective tenant was not found" },
      { why: "another Company's account", body: { personId: personOf(TENANT.free), holdFrom: "2027-02-01", holdUntil: "2027-02-10", depositMinor: 100, moneyAccountId: CASH.foreign }, status: 400, error: "Cash & Bank Account not found or inactive" },
      { why: "a unit that is held", params: { unitId: UNIT.held }, status: 400, error: "The unit is reserved for someone else from 2027-01-01 until 2027-01-15; it is not available to another person on those dates" },
    ],
  },
  {
    route: "POST /reservations/:reservationId/refund",
    mounts: ["admin"],
    params: HELD,
    body: { note: "Changed their mind" },
    status: 200,
    money: true,
    writes: { pm_reservations: "~1", pm_reservation_events: "+1", account: "~1", account_transaction: "+1", journal_entry: "+1", journal_line: "+2" },
    audit: { action: "UPDATE", entity_type: "RESERVATION", description: "Holding deposit refunded" },
    async saved({ changes, app }) {
      expect(changes.pm_reservations.changed[0].after).toMatchObject({ id: reservation, state: "REFUNDED", deposit_outcome: "REFUNDED" });
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.bank, type: "DEBIT", amount: 200 });
      expect(await booked(app, changes)).toEqual({ HOLDING_DEPOSIT_REFUND: ["2070 200", "Cash & Bank -200"] });
    },
    strangers: { [FOREIGN_ADMIN]: [404, "Reservation not found"] },
    refuses: [
      { why: "another Company's account", body: { refundAccountId: CASH.foreign }, status: 400, error: "Cash & Bank Account not found" },
      { why: "a reservation that does not exist", params: { reservationId: hexId(0x9fff) }, status: 404, error: "Reservation not found" },
      { why: "a date that is not one", body: { occurredAt: "soon" }, status: 400, error: "The date of the change is not a valid date" },
    ],
  },
  {
    route: "POST /reservations/:reservationId/forfeit",
    mounts: ["admin"],
    params: HELD,
    body: { note: "Did not come" },
    status: 200,
    money: true,
    writes: { pm_reservations: "~1", pm_reservation_events: "+1", journal_entry: "+1", journal_line: "+2", ledger_account: "+1" },
    audit: { action: "UPDATE", entity_type: "RESERVATION", description: "Holding deposit forfeited, owed to the unit's owners" },
    async saved({ changes, app }) {
      expect(changes.pm_reservations.changed[0].after).toMatchObject({ id: reservation, state: "FORFEITED", deposit_outcome: "FORFEITED" });
      expect(await booked(app, changes)).toEqual({ HOLDING_DEPOSIT_FORFEIT: ["2070 200", "2080 -200"] });
    },
    strangers: { [FOREIGN_ADMIN]: [404, "Reservation not found"] },
    refuses: [
      { why: "a date that is not one", body: { occurredAt: "soon" }, status: 400, error: "The date of the change is not a valid date" },
      { why: "a reservation that does not exist", params: { reservationId: hexId(0x9fff) }, status: 404, error: "Reservation not found" },
    ],
  },
  {
    route: "POST /reservations/:reservationId/convert",
    mounts: ["admin"],
    params: HELD,
    body: { leaseId: LEASE.held },
    status: 200,
    money: true,
    writes: {
      pm_reservations: "~1", pm_reservation_events: "+1", pm_unit_letting_guards: "~1", lease: "~1", invoice: "~1", financial_payment: "+1", payment_method: "+1", document_number_counter: "~1",
      account: "~1", account_transaction: "+1", journal_entry: "+2", journal_line: "+4",
    },
    audit: { action: "UPDATE", entity_type: "RESERVATION", description: "Reservation converted to a lease; holding deposit transferred" },
    async saved({ changes, app }) {
      // 200 held, 150 due on the lease's deposit Invoice: 150 moves there without cash, 50 is paid back.
      expect(changes.pm_reservations.changed[0].after).toMatchObject({ id: reservation, state: "CONVERTED", converted_lease_id: LEASE.held, transferred_minor: 15_000 });
      expect(changes.financial_payment.added[0]).toMatchObject({ amount: 150, from_holding_deposit: true, invoice_id: INVOICE.held });
      expect(changes.invoice.changed[0].after).toMatchObject({ id: INVOICE.held, paid_amount: 150, balance: 0, status: "PAID" });
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.bank, type: "DEBIT", amount: 50 });
      expect(await booked(app, changes)).toEqual({ PAYMENT: ["2070 150", "RENT_RECEIVABLE -150"], HOLDING_DEPOSIT_REFUND: ["2070 50", "Cash & Bank -50"] });
    },
    strangers: { [FOREIGN_ADMIN]: [404, "Reservation not found"] },
    refuses: [
      { why: "no lease", body: {}, status: 400, error: "Choose the lease the reservation becomes" },
      { why: "another Company's lease", body: { leaseId: LEASE.foreign }, status: 400, error: "The lease was not found" },
      { why: "another person's lease", body: { leaseId: LEASE.let }, status: 400, error: "The lease is for another unit; a reservation converts only into a lease on the unit it holds" },
      { why: "another Company's account", body: { leaseId: LEASE.held, refundAccountId: CASH.foreign }, status: 400, error: "Cash & Bank Account not found" },
    ],
  },
  {
    route: "POST /units/:unitId/reservations/links",
    mounts: ["admin"],
    params: { unitId: UNIT.vacant },
    body: { personId: personOf(TENANT.free), holdFrom: "2027-02-01", holdUntil: "2027-02-10", depositMinor: 20_000, channel: "SMS" },
    status: 201,
    writes: { pm_reservation_links: "+1 ~1", sms_message: "+1", outbound_message: "+1" },
    audit: { action: "CREATE", entity_type: "RESERVATION_LINK", user_id: ADMIN.id },
    saved({ changes, answer, app }) {
      expect(changes.pm_reservation_links.added[0]).toMatchObject({ company_id: C, unit_id: UNIT.vacant, person_id: personOf(TENANT.free), deposit_minor: 20_000, channel: "SMS", sent_to: "+252615550101" });
      // The older open link to the same person is withdrawn.
      expect(changes.pm_reservation_links.changed[0].after).toMatchObject({ id: LINK, revoked_reason: "Replaced by a newer link to the same person" });
      expect(app.sent).toHaveLength(1);
      const token = /[0-9a-f]{64}/.exec(app.sent[0].message)?.[0];
      expect(token).toBeTruthy();
      expect(JSON.stringify([answer.body, changes])).not.toContain(token);
    },
    strangers: { [FOREIGN_ADMIN]: [404, "Unit not found"] },
    refuses: [
      { why: "no channel", body: { personId: personOf(TENANT.free), holdFrom: "2027-02-01", holdUntil: "2027-02-10", depositMinor: 100 }, status: 400, error: "Choose how the link is sent: SMS or WHATSAPP" },
      { why: "a deposit larger than its column holds", body: { personId: personOf(TENANT.free), holdFrom: "2027-02-01", holdUntil: "2027-02-10", depositMinor: 2_147_483_648, channel: "SMS" }, status: 400, error: "The holding deposit cannot be more than 21,474,836.47 (2,147,483,647 minor units)" },
      { why: "another Company's unit", params: { unitId: UNIT.foreign }, status: 404, error: "Unit not found" },
      { why: "another Company's person", body: { personId: personOf(TENANT.foreign), holdFrom: "2027-02-01", holdUntil: "2027-02-10", depositMinor: 100, channel: "SMS" }, status: 400, error: "The prospective tenant was not found" },
    ],
  },
  {
    route: "POST /reservations/links/:linkId/revoke",
    mounts: ["admin"],
    params: { linkId: LINK },
    body: { reason: "Sent by mistake" },
    status: 200,
    writes: { pm_reservation_links: "~1" },
    audit: { action: "UPDATE", entity_type: "RESERVATION_LINK", entity_id: LINK, user_id: ADMIN.id },
    saved: ({ changes }) => expect(changes.pm_reservation_links.changed[0].after).toMatchObject({ id: LINK, revoked_reason: "Sent by mistake" }),
    strangers: { [FOREIGN_ADMIN]: [404, "Link not found"] },
    refuses: [
      { why: "no reason", body: {}, status: 400, error: "Give the reason the link is withdrawn" },
      { why: "a link that does not exist", params: { linkId: hexId(0x9fff) }, status: 404, error: "Link not found" },
    ],
  },
];

// ------------------------------------------------------------------ the reads of property (ADR-060; pg-read-routes.ts)

const WRONG_ROLE = { why: "an owner is refused", actor: OWNER };
const NOBODY = { why: "nobody signed in", actor: null };
/** The asks every read of one record shares. `own` is a record of HODAN, `foreign` one of another Company. */
const oneRecord = (param: string, own: string, foreign: string, more: ReadAsk[] = []): ReadAsk[] => [
  { why: "the usual sender", params: { [param]: own } },
  { why: "another Company's record", params: { [param]: foreign } },
  { why: "bad input: an id that is not an id", params: { [param]: "not-an-id" } },
  { why: "an id nobody has", params: { [param]: hexId(0xffff) } },
  { why: "another Company's admin", actor: D_ADMIN, params: { [param]: own }, mounts: ["admin"] },
  { why: "a manager is refused the admin mount", actor: MANAGER, params: { [param]: own }, mounts: ["admin"] },
  { why: "a manager of another Building", actor: OTHER_MANAGER, params: { [param]: own }, mounts: ["manager"] },
  { why: "another Company's manager", actor: D_MANAGER, params: { [param]: own }, mounts: ["manager"] },
  { ...WRONG_ROLE, params: { [param]: own } },
  { ...NOBODY, params: { [param]: own } },
  ...more,
];
/** The asks every list shares: each sender sees their own Company's, and a manager their own Buildings'. */
const aList = (more: ReadAsk[] = []): ReadAsk[] => [
  { why: "the first page" },
  { why: "another Company's admin sees its own only", actor: D_ADMIN, mounts: ["admin"] },
  { why: "a manager is refused the admin mount", actor: MANAGER, mounts: ["admin"] },
  { why: "a manager of another Building sees his own only", actor: OTHER_MANAGER, mounts: ["manager"] },
  { why: "another Company's manager sees its own only", actor: D_MANAGER, mounts: ["manager"] },
  WRONG_ROLE,
  NOBODY,
  ...more,
];
const PAGE_ZERO = { why: "bad input: page 0", query: "page=0" };
const reads: ReadRouteCase[] = [
  {
    route: "GET /buildings",
    asks: aList([PAGE_ZERO, { why: "searched by name", query: "search=hodan" }, { why: "one a page, the second page", query: "page=2&limit=1" }, { why: "those switched off", query: "isActive=false" }, { why: "bad input: a kind that is none", query: "buildingKind=CASTLE" }]),
  },
  { route: "GET /buildings/:buildingId", asks: oneRecord("buildingId", HODAN, D_BUILDING) },
  { route: "GET /buildings/:buildingId/location", asks: oneRecord("buildingId", HODAN, D_BUILDING) },
  { route: "GET /buildings/:buildingId/report", asks: oneRecord("buildingId", HODAN, D_BUILDING) },
  { route: "GET /buildings/:buildingId/businesses", asks: oneRecord("buildingId", HODAN, D_BUILDING) },
  // The old /branches name of the same reads, on the admin mount only.
  { route: "GET /branches", mounts: ["admin"], asks: aList([PAGE_ZERO, { why: "searched by name", query: "search=hodan" }, { why: "bad input: a kind that is none", query: "buildingKind=CASTLE" }]) },
  { route: "GET /branches/:branchId", mounts: ["admin"], asks: oneRecord("branchId", HODAN, D_BUILDING) },
  { route: "GET /branches/:branchId/report", mounts: ["admin"], asks: oneRecord("branchId", HODAN, D_BUILDING) },
  { route: "GET /branches/:branchId/reports", mounts: ["admin"], asks: oneRecord("branchId", HODAN, D_BUILDING) },
  { route: "GET /branches/:branchId/reports/summary", mounts: ["admin"], asks: oneRecord("branchId", HODAN, D_BUILDING) },
  { route: "GET /units/:unitId/ownerships", asks: oneRecord("unitId", UNIT.let, UNIT.foreign, [{ why: "a Unit nobody owns", params: { unitId: UNIT.vacant } }]) },
  { route: "GET /units/:unitId/history", mounts: ["admin"], asks: oneRecord("unitId", UNIT.let, UNIT.foreign) },
  // This read and /unit-assignments put right the Occupancy event of a Unit they show, as they did on Express: a read that writes.
  { route: "GET /units/:unitId/assignment", writes: { core_unit_events: "+1" }, asks: oneRecord("unitId", UNIT.let, UNIT.foreign, [{ why: "a Unit nobody owns", params: { unitId: UNIT.vacant } }]) },
  { route: "GET /units/:unitId/fee-settings", asks: oneRecord("unitId", UNIT.let, UNIT.foreign) },
  {
    route: "GET /unit-assignments",
    writes: { core_unit_events: "+2" },
    asks: aList([
      PAGE_ZERO,
      { why: "assigned Units", query: "assignedOnly=true" },
      { why: "Units nobody owns", query: "unassignedOnly=true" },
      { why: "assigned, searched by Unit", query: "assignedOnly=true&search=let2" },
      { why: "of one Building", query: `buildingId=${HODAN}` },
      { why: "of a Building that is not the manager's", query: `buildingId=${BAKARA}` },
      { why: "of another Company's Building", query: `buildingId=${D_BUILDING}` },
      { why: "two a page, the second page", query: "page=2&limit=2" },
      { why: "bad input: an occupancy that is none", query: "occupancyType=nonsense" },
    ]),
  },
  { route: "GET /units/:unitId/leases", asks: oneRecord("unitId", UNIT.let, UNIT.foreign, [{ why: "a Unit never let", params: { unitId: UNIT.vacant } }]) },
  { route: "GET /tenants/:tenantId/leases", asks: oneRecord("tenantId", TENANT.amina, TENANT.foreign, [{ why: "a tenant of another Building", params: { tenantId: TENANT.bakara } }]) },
  { route: "GET /units/:unitId/reservations", mounts: ["admin"], asks: oneRecord("unitId", UNIT.held, UNIT.foreign, [{ why: "those that no longer hold", params: { unitId: UNIT.held }, query: "live=false" }]) },
  { route: "GET /units/:unitId/reservations/links", mounts: ["admin"], asks: oneRecord("unitId", UNIT.vacant, UNIT.foreign) },
  {
    route: "GET /reservations",
    mounts: ["admin"],
    asks: aList([{ why: "of one Unit", query: `unitId=${UNIT.held}` }, { why: "of another Company's Unit", query: `unitId=${UNIT.foreign}` }, { why: "those refunded", query: "state=REFUNDED" }, { why: "bad input: a state that is none", query: "state=nonsense" }]),
  },
  {
    route: "GET /reservations/:reservationId",
    mounts: ["admin"],
    asks: [
      { why: "the usual sender", params: HELD },
      { why: "another Company's admin", actor: D_ADMIN, params: HELD },
      { why: "bad input: an id that is not an id", params: { reservationId: "not-an-id" } },
      { why: "an id nobody has", params: { reservationId: hexId(0x9fff) } },
      { ...WRONG_ROLE, params: HELD },
      { ...NOBODY, params: HELD },
    ],
  },
  {
    route: "GET /reservation-link/:token",
    mounts: ["auth"],
    asks: [
      { why: "nobody signed in: the offer", params: { token: LINK_TOKEN } },
      { why: "bad input: a token that is none", params: { token: "not-a-token" } },
      { why: "a token nobody has", params: { token: "cd".repeat(32) } },
    ],
  },
  {
    route: "GET /leases",
    asks: aList([
      PAGE_ZERO,
      { why: "those running", query: "status=ACTIVE" },
      { why: "of one tenant", query: `tenantId=${TENANT.cali}` },
      { why: "of another Company's Unit", query: `unitId=${UNIT.foreign}` },
      { why: "those archived", query: "isArchived=true" },
      { why: "starting in 2027", query: "startFrom=2027-01-01" },
      { why: "two a page, the second page", query: "page=2&limit=2" },
      { why: "bad input: a status that is none", query: "status=nonsense" },
    ]),
  },
  { route: "GET /leases/:leaseId", asks: oneRecord("leaseId", LEASE.let, LEASE.foreign) },
  { route: "GET /leases/:leaseId/lease-tenants", asks: oneRecord("leaseId", LEASE.let, LEASE.foreign) },
  { route: "GET /leases/:leaseId/schedules", asks: oneRecord("leaseId", LEASE.let, LEASE.foreign) },
  { route: "GET /leases/:leaseId/documents", asks: oneRecord("leaseId", LEASE.let, LEASE.foreign) },
];

/** Every save the module gate stands in front of, below its mount: the route inventory (kept current by CI) under PM_GATED_MOUNTS. */
const gatedSaves = async (mount: "admin" | "manager"): Promise<string[]> => {
  // Loaded here, after the harness has set the database: the gate brings the database client with it.
  const { PM_GATED_MOUNTS, under } = await import("@/platform/access/pm-write-gate");
  const inventory = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../../../scripts/m2/route-inventory.json"), "utf8")) as { nestServed: Array<{ route: string }> };
  return inventory.nestServed
    .map(({ route }) => route.split(` /api/v1/${mount}`))
    .filter(([method, to]) => to !== undefined && method !== "GET" && PM_GATED_MOUNTS.some((m) => under(to, m)))
    .map(([method, to]) => `${method} ${to}`)
    .sort();
};
const also = [
  {
    title: "a Company without Property Management: every save its admin is refused by the module gate, its manager is refused with the same answer, and every table stays as it was",
    async run(app: SaveRouteApp) {
      const [admins, managers] = [await gatedSaves("admin"), await gatedSaves("manager")];
      expect(managers.filter((route) => !admins.includes(route))).toEqual([]);
      expect(managers.length).toBeGreaterThan(60);
      const before = await app.rows();
      for (const route of managers) {
        const [method, to] = route.replace(/:\w+/g, hexId(0xfff)).split(" ");
        const [admin, manager] = [await app.request(P_ADMIN, method, `/admin${to}`, {}), await app.request(P_MANAGER, method, `/manager${to}`, {})];
        expect([manager.status, manager.body], route).toEqual([admin.status, admin.body]);
        expect([manager.status, manager.body?.code, manager.body?.error], route).toEqual([403, "MODULE_DISABLED", NO_PM_ADMIN.error]);
      }
      expect(changesOf(before, await app.rows())).toEqual({});
    },
  },
];

proveSaveRoutes({
  name: "leases",
  group: /^\w+ \/api\/v1\/(admin|manager)\/((leases|lease-tenants|rent-schedules|reservations)(\/|$)|units\/:unitId\/(leases|reservations)(\/|$)|persons\/:personId\/owner-login$)/,
  mounts: {
    admin: { actor: ADMIN, strangers: [{ who: FOREIGN_ADMIN, actor: D_ADMIN, status: 404, error: "Lease not found" }, NO_PM_ADMIN] },
    manager: { actor: MANAGER, strangers: [{ who: FOREIGN_MANAGER, actor: D_MANAGER, status: 404, error: "Lease not found" }, { who: "a manager of another Building", actor: OTHER_MANAGER, status: 403, error: "Building not in your assignments" }, NO_PM_MANAGER] },
  },
  seed,
  reset: layOutById,
  cases,
  also,
  reads: { recording: path.join(__dirname, "__recordings__", "property-reads.json"), cases: reads },
  named: {},
});
