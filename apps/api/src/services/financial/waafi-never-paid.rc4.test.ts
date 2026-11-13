import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * RC4 (ledger condition 3, the API half): a transaction that isn't COMPLETED is
 * never returned as paid.
 *
 * After a refusal, later approvals still store their provider answers on the
 * transaction (kept, as evidence): the legacy callback writes its body with
 * responseCode "2001", and a signed webhook for the right amount writes
 * rawResponse.mapped = { responseCode "2001", params.state "SUCCESS" }. The web
 * app's isWaafiPaymentSuccessful reads exactly those fields, whatever the
 * status, so the payer was shown "paid" while nothing was recorded.
 *
 * Rule tested here, through the real admin and tenant status controllers and
 * the synchronous pay controller:
 * - a FAILED, CANCELLED or AMOUNT_REFUSED transaction is never returned with
 *   responseCode "2001";
 * - no transaction other than COMPLETED (or REFUNDED, which was paid) is
 *   returned with an approved state (SUCCESS/APPROVED) in rawResponse:
 *   top-level, params or mapped;
 * - the stored row keeps the provider's answer.
 */

const h = vi.hoisted(() => ({
  db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
  purchase: null as null | (() => Promise<unknown>),
}));

vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));
vi.mock("@/services/rent-schedule.service", () => ({ syncRentScheduleFromInvoice: async () => undefined }));
vi.mock("@/services/waafipay-webhook.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/waafipay-webhook.service")>()),
  resolveCompanyWaafiSettings: async (input: { token?: string }) =>
    input.token === "legacy-token" ? { companyId: C, webhookSecret: "legacy-token", webhookSigningSecretEncrypted: null } : null,
}));
vi.mock("@/services/waafipay.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/waafipay.service")>()),
  getCompanyWaafiPayCredentials: async () => ({ merchantUid: "M", apiUserId: "U", apiKey: "K" }),
  initiatePurchase: async () => h.purchase!(),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { waafiPayCallbackWebhook } from "@/controller/public/WaafiPayWebhookController";
import { adminGetWaafiPaymentStatus, adminPayInvoiceWaafi } from "@/controller/admin/financial/WaafiPayInvoiceController";
import { getTenantWaafiPaymentStatus } from "@/controller/tenant/TenantInvoiceController";
import { handleWaafiPayHppWebhook } from "./waafi-invoice-payment.service";
import { registerPmPaymentRail } from "./waafi-payment-rail";

// The books' webhook controller reaches pm through the payment-rail port (P2-1 slice 7, R9-25): plug pm's handler in, as the app's registration does.
registerPmPaymentRail();

const C = "000000000000000000000c01";
const INV = "000000000000000000000101";
const TEN = "000000000000000000000201";
const ACC = "000000000000000000000301";
const TENANT_USER = "000000000000000000000401";
const approved = (referenceId: string) => ({ responseCode: "2001", responseMsg: "Payment approved", params: { referenceId, state: "APPROVED", transactionId: "WP-1" } });
const awaiting = (referenceId: string) => ({ responseCode: "2001", responseMsg: "RCS_SUCCESS", params: { referenceId, state: "PENDING" } });

beforeEach(() => {
  const db = new FakePrisma({ schema: true });
  h.db = db;
  h.purchase = null;
  db.seed("company", { id: C, name: "Co", currency: "USD", email: "c@x", phone: "1", country: "SO", city: "M", businessType: "PROPERTY_MANAGEMENT" });
  db.seed("account", { id: ACC, companyId: C, name: "EVC", code: "EVC", type: "MOBILE_MONEY", balance: 0, isDeleted: false, isActive: true });
  db.seed("tenant", { id: TEN, companyId: C, userId: TENANT_USER, displayName: "T", contactPhone: "616", isDeleted: false });
  db.seed("invoice", {
    id: INV, companyId: C, invoiceNumber: "INV-25-0001", tenantId: TEN, unitId: "u1", buildingId: "b1", leaseId: "l1",
    totalAmount: 300, rentAmount: 300, securityDepositAmount: null, includesSecurityDeposit: false,
    waterAmount: null, electricityAmount: null, wasteAmount: null, paidAmount: 0, balance: 300, status: "PENDING",
    allowWaafiPay: true,
    dueDate: new Date("2025-03-05T00:00:00Z"), invoiceDate: new Date("2025-03-01T00:00:00Z"),
    periodStartDate: new Date("2025-03-01T00:00:00Z"), periodEndDate: new Date("2025-03-31T00:00:00Z"), isDeleted: false,
  });
  db.seed("waafiPayTransaction", {
    referenceId: "REF1", amount: 100, currency: "USD", phone: "616", status: "PROCESSING", responseCode: "2001", responseMsg: "RCS_SUCCESS",
    companyId: C, invoiceId: INV, tenantId: TEN, rawResponse: awaiting("REF1"), updatedAt: new Date(),
  });
});

