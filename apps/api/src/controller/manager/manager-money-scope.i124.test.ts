import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * SECURITY #124 and #208: the manager routes that name one Invoice, one Payment or one Unit ask whether it is in his
 * Buildings, after the Company's 404 and before anything is read, written or sent.
 *
 * Each route is driven as Hassan (Dayax) on another Building's record - the siblings' 403, every table as it was and
 * no provider called - as Hassan on his own, and as an administrator on both. WaafiPay, SMS and e-mail are stubs that
 * record the call, so nothing can leave. Every name and number is invented.
 */

const h = vi.hoisted(() => {
  process.env.SMS_CREDENTIALS_KEY = "manager-money-scope-sms-key";
  return { db: null as unknown as import("@/test-support/fake-prisma").FakePrisma, calls: [] as string[] };
});
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined } }));
vi.mock("@/controller/global/audit/AuditLogController", () => ({ createAuditLog: async () => undefined }));
vi.mock("@/services/rent-schedule.service", () => ({ syncRentScheduleFromInvoice: async () => undefined, recomputeScheduleStatus: async () => undefined }));
vi.mock("@/services/waafipay.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/waafipay.service")>()),
  getCompanyWaafiPayCredentials: async () => ({ merchantUid: "M", apiUserId: "U", apiKey: "K" }),
  initiatePurchase: async (input: { referenceId: string }) => {
    h.calls.push("waafi purchase");
    return { responseCode: "2001", responseMsg: "RCS_SUCCESS", params: { referenceId: input.referenceId, state: "PENDING" } };
  },
  reversePurchase: async () => {
    h.calls.push("waafi reversal");
    return { responseCode: "2001", responseMsg: "RCS_SUCCESS", params: { state: "APPROVED", transactionId: "WP-R" } };
  },
}));
vi.mock("@/services/sms/hormuud.client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/sms/hormuud.client")>()),
  sendHormuudSms: async () => {
    h.calls.push("sms");
    return { ResponseCode: "200", Data: { MessageID: "fake-1" } };
  },
}));
vi.mock("@/services/messaging/logged-send", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/messaging/logged-send")>()),
  sendEmailLogged: async () => {
    h.calls.push("email");
    return { success: true };
  },
  sendWhatsAppLogged: async () => {
    h.calls.push("whatsapp");
    return { success: true };
  },
}));

import { Prisma } from "@prisma/client";
import { FakePrisma } from "@/test-support/fake-prisma";
import { encryptSmsSecret } from "@/utils/sms-credentials-crypto";
import { createInvoice, updateInvoice } from "@/business/pm/invoices/infrastructure/invoice-write-handlers";
import { createBulkPayments, createPayment, getPaymentReceiptContextHandler, refundWaafiPayment, sendPaymentReceiptHandler } from "@/business/pm/payments/infrastructure/payment-handlers";
import { adminCancelWaafiPayment, adminGetWaafiPaymentStatus, adminPayInvoiceWaafi } from "@/controller/admin/financial/WaafiPayInvoiceController";
import { bootstrapOwnerForUnit } from "@/controller/admin/owner/OwnerController";
import { removePosSale, voidPosSale } from "@/controller/admin/pos/PosController";
import { InvoicesController } from "@/business/pm/invoices/presentation/invoices.controller";
import { ServiceInvoiceRegister } from "@/business/pm/invoices/infrastructure/service.invoice-register";

const invoices = new InvoicesController(new ServiceInvoiceRegister());
const reminderContext = (req: Request, res: Response) => invoices.getInvoiceReminderContext(req, res);
const sendReminder = (req: Request, res: Response) => invoices.sendInvoiceReminder(req, res);

