import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * RC6 (brief 6, "A possible second charge" in RC5): no second charge after a
 * recorded approval.
 *
 * The web's "Cancel & try again" ignores the cancel's answer and starts a new
 * pay attempt. Since RC5, a cancel leaves a stored approval in flight, and the
 * new attempt's reconcile records it. Before RC6, initiateInvoiceWaafiPayment
 * read the Invoice BEFORE that reconcile and sized the new charge from the
 * stale read, so the customer was asked for the old balance a second time
 * (and that was then recorded as an overpayment).
 *
 * Rule: the new charge is sized from the Invoice as it stands after
 * reconcile. If reconcile has paid it in full, no new charge is started: the
 * same NO_BALANCE refusal as an Invoice that owed nothing to begin with.
 */

const h = vi.hoisted(() => ({
  db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
  purchases: [] as Array<{ amount: number; referenceId: string }>,
}));

vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));
vi.mock("@/services/rent-schedule.service", () => ({ syncRentScheduleFromInvoice: async () => undefined }));
vi.mock("@/services/waafipay.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/waafipay.service")>()),
  getCompanyWaafiPayCredentials: async () => ({ merchantUid: "M", apiUserId: "U", apiKey: "K" }),
  // The new attempt is left waiting for the customer: what the provider answers first.
  initiatePurchase: async (input: { amount: number; referenceId: string }) => {
    h.purchases.push({ amount: input.amount, referenceId: input.referenceId });
    return { responseCode: "2001", responseMsg: "RCS_SUCCESS", params: { referenceId: input.referenceId, state: "PENDING" } };
  },
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { adminCancelWaafiPayment, adminPayInvoiceWaafi } from "@/controller/admin/financial/WaafiPayInvoiceController";
import { payTenantInvoiceWaafi } from "@/controller/tenant/TenantInvoiceController";

const C = "000000000000000000000c01";
const INV = "000000000000000000000101";
const TEN = "000000000000000000000201";
const ACC = "000000000000000000000301";
const TENANT_USER = "000000000000000000000401";
const approved = (referenceId: string) => ({ responseCode: "2001", responseMsg: "Payment approved", params: { referenceId, state: "APPROVED", transactionId: "WP-1" } });
const webhookShape = (referenceId: string, amount: number) => ({
  webhook: { event: "authorization", payment: { status: "APPROVED", reference_id: referenceId, amount, currency: "USD" } },
  mapped: { responseCode: "2001", responseMsg: "Payment approved", params: { referenceId, state: "SUCCESS" } },
});

beforeEach(() => {
  h.purchases = [];
  const db = new FakePrisma({ schema: true });
  h.db = db;
  db.seed("company", { id: C, name: "Co", currency: "USD", email: "c@x", phone: "1", country: "SO", city: "M", businessType: "PROPERTY_MANAGEMENT" });
  db.seed("account", { id: ACC, companyId: C, name: "EVC", code: "EVC", type: "MOBILE_MONEY", balance: 0, isDeleted: false, isActive: true });
  db.seed("tenant", { id: TEN, companyId: C, userId: TENANT_USER, displayName: "T", contactPhone: "616", isDeleted: false });
  db.seed("invoice", {
    id: INV, companyId: C, invoiceNumber: "INV-25-000001", tenantId: TEN, unitId: "u1", buildingId: "b1", leaseId: "l1",
    totalAmount: 300, rentAmount: 300, securityDepositAmount: null, includesSecurityDeposit: false,
    waterAmount: null, electricityAmount: null, wasteAmount: null, paidAmount: 0, balance: 300, status: "PENDING",
    allowWaafiPay: true,
    dueDate: new Date("2025-03-05T00:00:00Z"), invoiceDate: new Date("2025-03-01T00:00:00Z"),
    periodStartDate: new Date("2025-03-01T00:00:00Z"), periodEndDate: new Date("2025-03-31T00:00:00Z"), isDeleted: false,
  });
});

/** The earlier attempt: the customer approved, and the approval is stored but not yet recorded. */
function seedStoredApproval(amount: number, rawResponse: object = approved("REF1")) {
  h.db.seed("waafiPayTransaction", {
    referenceId: "REF1", amount, currency: "USD", phone: "616", status: "PROCESSING", responseCode: "2001", responseMsg: "Payment approved",
    companyId: C, invoiceId: INV, tenantId: TEN, rawResponse, updatedAt: new Date(),
  });
}