const txRow = (ref = "REF1") => h.db.all("waafiPayTransaction").find((t) => t.referenceId === ref)!;
const payments = () => h.db.all("financialPayment");

function capture() {
  const out = { status: 200, body: undefined as unknown as { success: boolean; data: Record<string, unknown>; message?: string } };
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

/** GET /api/v1/admin/financial/invoices/:invoiceId/waafi-status/:referenceId */
async function adminStatus(referenceId = "REF1") {
  const { out, res } = capture();
  await adminGetWaafiPaymentStatus({ params: { invoiceId: INV, referenceId }, user: { companyId: C } } as unknown as Request, res);
  expect(out.status).toBe(200);
  return out.body.data;
}

/** GET /api/v1/tenant/invoices/:invoiceId/waafi-status/:referenceId */
async function tenantStatus(referenceId = "REF1") {
  const { out, res } = capture();
  await getTenantWaafiPaymentStatus({ params: { invoiceId: INV, referenceId }, user: { id: TENANT_USER, companyId: C } } as never, res);
  expect(out.status).toBe(200);
  return out.body.data;
}

function legacyCallback(body: object) {
  const { res } = capture();
  const req = { method: "POST", query: { token: "legacy-token" }, body, headers: { "user-agent": "legacy" } };
  return waafiPayCallbackWebhook(req as unknown as Request, res);
}

const signed = (amount: number) => ({
  companyId: C,
  payload: { event: "authorization", merchant_uid: "M", payment: { status: "APPROVED", reference_id: "REF1", transaction_id: "WP-1", amount, currency: "USD" } } as never,
  rawPayload: { amount } as never,
});

/** What the web's isWaafiPaymentSuccessful (lib/waafipay-errors.ts) needs to say "paid", besides status COMPLETED. */
function readsAsPaid(data: Record<string, unknown>): boolean {
  const states: unknown[] = [];
  const collect = (r: unknown) => {
    if (!r || typeof r !== "object") return;
    const o = r as Record<string, unknown>;
    states.push(o.state, (o.params as Record<string, unknown> | undefined)?.state);
    collect(o.mapped);
  };
  collect(data.rawResponse);
  return data.responseCode === "2001" && states.some((s) => typeof s === "string" && /^(success|approved)$/i.test(s));
}
function approvedStateReturned(data: Record<string, unknown>): boolean {
  const r = data.rawResponse as Record<string, unknown> | null;
  if (!r) return false;
  const mapped = r.mapped as Record<string, unknown> | undefined;
  const states = [r.state, (r.params as Record<string, unknown> | undefined)?.state, mapped?.state, (mapped?.params as Record<string, unknown> | undefined)?.state];
  return states.some((s) => typeof s === "string" && /^(success|approved)$/i.test(s));
}

describe("RC4 condition 3 (API): a transaction that isn't COMPLETED is never returned as paid", () => {
  it("THE FORGED CALLBACK: after the refusal, a legacy '2001 approved' callback stores its answer, but neither status endpoint returns 2001 or an approved state", async () => {
    await handleWaafiPayHppWebhook(signed(1));
    await legacyCallback(approved("REF1"));
    // The provider's answer is kept on the row, as evidence.
    expect(txRow().responseCode).toBe("2001");
    expect((txRow().rawResponse as { params: { state: string } }).params.state).toBe("APPROVED");
    expect(payments()).toHaveLength(0);
    for (const data of [await adminStatus(), await tenantStatus()]) {
      expect(data.status).toBe("AMOUNT_REFUSED");
      expect(data.responseCode).not.toBe("2001");
      expect(approvedStateReturned(data)).toBe(false);
      expect(readsAsPaid(data)).toBe(false);
      expect(String(data.responseMsg)).not.toMatch(/approved|success/i);
    }
  });

  it("after the refusal, a signed approval for the right amount (rawResponse.mapped SUCCESS) is not returned as paid", async () => {
    await handleWaafiPayHppWebhook(signed(1));
    await handleWaafiPayHppWebhook(signed(100));
    expect((txRow().rawResponse as { mapped: { params: { state: string } } }).mapped.params.state).toBe("SUCCESS");
    const data = await adminStatus();
    expect(data.status).toBe("AMOUNT_REFUSED");
    expect(data.responseCode).not.toBe("2001");
    expect(approvedStateReturned(data)).toBe(false);
  });

  it("probe W09's shape: AMOUNT_REFUSED with the stored '2001' from the purchase answer is not returned with 2001; the refusal evidence is", async () => {
    await handleWaafiPayHppWebhook(signed(1));
    const data = await adminStatus();
    expect(txRow().responseCode).toBe("2001");
    expect(data.responseCode).toBeNull();
    expect(data.responseMsg).toMatch(/does not match/);
    expect(data.rawResponse).toEqual(txRow().rawResponse);
  });

  it("a refused late approval on CANCELLED (legacy callback) is not returned as paid either", async () => {
    txRow().status = "CANCELLED";
    txRow().responseCode = "5306";
    await legacyCallback(approved("REF1"));
    expect(payments()).toHaveLength(0);
    const data = await adminStatus();
    expect(data.status).toBe("CANCELLED");
    expect(data.responseCode).not.toBe("2001");
    expect(approvedStateReturned(data)).toBe(false);
  });

  it("the synchronous pay call whose approval is refused (the signed refusal raced it) is not answered as paid", async () => {
    txRow().status = "CANCELLED";
    h.purchase = async () => {
      const fresh = h.db.all("waafiPayTransaction").find((t) => t.referenceId !== "REF1")!;
      await handleWaafiPayHppWebhook({ ...signed(1), payload: { event: "authorization", merchant_uid: "M", payment: { status: "APPROVED", reference_id: fresh.referenceId, transaction_id: "WP-9", amount: 1, currency: "USD" } } as never });
      return approved(fresh.referenceId as string);
    };
    const { out, res } = capture();
    await adminPayInvoiceWaafi({ params: { invoiceId: INV }, body: { phone: "252616000000", amount: 100 }, user: { companyId: C } } as unknown as Request, res);
    expect(payments()).toHaveLength(0);
    expect(out.body.success).toBe(false);
    expect(out.body.data.status).toBe("AMOUNT_REFUSED");
    expect(out.body.data.responseCode).not.toBe("2001");
    expect(String(out.body.data.responseMsg)).not.toMatch(/approved|success/i);
    expect(String(out.body.message)).not.toMatch(/success/i);
  });
});

describe("RC4 condition 3 controls: true answers are returned unchanged", () => {
  it("an ordinary in-flight transaction keeps its '2001 / PENDING' answer", async () => {
    const data = await adminStatus();
    expect(data.status).toBe("PROCESSING");
    expect(data.responseCode).toBe("2001");
    expect(data.rawResponse).toEqual(awaiting("REF1"));
  });

  it("a COMPLETED transaction keeps its approved answer", async () => {
    await legacyCallback(approved("REF1"));
    const data = await adminStatus();
    expect(data.status).toBe("COMPLETED");
    expect(data.responseCode).toBe("2001");
    expect(approvedStateReturned(data)).toBe(true);
  });

  it("a REFUNDED transaction (it was paid) keeps its answers", async () => {
    txRow().status = "REFUNDED";
    txRow().rawResponse = approved("REF1");
    const data = await adminStatus();
    expect(data.status).toBe("REFUNDED");
    expect(data.responseCode).toBe("2001");
    expect(data.rawResponse).toEqual(approved("REF1"));
  });
});

describe("RC4 (ledger R2): the refusal's fallback never edits a paid transaction's evidence", () => {
  it("a mismatch after COMPLETED leaves its stored provider answer and message as they were", async () => {
    await legacyCallback(approved("REF1"));
    const before = { ...txRow() };
    expect(before.status).toBe("COMPLETED");
    await handleWaafiPayHppWebhook(signed(1));
    expect(txRow().status).toBe("COMPLETED");
    expect(txRow().rawResponse).toEqual(before.rawResponse);
    expect(txRow().responseMsg).toBe(before.responseMsg);
    // The refusal is still recorded, on its append-only row.
    expect(h.db.all("postingFailure").map((r) => r.errorName)).toEqual(["AMOUNT_MISMATCH"]);
  });

  it("the same for REFUNDED", async () => {
    txRow().status = "REFUNDED";
    txRow().rawResponse = approved("REF1");
    txRow().responseMsg = "Payment refunded";
    await handleWaafiPayHppWebhook(signed(1));
    expect(txRow().status).toBe("REFUNDED");
    expect(txRow().rawResponse).toEqual(approved("REF1"));
    expect(txRow().responseMsg).toBe("Payment refunded");
  });
});