const hex = (n: number) => n.toString(16).padStart(24, "0");
const C = hex(0xc0);
const C2 = hex(0xc1);
const DAYAX = hex(0xb1); // Hassan's
const WABERI = hex(0xb2); // not his
const ADMIN = hex(0xad);
const HASSAN = hex(0xae);
const ZAHRA = hex(0xa1); // Dayax
const FAARAX = hex(0xa2); // Waberi Heights
const ACCOUNT = hex(0x601);
const METHOD = hex(0x602);
const WAAFI = hex(0x603);
/** One of everything in each Building. */
const own = { building: DAYAX, unit: hex(0x101), lease: hex(0x301), tenant: ZAHRA, invoice: hex(0x401), paid: hex(0x411), payment: hex(0x501), ref: "REF-D", sale: hex(0x801), payable: hex(0x421), waiting: hex(0x431), waitingRef: "REF-D-WAITING" };
const other = { building: WABERI, unit: hex(0x201), lease: hex(0x302), tenant: FAARAX, invoice: hex(0x402), paid: hex(0x412), payment: hex(0x502), ref: "REF-W", sale: hex(0x802), payable: hex(0x422), waiting: hex(0x432), waitingRef: "REF-W-WAITING" };
type Place = typeof own;
const LOOSE_OWN = hex(0x511); // no Invoice, a Dayax Unit
const LOOSE_OTHER = hex(0x512); // no Invoice, a Waberi Unit
const PLACELESS = hex(0x513); // neither Invoice nor Unit
const INVOICE_ONLY_OWN = hex(0x514); // a Dayax Invoice, no Unit on the Payment
const INVOICE_ONLY_OTHER = hex(0x515);
const FOREIGN_PAYMENT = hex(0x516); // another Company's
const FOREIGN_INVOICE = hex(0x416);
const NOWHERE = hex(0xfff);
const D = (s: string) => new Date(`${s}T00:00:00.000Z`);

const BUILDING_REFUSAL = { success: false, error: "Building not in your assignments", code: "BUILDING_ACCESS_DENIED" };
const TENANT_REFUSAL = { success: false, error: "Tenant is not in your assigned buildings", code: "BUILDING_ACCESS_DENIED" };

type Answer = { status: number; body: { success: boolean; data?: any; error?: unknown; code?: string } };
type Handler = (req: Request, res: Response) => unknown;
type Input = { params?: Record<string, string>; body?: Record<string, unknown> };

async function call(handler: unknown, who: "manager" | "admin", input: Input = {}): Promise<Answer> {
  const out: Answer = { status: 200, body: { success: false } };
  const res = {
    headersSent: false,
    status(c: number) {
      out.status = c;
      return res;
    },
    json(b: Answer["body"]) {
      out.body = b;
      return res;
    },
  };
  const manager = who === "manager";
  const req = {
    params: input.params ?? {},
    query: {},
    body: input.body ?? {},
    ip: "127.0.0.1",
    headers: {},
    get: () => undefined,
    user: manager ? { id: HASSAN, email: "hassan@example.test", companyId: C, role: "MANAGER", name: "Hassan", buildingIds: [DAYAX] } : { id: ADMIN, email: "ahmed@example.test", companyId: C, role: "ADMIN", name: "Ahmed" },
    ...(manager ? { managerScope: { companyId: C, buildingIds: [DAYAX] } } : {}),
  };
  await (handler as Handler)(req as unknown as Request, res as unknown as Response);
  return out;
}

/** Every row of every table. */
const models = Prisma.dmmf.datamodel.models.map((m) => m.name.charAt(0).toLowerCase() + m.name.slice(1));
const everyRow = () => JSON.stringify(models.map((m) => [m, h.db.all(m)]));

