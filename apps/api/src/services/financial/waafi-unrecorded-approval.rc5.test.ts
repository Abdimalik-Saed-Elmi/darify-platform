import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * RC5 (ledger review of the release candidate, condition N2): a paid approval
 * never ends with nothing recorded and no alarm.
 *
 * The provider approved (the money was taken), and the payment was not
 * recorded. Before RC5 that could end silently three ways:
 * - the synchronous pay call's finalize threw: a 500, the row left PROCESSING
 *   with the approval stored, and no alarm row;
 * - a cancel (staff or tenant) turned that row CANCELLED without looking at
 *   the stored approval;
 * - after a signed approval whose finalize threw, the stored answer is the
 *   webhook's { webhook, mapped } shape, which reconcile and poll did not read
 *   as an approval: the stale auto-fail ended it (code 5309 "timed out",
 *   which resolveFailedWaafiStatus maps to CANCELLED).
 *
 * Rule (R5-RC5-1): a stored approval is never ended by cancel or by the stale
 * auto-fail. It stays in flight for reconcile and poll, which recognise both
 * stored shapes (top-level, and the signed webhook's mapped). A finalize that
 * throws after an approval writes an append-only PostingFailure row,
 * operation WAAFI_APPROVED_NOT_RECORDED; so does a refused cancel.
 *
 * Fault injection: the books posting inside finalize's transaction throws.
 */

const h = vi.hoisted(() => ({
  db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
  purchase: null as null | (() => Promise<unknown>),
  fault: false,
}));

vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));
vi.mock("@/services/rent-schedule.service", () => ({ syncRentScheduleFromInvoice: async () => undefined }));
vi.mock("@/services/financial/rent-postings.service", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/services/financial/rent-postings.service")>();
  return {
    ...real,
    recordPaymentInBooks: async (...args: Parameters<typeof real.recordPaymentInBooks>) => {
      if (h.fault) throw new Error("injected books posting fault");
      return real.recordPaymentInBooks(...args);
    },
  };
});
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
import { adminCancelWaafiPayment, adminGetWaafiPaymentStatus, adminPayInvoiceWaafi } from "@/controller/admin/financial/WaafiPayInvoiceController";
import { cancelTenantWaafiPayment } from "@/controller/tenant/TenantInvoiceController";
import { waafiPayCallbackWebhook } from "@/controller/public/WaafiPayWebhookController";
import { handleWaafiPayHppWebhook, reconcileInFlightWaafiTransactions } from "./waafi-invoice-payment.service";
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
/** What the signed webhook's pre-finalize write stores (handleWaafiPayHppWebhook). */
const webhookShape = (referenceId: string) => ({
  webhook: { event: "authorization", payment: { status: "APPROVED", reference_id: referenceId, amount: 100, currency: "USD" } },
  mapped: { responseCode: "2001", responseMsg: "Payment approved", params: { referenceId, state: "SUCCESS" } },
});
const STALE = new Date(Date.now() - 60 * 60 * 1000);