const payments = () => h.db.all("financialPayment");
const transactions = () => h.db.all("waafiPayTransaction");
const invoice = () => h.db.all("invoice").find((i) => i.id === INV)!;

function capture() {
  const out = { status: 200, body: undefined as unknown as { success: boolean; data: Record<string, unknown>; code?: string; error?: string } };
  const res = {
    status(c: number) {
      out.status = c;
      return res;
    },
    json(b: unknown) {
      out.body = b as typeof out.body;
      return res;
    },
    send: () => res,
  };
  return { out, res: res as unknown as Response };
}

async function adminPay(amount?: number) {
  const { out, res } = capture();
  await adminPayInvoiceWaafi({ params: { invoiceId: INV }, body: { phone: "252616000000", ...(amount != null ? { amount } : {}) }, user: { companyId: C } } as unknown as Request, res);
  return out;
}
async function tenantPay(amount?: number) {
  const { out, res } = capture();
  await payTenantInvoiceWaafi({ params: { invoiceId: INV }, body: { phone: "252616000000", ...(amount != null ? { amount } : {}) }, user: { id: TENANT_USER, companyId: C } } as never, res);
  return out;
}
async function adminCancel(referenceId = "REF1") {
  const { out, res } = capture();
  await adminCancelWaafiPayment({ params: { invoiceId: INV, referenceId }, user: { companyId: C } } as unknown as Request, res);
  return out;
}

describe("RC6: the new charge is sized from the Invoice after reconcile records a stored approval", () => {
  it("'Cancel & try again' after a full approval: the cancel is refused, the retry records it and starts no second charge", async () => {
    seedStoredApproval(300);
    const cancelled = await adminCancel();
    expect(cancelled.body.data.status).toBe("PROCESSING");

    const out = await adminPay();
    expect(h.purchases).toEqual([]);
    expect(out.status).toBe(400);
    expect(out.body).toEqual(expect.objectContaining({ success: false, code: "NO_BALANCE", error: "Invoice has no outstanding balance" }));
    expect(payments()).toHaveLength(1);
    expect(transactions()).toHaveLength(1);
    expect(transactions()[0].status).toBe("COMPLETED");
    expect(invoice().balance).toBe(0);
  });

  it("full approval stored in the signed webhook's shape, retried from the tenant portal: no second charge", async () => {
    seedStoredApproval(300, webhookShape("REF1", 300));
    const out = await tenantPay();
    expect(h.purchases).toEqual([]);
    expect(out.status).toBe(400);
    expect(out.body.code).toBe("NO_BALANCE");
    expect(payments()).toHaveLength(1);
    expect(transactions()).toHaveLength(1);
  });

  it("partial approval: the new charge asks only for what is still owed, so nothing is overpaid", async () => {
    seedStoredApproval(100);
    const out = await adminPay();
    expect(out.status).toBe(200);
    expect(h.purchases.map((p) => p.amount)).toEqual([200]);
    expect(invoice().balance).toBe(200);
    const fresh = transactions().find((t) => t.referenceId !== "REF1")!;
    expect(fresh.amount).toBe(200);
  });

  it("partial approval, the caller asks for more than is now owed: capped at the balance after reconcile", async () => {
    seedStoredApproval(100);
    await adminPay(250);
    expect(h.purchases.map((p) => p.amount)).toEqual([200]);
  });

  it("control: nothing stored, the charge is for the balance as before", async () => {
    const out = await adminPay();
    expect(out.status).toBe(200);
    expect(h.purchases.map((p) => p.amount)).toEqual([300]);
  });

  it("control: a smaller amount than owed is charged as asked", async () => {
    seedStoredApproval(100);
    await adminPay(50);
    expect(h.purchases.map((p) => p.amount)).toEqual([50]);
  });

  it("control: an Invoice that owed nothing before reconcile is refused as before, with no reconcile needed", async () => {
    const inv = invoice();
    inv.balance = 0;
    const out = await adminPay();
    expect(out.status).toBe(400);
    expect(out.body.code).toBe("NO_BALANCE");
    expect(h.purchases).toEqual([]);
  });
});