beforeEach(() => {
  const db = new FakePrisma({ schema: true });
  h.db = db;
  h.calls = [];
  for (const [id, name] of [[C, "Invented Homes"], [C2, "Another Company"]]) db.seed("company", { id, name, currency: "USD", timezone: "Africa/Mogadishu", logo: null, isActive: true, isDeleted: false });
  db.seed("user", { id: ADMIN, companyId: C, role: "ADMIN", name: "Ahmed", email: "ahmed@example.test", password: "x", phone: null, isActive: true, isDeleted: false });
  db.seed("user", { id: HASSAN, companyId: C, role: "MANAGER", name: "Hassan", email: "hassan@example.test", password: "x", phone: null, isActive: true, isDeleted: false });
  db.seed("companySmsSettings", { companyId: C, username: "fake", apiPasswordEncrypted: encryptSmsSecret("fake"), senderId: "INVENTED" });
  db.seed("companySettings", { companyId: C });
  db.seed("booksSettings", { companyId: C, booksStartDate: D("2026-01-01") });
  db.seed("account", { id: ACCOUNT, companyId: C, name: "EVC", type: "MOBILE_MONEY", balance: 1000, isActive: true, isDeleted: false });
  db.seed("paymentMethod", { id: METHOD, companyId: C, name: "Cash", isActive: true, isDeleted: false });
  db.seed("paymentMethod", { id: WAAFI, companyId: C, name: "WaafiPay", isActive: true, isDeleted: false });
  const invoice = (id: string, p: Place, no: string, extra: Record<string, unknown> = {}) =>
    db.seed("invoice", {
      id, companyId: C, invoiceNumber: no, tenantId: p.tenant, unitId: p.unit, buildingId: p.building, leaseId: p.lease, totalAmount: 300, rentAmount: 300, securityDepositAmount: null,
      includesSecurityDeposit: false, isUtilityOnly: false, waterAmount: null, electricityAmount: null, wasteAmount: null, paidAmount: 0, balance: 300, status: "PENDING", rentPeriod: "MONTHLY",
      rentPeriods: null, notes: null, allowWaafiPay: true, dueDate: D("2026-11-05"), invoiceDate: D("2026-11-01"), periodStartDate: D("2026-11-01"), periodEndDate: D("2026-11-30"), isDeleted: false, ...extra,
    });
  const payment = (id: string, extra: Record<string, unknown>) =>
    db.seed("financialPayment", {
      id, companyId: C, invoiceId: null, unitId: null, leaseId: null, tenantId: ZAHRA, amount: 300, allocatedRent: 300, receiptNumber: `RCP-${id.slice(-3)}`, paymentMonth: "2026-10", paidAt: D("2026-10-10"),
      status: "PAID", accountId: ACCOUNT, paymentMethodId: WAAFI, gatewayReference: null, notes: null, cancelledAt: null, isDeleted: false, ...extra,
    });
  for (const [p, name, no] of [[own, "Dayax", 1], [other, "Waberi Heights", 2]] as const) {
    db.seed("building", { id: p.building, companyId: C, name, isActive: true, isDeleted: false });
    db.seed("unit", { id: p.unit, companyId: C, buildingId: p.building, unitNumber: `${name[0]}1`, floorNumber: 1, unitType: "Other", isDeleted: false });
    db.seed("lease", { id: p.lease, companyId: C, unitId: p.unit, contractNumber: `LS-${no}`, startDate: D("2026-09-01"), endDate: D("2027-08-31"), rentAmount: 300, securityDeposit: 0, status: "ACTIVE", occupantType: "TENANT", isArchived: false, isHistorical: false, isDeleted: false, paymentFrequency: "MONTHLY", billingPeriodMonths: 1 });
    db.seed("tenant", { id: p.tenant, companyId: C, displayName: `${name} tenant`, contactEmail: null, contactPhone: `+25261500000${no}`, userId: null, isActive: true, isDeleted: false });
    db.seed("leaseTenant", { companyId: C, leaseId: p.lease, tenantId: p.tenant, role: "PRIMARY", isPrimary: true, isActive: true, isDeleted: false });
    invoice(p.invoice, p, `INV-26-00000${no}`);
    invoice(p.paid, p, `INV-26-00001${no}`, { status: "PAID", paidAmount: 300, balance: 0, periodStartDate: D("2026-10-01"), periodEndDate: D("2026-10-31") });
    payment(p.payment, { invoiceId: p.paid, unitId: p.unit, leaseId: p.lease, tenantId: p.tenant, gatewayReference: `PAID-${p.ref}` });
    db.seed("waafiPayTransaction", { referenceId: `PAID-${p.ref}`, companyId: C, invoiceId: p.paid, tenantId: p.tenant, amount: 300, currency: "USD", phone: "616", status: "COMPLETED", responseCode: "2001", financialPaymentId: p.payment, rawResponse: { responseCode: "2001", params: { state: "APPROVED", transactionId: `WP-${no}` } } });
    // WaafiPay fixes, round 2: an attempt with no answer past every limit is no longer ended as timed out. Whoever
    // polls it marks it as being checked with WaafiPay, which is a write; it then blocks a new attempt and a cancel. So
    // the pay route has an Invoice of its own with nothing in flight, and the cancel route an attempt that still waits.
    invoice(p.payable, p, `INV-26-00002${no}`, { periodStartDate: D("2026-08-01"), periodEndDate: D("2026-08-31") });
    invoice(p.waiting, p, `INV-26-00003${no}`, { periodStartDate: D("2026-07-01"), periodEndDate: D("2026-07-31") });
    db.seed("waafiPayTransaction", { referenceId: p.waitingRef, companyId: C, invoiceId: p.waiting, tenantId: p.tenant, amount: 300, currency: "USD", phone: "616", status: "PROCESSING", responseCode: "2001", responseMsg: null, financialPaymentId: null, rawResponse: null, createdAt: new Date(), updatedAt: new Date() }); // Round 3: WaafiPay has answered it, so it may be cancelled
    // Stale: whoever may poll it marks it as being checked with WaafiPay, which is a write.
    db.seed("waafiPayTransaction", { referenceId: p.ref, companyId: C, invoiceId: p.invoice, tenantId: p.tenant, amount: 300, currency: "USD", phone: "616", status: "PROCESSING", responseCode: null, responseMsg: null, financialPaymentId: null, rawResponse: null, createdAt: D("2026-09-02"), updatedAt: D("2026-09-02") }); // before the fake database's clock (2026-10-01)
    db.seed("posSale", { id: p.sale, companyId: C, saleNumber: `S-${no}`, tenantId: p.tenant, unitId: p.unit, cashierId: ADMIN, grandTotal: 50, subtotal: 50, discountAmount: 0, amountPaid: 50, amountOwed: 0, paymentStatus: "PAID", status: "COMPLETED", soldAt: D("2026-11-01"), isDeleted: false });
  }
  payment(LOOSE_OWN, { unitId: own.unit });
  payment(LOOSE_OTHER, { unitId: other.unit, tenantId: FAARAX });
  payment(PLACELESS, {});
  payment(INVOICE_ONLY_OWN, { invoiceId: own.paid });
  payment(INVOICE_ONLY_OTHER, { invoiceId: other.paid, tenantId: FAARAX });
  payment(FOREIGN_PAYMENT, { companyId: C2 });
  invoice(FOREIGN_INVOICE, other, "INV-26-000099", { companyId: C2 });
});