beforeEach(() => {
  h.fault = false;
  h.purchase = null;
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

function seedTx(rawResponse: object, extra: Record<string, unknown> = {}) {
  h.db.seed("waafiPayTransaction", {
    referenceId: "REF1", amount: 100, currency: "USD", phone: "616", status: "PROCESSING", responseCode: "2001", responseMsg: "Payment approved",
    companyId: C, invoiceId: INV, tenantId: TEN, rawResponse, updatedAt: new Date(), ...extra,
  });
}

const txRow = (ref = "REF1") => h.db.all("waafiPayTransaction").find((t) => t.referenceId === ref)!;
const payments = () => h.db.all("financialPayment");
const alarms = () => h.db.all("postingFailure");
const unrecorded = () => alarms().filter((r) => r.operation === "WAAFI_APPROVED_NOT_RECORDED");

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

async function adminPay() {
  const { out, res } = capture();
  await adminPayInvoiceWaafi({ params: { invoiceId: INV }, body: { phone: "252616000000", amount: 100 }, user: { companyId: C } } as unknown as Request, res);
  return out;
}
async function adminCancel(referenceId = "REF1") {
  const { out, res } = capture();
  await adminCancelWaafiPayment({ params: { invoiceId: INV, referenceId }, user: { companyId: C } } as unknown as Request, res);
  return out;
}
async function tenantCancel(referenceId = "REF1") {
  const { out, res } = capture();
  await cancelTenantWaafiPayment({ params: { invoiceId: INV, referenceId }, user: { id: TENANT_USER, companyId: C } } as never, res);
  return out;
}
async function adminStatus(referenceId = "REF1") {
  const { out, res } = capture();
  await adminGetWaafiPaymentStatus({ params: { invoiceId: INV, referenceId }, user: { companyId: C } } as unknown as Request, res);
  return out;
}
const signed = (referenceId = "REF1") => ({
  companyId: C,
  payload: { event: "authorization", merchant_uid: "M", payment: { status: "APPROVED", reference_id: referenceId, transaction_id: "WP-1", amount: 100, currency: "USD" } } as never,
  rawPayload: { amount: 100 } as never,
});
async function legacyCallback(body: object) {
  const { out, res } = capture();
  const req = { method: "POST", query: { token: "legacy-token" }, body, headers: { "user-agent": "legacy" } };
  await waafiPayCallbackWebhook(req as unknown as Request, res);
  return out;
}

describe("RC5 (N2): the synchronous pay call's finalize throws after the provider approved", () => {
  it("the row stays in flight with the approval, nothing is recorded, and a WAAFI_APPROVED_NOT_RECORDED row is written", async () => {
    h.fault = true;
    h.purchase = async () => {
      const fresh = h.db.all("waafiPayTransaction")[0];
      return approved(fresh.referenceId as string);
    };
    const out = await adminPay();
    expect(out.status).toBe(500);
    expect(payments()).toHaveLength(0);
    const tx = h.db.all("waafiPayTransaction")[0];
    expect(tx.status).toBe("PROCESSING");
    expect(unrecorded()).toEqual([
      expect.objectContaining({
        companyId: C,
        operation: "WAAFI_APPROVED_NOT_RECORDED",
        sourceType: "WAAFI_PAY_TRANSACTION",
        sourceId: tx.referenceId,
        errorName: "FINALIZE_FAILED",
      }),
    ]);
    expect(String(unrecorded()[0].errorMessage)).toContain("injected books posting fault");
  });

  it("control: with no fault, the payment is recorded and no alarm is written", async () => {
    h.purchase = async () => approved(h.db.all("waafiPayTransaction")[0].referenceId as string);
    const out = await adminPay();
    expect(out.status).toBe(200);
    expect(payments()).toHaveLength(1);
    expect(alarms()).toHaveLength(0);
  });
});

describe("RC5 (N2): the signed webhook's or legacy callback's finalize throws after an approval", () => {
  it("signed webhook: the row stays in flight with the webhook shape, and a WAAFI_APPROVED_NOT_RECORDED row is written", async () => {
    seedTx(awaiting("REF1"), { responseMsg: "RCS_SUCCESS" });
    h.fault = true;
    await expect(handleWaafiPayHppWebhook(signed())).rejects.toThrow("injected books posting fault");
    expect(payments()).toHaveLength(0);
    expect(txRow().status).toBe("PROCESSING");
    expect((txRow().rawResponse as { mapped: { params: { state: string } } }).mapped.params.state).toBe("SUCCESS");
    expect(unrecorded().map((r) => [r.sourceId, r.errorName])).toEqual([["REF1", "FINALIZE_FAILED"]]);
  });

  // Brief 18 (ledger review P21S7-F2). This test used to pin `rejects.toThrow("injected books posting
  // fault")`: the controller returned handleLegacyCallback without awaiting it, so the fault left the
  // handler as a rejected promise, which under Express is an unhandled rejection and no answer at all.
  // The handler now awaits it: the fault is caught by the handler's own catch and answered 500 (the
  // provider delivers again). What RC5 is about is unchanged and still asserted: nothing recorded, the
  // WAAFI_APPROVED_NOT_RECORDED row written, the approval stored on a row still in flight, and the
  // retry (reconcile) records it once the fault clears.
  it("legacy callback on an in-flight row: answered 500, a WAAFI_APPROVED_NOT_RECORDED row is written, and reconcile records it once the fault clears", async () => {
    seedTx(awaiting("REF1"), { responseMsg: "RCS_SUCCESS" });
    h.fault = true;
    const out = await legacyCallback(approved("REF1"));
    expect(out.status).toBe(500);
    expect(payments()).toHaveLength(0);
    expect(unrecorded().map((r) => [r.sourceId, r.errorName])).toEqual([["REF1", "FINALIZE_FAILED"]]);
    // Ledger review R2: the 500 came from the injected fault, as the old `rejects.toThrow` showed.
    expect(String(unrecorded()[0].errorMessage)).toContain("injected books posting fault");
    expect(txRow().status).toBe("PROCESSING");
    expect((txRow().rawResponse as { params: { state: string } }).params.state).toBe("APPROVED");

    h.fault = false;
    await reconcileInFlightWaafiTransactions(INV);
    expect(txRow().status).toBe("COMPLETED");
    expect(payments()).toHaveLength(1);
  });

  it("control: a declined signed webhook (5310, ended as CANCELLED) raises no alarm", async () => {
    seedTx(awaiting("REF1"), { responseMsg: "RCS_SUCCESS" });
    await handleWaafiPayHppWebhook({ ...signed(), payload: { event: "authorization", merchant_uid: "M", payment: { status: "DECLINED", reference_id: "REF1" } } as never });
    expect(txRow().status).toBe("CANCELLED");
    expect(alarms()).toHaveLength(0);
  });
});

describe("RC5 (N2): cancel never ends a transaction whose stored answer is an approval", () => {
  for (const [shape, raw] of [
    ["top-level (synchronous answer, legacy callback)", approved("REF1")],
    ["signed webhook { webhook, mapped }", webhookShape("REF1")],
  ] as const) {
    it(`${shape}: admin cancel leaves it in flight, writes the alarm row, and reconcile then records it`, async () => {
      seedTx(raw);
      const out = await adminCancel();
      expect(out.status).toBe(200);
      expect(out.body.data.status).toBe("PROCESSING");
      expect(txRow().status).toBe("PROCESSING");
      expect(unrecorded().map((r) => [r.sourceId, r.errorName])).toEqual([["REF1", "CANCEL_REFUSED"]]);
      await reconcileInFlightWaafiTransactions(INV);
      expect(txRow().status).toBe("COMPLETED");
      expect(payments()).toHaveLength(1);
    });

    it(`${shape}: tenant cancel leaves it in flight too`, async () => {
      seedTx(raw);
      const out = await tenantCancel();
      expect(out.status).toBe(200);
      expect(out.body.data.status).toBe("PROCESSING");
      expect(txRow().status).toBe("PROCESSING");
      expect(unrecorded()).toHaveLength(1);
    });
  }

  it("control: an in-flight row waiting for the customer (2001 / PENDING) is cancelled as before, with no alarm", async () => {
    seedTx(awaiting("REF1"), { responseMsg: "RCS_SUCCESS" });
    const out = await adminCancel();
    expect(out.body.data.status).toBe("CANCELLED");
    expect(txRow().status).toBe("CANCELLED");
    expect(alarms()).toHaveLength(0);
  });
});

describe("RC5 (N2): reconcile and poll recognise the signed webhook's stored approval; the stale auto-fail never ends it", () => {
  it("reconcile, stale, webhook shape: the payment is recorded, not ended as timed out", async () => {
    seedTx(webhookShape("REF1"), { updatedAt: STALE });
    await reconcileInFlightWaafiTransactions(INV);
    expect(txRow().status).toBe("COMPLETED");
    expect(payments()).toHaveLength(1);
    expect(alarms()).toHaveLength(0);
  });

  it("reconcile, stale, webhook shape, finalize keeps throwing: it stays in flight and each attempt writes WAAFI_RECONCILE_FINALIZE", async () => {
    seedTx(webhookShape("REF1"), { updatedAt: STALE });
    h.fault = true;
    await reconcileInFlightWaafiTransactions(INV);
    await reconcileInFlightWaafiTransactions(INV);
    expect(txRow().status).toBe("PROCESSING");
    expect(payments()).toHaveLength(0);
    expect(alarms().map((r) => r.operation)).toEqual(["WAAFI_RECONCILE_FINALIZE", "WAAFI_RECONCILE_FINALIZE"]);
  });

  it("poll (status endpoint), stale, webhook shape: the payment is recorded and returned COMPLETED", async () => {
    seedTx(webhookShape("REF1"), { updatedAt: STALE });
    const out = await adminStatus();
    expect(out.status).toBe(200);
    expect(out.body.data.status).toBe("COMPLETED");
    expect(txRow().status).toBe("COMPLETED");
    expect(payments()).toHaveLength(1);
  });

  it("the whole ledger case (ii): signed approval, finalize throws, then a stale reconcile: never ended, recorded once the fault clears", async () => {
    seedTx(awaiting("REF1"), { responseMsg: "RCS_SUCCESS" });
    h.fault = true;
    await expect(handleWaafiPayHppWebhook(signed())).rejects.toThrow();
    txRow().updatedAt = STALE;
    await reconcileInFlightWaafiTransactions(INV);
    expect(txRow().status).toBe("PROCESSING");
    h.fault = false;
    await reconcileInFlightWaafiTransactions(INV);
    expect(txRow().status).toBe("COMPLETED");
    expect(payments()).toHaveLength(1);
  });

  it("control: a stale row with no approval is still ended as timed out (5309, which ends as CANCELLED)", async () => {
    seedTx(awaiting("REF1"), { responseMsg: "RCS_SUCCESS", updatedAt: STALE });
    await reconcileInFlightWaafiTransactions(INV);
    expect(txRow().status).toBe("CANCELLED");
    expect(txRow().responseCode).toBe("5309");
    expect(alarms()).toHaveLength(0);
  });

  it("control: the refusal evidence { webhook, refused } is not read as an approval", async () => {
    seedTx({ webhook: { payment: { status: "APPROVED", amount: 1 } }, refused: "AMOUNT_MISMATCH" }, { updatedAt: STALE });
    await reconcileInFlightWaafiTransactions(INV);
    expect(txRow().status).toBe("CANCELLED");
    expect(txRow().responseCode).toBe("5309");
    expect(payments()).toHaveLength(0);
  });
});

/**
 * R-RC5-2 (ledger review of RC5 and RC6): the WAAFI_APPROVED_NOT_RECORDED rows
 * said "record it by hand". Followed while the transaction is still in flight,
 * that records the money twice: reconcile or poll records it again once the
 * cause is fixed. The text now says the system retries, not to record it by
 * hand, and to follow the runbook's T4 procedure. Only the text changes.
 */
describe("R-RC5-2: the WAAFI_APPROVED_NOT_RECORDED text never directs staff to record it by hand", () => {
  const BY_HAND = /or record it by hand|record it by hand if/i;
  const expectRetryText = (message: string) => {
    expect(message).not.toMatch(BY_HAND);
    expect(message).toContain("Do not record it by hand");
    expect(message).toContain("the system retries it (reconcile and poll) and records it once the cause is fixed");
    expect(message).toContain("a manual payment would be a second one");
    expect(message).toContain("Follow the runbook's T4 procedure (WaafiPay approvals stored but never recorded)");
  };

  it("FINALIZE_FAILED (the synchronous pay call): the amount and the cause are kept, and the instruction is the retry one", async () => {
    h.fault = true;
    h.purchase = async () => approved(h.db.all("waafiPayTransaction")[0].referenceId as string);
    await adminPay();
    const message = String(unrecorded()[0].errorMessage);
    expect(message).toContain("WaafiPay approved 100 USD (the synchronous pay call), but the payment could not be recorded: injected books posting fault.");
    expectRetryText(message);
  });

  it("FINALIZE_FAILED (the signed webhook): the same instruction", async () => {
    seedTx(awaiting("REF1"), { responseMsg: "RCS_SUCCESS" });
    h.fault = true;
    await expect(handleWaafiPayHppWebhook(signed())).rejects.toThrow();
    const message = String(unrecorded()[0].errorMessage);
    expect(message).toContain("(the signed webhook)");
    expectRetryText(message);
  });

  it("CANCEL_REFUSED: the refusal and the amount are kept, and the instruction is the retry one", async () => {
    seedTx(approved("REF1"));
    await adminCancel();
    const message = String(unrecorded()[0].errorMessage);
    expect(message).toContain("Cancel refused: WaafiPay approved 100 USD for this transaction, and no payment is recorded yet.");
    expectRetryText(message);
  });
});
