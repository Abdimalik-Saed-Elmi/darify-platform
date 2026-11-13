import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * M1 re-cut (round 4, Q4-4): a refused mismatched approval is TERMINAL.
 *
 * The signed HPP webhook refuses an approval whose amount (or currency) is not
 * the transaction's. That refusal moves the transaction to AMOUNT_REFUSED. It
 * does not stay PENDING or PROCESSING, where the unsigned legacy ?token=
 * callback (no signature, no amount), a poll, the reconcile or a synchronous
 * finalize could still turn it into a recorded payment.
 *
 * Every path refuses AMOUNT_REFUSED by the rule RC2 already applies to
 * CANCELLED and FAILED: nothing is recorded, and an approval that arrives
 * anyway leaves an append-only WAAFI_APPROVAL_REFUSED row. Unlike CANCELLED
 * and FAILED, not even the signed webhook re-opens it (R5-A1-1).
 */

const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));

vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));
vi.mock("@/services/rent-schedule.service", () => ({ syncRentScheduleFromInvoice: async () => undefined }));
vi.mock("@/services/waafipay-webhook.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/waafipay-webhook.service")>()),
  // The legacy callback is authenticated by its query-string token only.
  resolveCompanyWaafiSettings: async (input: { token?: string }) =>
    input.token === "legacy-token" ? { companyId: C, webhookSecret: "legacy-token", webhookSigningSecretEncrypted: null } : null,
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { waafiPayCallbackWebhook } from "@/controller/public/WaafiPayWebhookController";
import {
  cancelWaafiPayTransaction,
  finalizeWaafiPayTransaction,
  getWaafiPayTransactionStatus,
  handleWaafiPayHppWebhook,
  reconcileInFlightWaafiTransactions,
} from "./waafi-invoice-payment.service";
import { registerPmPaymentRail } from "./waafi-payment-rail";

// The books' webhook controller reaches pm through the payment-rail port (P2-1 slice 7, R9-25): plug pm's handler in, as the app's registration does.
registerPmPaymentRail();

const C = "000000000000000000000c01";
const INV = "000000000000000000000101";
const TEN = "000000000000000000000201";
const ACC = "000000000000000000000301";
const approved = (referenceId: string) => ({ responseCode: "2001", responseMsg: "Payment approved", params: { referenceId, state: "APPROVED", transactionId: "WP-1" } });
const declined = (referenceId: string) => ({ responseCode: "5310", responseMsg: "Customer declined the payment", params: { referenceId } });

function setup() {
  const db = new FakePrisma({ schema: true });
  h.db = db;
  db.seed("company", { id: C, name: "Co", currency: "USD", email: "c@x", phone: "1", country: "SO", city: "M", businessType: "PROPERTY_MANAGEMENT" });
  db.seed("account", { id: ACC, companyId: C, name: "EVC", code: "EVC", type: "MOBILE_MONEY", balance: 0, isDeleted: false, isActive: true });
  db.seed("invoice", {
    id: INV, companyId: C, invoiceNumber: "INV-25-0001", tenantId: TEN, unitId: "u1", buildingId: "b1", leaseId: "l1",
    totalAmount: 300, rentAmount: 300, securityDepositAmount: null, includesSecurityDeposit: false,
    waterAmount: null, electricityAmount: null, wasteAmount: null, paidAmount: 0, balance: 300, status: "PENDING",
    dueDate: new Date("2025-03-05T00:00:00Z"), invoiceDate: new Date("2025-03-01T00:00:00Z"),
    periodStartDate: new Date("2025-03-01T00:00:00Z"), periodEndDate: new Date("2025-03-31T00:00:00Z"), isDeleted: false,
  });
  // As probe W09 leaves it before the webhook: the provider answered "waiting for approval" (2001, PENDING state).
  db.seed("waafiPayTransaction", {
    referenceId: "REF1", amount: 100, currency: "USD", phone: "616", status: "PROCESSING", responseCode: "2001",
    companyId: C, invoiceId: INV, tenantId: TEN, rawResponse: { responseCode: "2001", params: { referenceId: "REF1", state: "PENDING" } },
  });
  return db;
}

const payments = () => h.db.all("financialPayment").filter((p) => p.gatewayReference === "REF1");
const txRow = () => h.db.all("waafiPayTransaction").find((t) => t.referenceId === "REF1")!;
const refusals = () => h.db.all("postingFailure").filter((r) => r.operation === "WAAFI_APPROVAL_REFUSED");
const balance = () => h.db.all("account").find((a) => a.id === ACC)!.balance;

/** POST /api/v1/webhooks/waafipay?token=… with the legacy (unsigned, amount-less) body. */
function legacyCallback(body: object) {
  let status = 200;
  const res = {
    status(c: number) {
      status = c;
      return res;
    },
    send: () => res,
    json: () => res,
  };
  const req = { method: "POST", query: { token: "legacy-token" }, body, headers: { "user-agent": "legacy" } };
  return Promise.resolve(waafiPayCallbackWebhook(req as unknown as Request, res as unknown as Response)).then(() => status);
}

/** The signed HPP authorization webhook, as the controller passes it on after verifying the signature. */
const hppWebhook = (amount: unknown, currency = "USD") => ({
  companyId: C,
  payload: { event: "authorization", merchant_uid: "M", payment: { status: "APPROVED", reference_id: "REF1", transaction_id: "WP-1", amount, currency } } as never,
  rawPayload: { amount } as never,
});