type Route = {
  name: string;
  handler: unknown;
  input: (p: Place) => Input;
  ok: number;
  /** The provider calls of a success. */
  sends?: string[];
  /** A success writes rows. Not asked of the two reads: the first one makes the Company its default templates. */
  writes: boolean;
  /** The same request for a record that is not the Company's, and its answer. */
  missing: { input: Input; status: number; error: string };
};
const SMS = { channels: ["sms"], attachPdf: false };
const OWNER = { name: "Sahra Invented", email: "sahra@example.test", password: "Invented-pass-1", startDate: "2026-12-01" };
const ROUTES: Route[] = [
  { name: "POST payments/:paymentId/refund-waafi", handler: refundWaafiPayment, input: (p) => ({ params: { paymentId: p.payment } }), ok: 200, sends: ["waafi reversal"], writes: true, missing: { input: { params: { paymentId: FOREIGN_PAYMENT } }, status: 404, error: "Payment not found" } },
  { name: "GET payments/:paymentId/receipt-context", handler: getPaymentReceiptContextHandler, input: (p) => ({ params: { paymentId: p.payment } }), ok: 200, writes: false, missing: { input: { params: { paymentId: FOREIGN_PAYMENT } }, status: 404, error: "Payment not found" } },
  // Today's answer for a Payment it cannot find is a 500 that names it; kept.
  { name: "POST payments/:paymentId/send-receipt", handler: sendPaymentReceiptHandler, input: (p) => ({ params: { paymentId: p.payment }, body: SMS }), ok: 200, sends: ["sms"], writes: true, missing: { input: { params: { paymentId: FOREIGN_PAYMENT }, body: SMS }, status: 500, error: "Payment not found" } },
  { name: "POST invoices/:invoiceId/pay-waafi", handler: adminPayInvoiceWaafi, input: (p) => ({ params: { invoiceId: p.payable }, body: { phone: "252616000000" } }), ok: 200, sends: ["waafi purchase"], writes: true, missing: { input: { params: { invoiceId: FOREIGN_INVOICE }, body: { phone: "252616000000" } }, status: 404, error: "Invoice not found" } },
  { name: "GET invoices/:invoiceId/waafi-status/:referenceId", handler: adminGetWaafiPaymentStatus, input: (p) => ({ params: { invoiceId: p.invoice, referenceId: p.ref } }), ok: 200, writes: true, missing: { input: { params: { invoiceId: other.invoice, referenceId: "no-such" } }, status: 404, error: "Payment not found" } },
  { name: "POST invoices/:invoiceId/waafi-cancel/:referenceId", handler: adminCancelWaafiPayment, input: (p) => ({ params: { invoiceId: p.waiting, referenceId: p.waitingRef } }), ok: 200, writes: true, missing: { input: { params: { invoiceId: other.invoice, referenceId: "no-such" } }, status: 404, error: "Payment transaction not found" } },
  { name: "GET invoices/:invoiceId/reminder-context", handler: reminderContext, input: (p) => ({ params: { invoiceId: p.invoice } }), ok: 200, writes: false, missing: { input: { params: { invoiceId: FOREIGN_INVOICE } }, status: 404, error: "Invoice not found" } },
  { name: "POST invoices/:invoiceId/send-reminder", handler: sendReminder, input: (p) => ({ params: { invoiceId: p.invoice }, body: SMS }), ok: 200, sends: ["sms"], writes: true, missing: { input: { params: { invoiceId: FOREIGN_INVOICE }, body: SMS }, status: 404, error: "Invoice not found" } },
  { name: "POST units/:unitId/owners/bootstrap (#208)", handler: bootstrapOwnerForUnit, input: (p) => ({ params: { unitId: p.unit }, body: OWNER }), ok: 201, writes: true, missing: { input: { params: { unitId: NOWHERE }, body: OWNER }, status: 404, error: "Unit not found" } },
];

describe.each(ROUTES)("#124 $name", (r) => {
  it("a manager of another Building: 403, nothing written, no provider called", async () => {
    const before = everyRow();
    const out = await call(r.handler, "manager", r.input(other));
    expect(out).toEqual({ status: 403, body: BUILDING_REFUSAL });
    expect(everyRow()).toBe(before);
    expect(h.calls).toEqual([]);
  });

  it.each([["the manager of that Building", "manager", own], ["an administrator", "admin", other]] as const)("%s: answered, with its rows and its provider call", async (_n, who, place) => {
    const before = everyRow();
    const out = await call(r.handler, who, r.input(place));
    expect(out.status, JSON.stringify(out.body)).toBe(r.ok);
    expect(out.body.success).toBe(true);
    if (r.writes) expect(everyRow()).not.toBe(before);
    expect(h.calls).toEqual(r.sends ?? []);
  });

  it.each(["manager", "admin"] as const)("%s: a record the Company does not hold keeps its own answer", async (who) => {
    const before = everyRow();
    const out = await call(r.handler, who, r.missing.input);
    expect(out.status).toBe(r.missing.status);
    expect(out.body.error).toBe(r.missing.error);
    expect(everyRow()).toBe(before);
    expect(h.calls).toEqual([]);
  });
});

describe("#124: whose Building a Payment is in", () => {
  it.each([
    ["no Invoice, a Unit of his", LOOSE_OWN, 200],
    ["no Invoice, a Unit of another Building", LOOSE_OTHER, 403],
    ["neither Invoice nor Unit", PLACELESS, 403],
    ["his Invoice, no Unit", INVOICE_ONLY_OWN, 200],
    ["another Building's Invoice, no Unit", INVOICE_ONLY_OTHER, 403],
  ])("%s", async (_n, paymentId, status) => {
    expect((await call(getPaymentReceiptContextHandler, "manager", { params: { paymentId } })).status).toBe(status);
    expect((await call(getPaymentReceiptContextHandler, "admin", { params: { paymentId } })).status).toBe(200);
  });

  it("waafi-status: another Building's transaction under his own Invoice's path is a 404 that settles nothing", async () => {
    const before = everyRow();
    const out = await call(adminGetWaafiPaymentStatus, "manager", { params: { invoiceId: own.invoice, referenceId: other.ref } });
    expect(out).toEqual({ status: 404, body: { success: false, error: "Payment not found" } });
    expect(everyRow()).toBe(before);
  });
});