/** Probe W09: a signed approval for 1.00 against a 100 transaction. */
async function refuseForAmount() {
  const out = await handleWaafiPayHppWebhook(hppWebhook(1));
  expect(out.handled).toBe(false);
}

beforeEach(() => setup());

describe("M1-r2: the signed webhook's amount refusal is terminal", () => {
  it("a mismatched amount moves the transaction to AMOUNT_REFUSED, records nothing, and writes one refusal row", async () => {
    await refuseForAmount();
    expect(txRow().status).toBe("AMOUNT_REFUSED");
    expect(payments()).toHaveLength(0);
    expect(balance()).toBe(0);
    expect(refusals()).toEqual([
      expect.objectContaining({ companyId: C, sourceType: "WAAFI_PAY_TRANSACTION", sourceId: "REF1", errorName: "AMOUNT_MISMATCH" }),
    ]);
  });

  it("a mismatched currency is refused the same way", async () => {
    await handleWaafiPayHppWebhook(hppWebhook(100, "EUR"));
    expect(txRow().status).toBe("AMOUNT_REFUSED");
    expect(payments()).toHaveLength(0);
    expect(refusals()).toHaveLength(1);
  });
});

describe("M1-r2: no other path can finalize a refused transaction", () => {
  it("THE BYPASS: the unsigned legacy ?token= callback says 2001; no payment, still AMOUNT_REFUSED, and a second refusal row", async () => {
    await refuseForAmount();
    const code = await legacyCallback(approved("REF1"));
    expect(code).toBe(200);
    expect(payments()).toHaveLength(0);
    expect(balance()).toBe(0);
    expect(txRow().status).toBe("AMOUNT_REFUSED");
    expect(refusals().map((r) => r.errorName)).toEqual(["AMOUNT_MISMATCH", "LATE_APPROVAL_UNVERIFIED"]);
  });

  it("a legacy callback that says declined does not turn it into FAILED or CANCELLED", async () => {
    await refuseForAmount();
    await legacyCallback(declined("REF1"));
    expect(txRow().status).toBe("AMOUNT_REFUSED");
    expect(refusals()).toHaveLength(1);
  });

  it("a poll finds an approved provider answer stored on it, and records nothing", async () => {
    await refuseForAmount();
    // The stored answer says approved (as a legacy callback would have left it).
    txRow().rawResponse = approved("REF1");
    const polled = await getWaafiPayTransactionStatus("REF1");
    expect(polled?.status).toBe("AMOUNT_REFUSED");
    expect(payments()).toHaveLength(0);
  });

  it("the reconcile neither finalizes it nor auto-fails it when stale; the refusal row is unchanged", async () => {
    await refuseForAmount();
    const [row] = refusals();
    txRow().rawResponse = approved("REF1");
    txRow().updatedAt = new Date(Date.now() - 60 * 60 * 1000);
    await reconcileInFlightWaafiTransactions(INV);
    expect(payments()).toHaveLength(0);
    expect(txRow().status).toBe("AMOUNT_REFUSED");
    expect(txRow().responseMsg).toMatch(/does not match/);
    expect(refusals()).toEqual([row]);
  });

  it("a direct finalize (synchronous answer, or a poll or reconcile that raced the refusal) records nothing and leaves a refusal row", async () => {
    await refuseForAmount();
    const out = await finalizeWaafiPayTransaction("REF1", approved("REF1"));
    expect(out.status).toBe("AMOUNT_REFUSED");
    expect(out.financialPaymentId).toBeUndefined();
    expect(payments()).toHaveLength(0);
    expect(refusals().map((r) => r.errorName)).toEqual(["AMOUNT_MISMATCH", "LATE_APPROVAL_UNVERIFIED"]);
  });

  it("not even a later signed webhook with the right amount re-opens it (R5-A1-1)", async () => {
    await refuseForAmount();
    await handleWaafiPayHppWebhook(hppWebhook(100));
    expect(payments()).toHaveLength(0);
    expect(txRow().status).toBe("AMOUNT_REFUSED");
    expect(refusals().map((r) => r.errorName)).toEqual(["AMOUNT_MISMATCH", "AMOUNT_MISMATCH"]);
  });

  it("a re-delivered mismatched webhook keeps it AMOUNT_REFUSED and appends another row", async () => {
    await refuseForAmount();
    await refuseForAmount();
    expect(txRow().status).toBe("AMOUNT_REFUSED");
    expect(refusals()).toHaveLength(2);
  });

  it("staff cancel answers with AMOUNT_REFUSED and changes nothing", async () => {
    await refuseForAmount();
    const out = await cancelWaafiPayTransaction({ companyId: C, invoiceId: INV, referenceId: "REF1" });
    expect(out.status).toBe("AMOUNT_REFUSED");
    expect(txRow().status).toBe("AMOUNT_REFUSED");
  });
});

describe("M1-r2 controls: ordinary in-flight transactions are untouched", () => {
  it("the legacy callback still finalizes an ordinary PROCESSING transaction", async () => {
    await legacyCallback(approved("REF1"));
    expect(payments()).toHaveLength(1);
    expect(txRow().status).toBe("COMPLETED");
    expect(refusals()).toHaveLength(0);
  });

  it("the signed webhook with the right amount still records the payment", async () => {
    const out = await handleWaafiPayHppWebhook(hppWebhook(100));
    expect(out.handled).toBe(true);
    expect(payments()).toHaveLength(1);
    expect(txRow().status).toBe("COMPLETED");
    expect(refusals()).toHaveLength(0);
  });
});