describe("#124 section C: the Tenant and the Lease a money body names", () => {
  const pay = (over: Record<string, unknown> = {}) => ({ invoiceId: own.invoice, tenantId: ZAHRA, amount: 100, paymentMethodId: METHOD, accountId: ACCOUNT, paymentMonth: "2026-11", paidAt: "2026-11-10T09:00:00.000Z", ...over });
  const bill = (over: Record<string, unknown> = {}) => ({ tenantId: ZAHRA, unitId: own.unit, includeRent: true, rentAmount: 300, rentPeriod: "MONTHLY", dueDate: "2026-12-05", periodStartDate: "2026-12-01", periodEndDate: "2026-12-31", ...over });
  const editOwn = (body: Record<string, unknown>) => ({ params: { invoiceId: own.invoice }, body });

  it.each([
    ["POST payments: another Building's Tenant on his Invoice", createPayment, { body: pay({ tenantId: FAARAX }) }, TENANT_REFUSAL],
    ["POST payments: another Building's Lease on his Invoice", createPayment, { body: pay({ leaseId: other.lease }) }, BUILDING_REFUSAL],
    ["POST invoices: another Building's Tenant on his Unit", createInvoice, { body: bill({ tenantId: FAARAX }) }, TENANT_REFUSAL],
    ["PUT invoices/:invoiceId: his Invoice moved to another Building's Tenant", updateInvoice, editOwn({ tenantId: FAARAX }), TENANT_REFUSAL],
  ])("%s: 403, nothing written", async (_n, handler, input, refusal) => {
    const before = everyRow();
    expect(await call(handler, "manager", input)).toEqual({ status: 403, body: refusal });
    expect(everyRow()).toBe(before);
  });

  it("POST payments/bulk: another Building's Lease fails its row, and nothing is written", async () => {
    const before = everyRow();
    const out = await call(createBulkPayments, "manager", { body: { payments: [pay({ leaseId: other.lease })] } });
    expect(out.status).toBe(400);
    expect(out.body.data.failures).toEqual([{ index: 0, invoiceId: own.invoice, error: "Building not in your assignments" }]);
    expect(everyRow()).toBe(before);
  });

  it.each([
    ["POST payments", createPayment, 201, { body: pay() }, { body: pay({ tenantId: FAARAX, leaseId: other.lease }) }],
    ["POST payments/bulk", createBulkPayments, 201, { body: { payments: [pay({ leaseId: own.lease })] } }, { body: { payments: [pay({ leaseId: other.lease })] } }],
    ["POST invoices", createInvoice, 201, { body: bill() }, { body: bill({ tenantId: FAARAX }) }],
    ["PUT invoices/:invoiceId", updateInvoice, 200, editOwn({ tenantId: ZAHRA, notes: "n" }), editOwn({ tenantId: FAARAX })],
  ])("%s: the manager's own, and the administrator's, as before", async (_n, handler, status, mine, theirs) => {
    const asManager = await call(handler, "manager", mine);
    expect(asManager.status, JSON.stringify(asManager.body)).toBe(status);
    const asAdmin = await call(handler, "admin", theirs);
    // The second request may meet the first one's row; what matters is that no Building rule answered it.
    expect(asAdmin.body.code).not.toBe("BUILDING_ACCESS_DENIED");
    expect([status, 409]).toContain(asAdmin.status);
  });
});

describe("#124 section B: only an administrator voids or removes a sale", () => {
  it.each([["void", voidPosSale], ["delete", removePosSale]])("%s: a manager is refused by role, for a sale of his own Building too", async (_n, handler) => {
    const before = everyRow();
    for (const p of [own, other]) expect((await call(handler, "manager", { params: { saleId: p.sale }, body: { reason: "x" } })).status).toBe(403);
    expect(everyRow()).toBe(before);
  });
});
