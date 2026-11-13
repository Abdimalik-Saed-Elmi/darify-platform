import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * Round 4 Q4-5 (brief 6 item 2): a WaafiPay overpayment leaves a durable,
 * append-only PostingFailure row (operation WAAFI_OVERPAYMENT), not only the
 * [WAAFI_OVERPAYMENT] log line. The payment is still recorded as before (the
 * money is already taken; the excess goes on rent, a Phase 1 item). Only the
 * finalize that creates the payment writes the row.
 */

const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma, logs: [] as string[] }));

vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({
  default: { error: (m: string) => void h.logs.push(m), warn: () => undefined, info: () => undefined },
}));
vi.mock("@/services/rent-schedule.service", () => ({ syncRentScheduleFromInvoice: async () => undefined }));
vi.mock("@/services/waafipay-webhook.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/waafipay-webhook.service")>()),
  resolveCompanyWaafiSettings: async (input: { token?: string }) =>
    input.token === "legacy-token" ? { companyId: C, webhookSecret: "legacy-token", webhookSigningSecretEncrypted: null } : null,
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { waafiPayCallbackWebhook } from "@/controller/public/WaafiPayWebhookController";
import { finalizeWaafiPayTransaction, handleWaafiPayHppWebhook } from "./waafi-invoice-payment.service";
import { registerPmPaymentRail } from "./waafi-payment-rail";

// The books' webhook controller reaches pm through the payment-rail port (P2-1 slice 7, R9-25): plug pm's handler in, as the app's registration does.
registerPmPaymentRail();

const C = "000000000000000000000c01";
const INV = "000000000000000000000101";
const TEN = "000000000000000000000201";
const ACC = "000000000000000000000301";
const approved = (referenceId: string) => ({ responseCode: "2001", responseMsg: "Payment approved", params: { referenceId, state: "APPROVED", transactionId: "WP-1" } });

/** An Invoice owing 300, and a WaafiPay transaction for `amount`. */
function setup(amount: number) {
  const db = new FakePrisma({ schema: true });
  h.db = db;
  h.logs = [];
  db.seed("company", { id: C, name: "Co", currency: "USD", email: "c@x", phone: "1", country: "SO", city: "M", businessType: "PROPERTY_MANAGEMENT" });
  db.seed("account", { id: ACC, companyId: C, name: "EVC", code: "EVC", type: "MOBILE_MONEY", balance: 0, isDeleted: false, isActive: true });
  db.seed("invoice", {
    id: INV, companyId: C, invoiceNumber: "INV-25-0001", tenantId: TEN, unitId: "u1", buildingId: "b1", leaseId: "l1",
    totalAmount: 300, rentAmount: 300, securityDepositAmount: null, includesSecurityDeposit: false,
    waterAmount: null, electricityAmount: null, wasteAmount: null, paidAmount: 0, balance: 300, status: "PENDING",
    dueDate: new Date("2025-03-05T00:00:00Z"), invoiceDate: new Date("2025-03-01T00:00:00Z"),
    periodStartDate: new Date("2025-03-01T00:00:00Z"), periodEndDate: new Date("2025-03-31T00:00:00Z"), isDeleted: false,
  });
  db.seed("waafiPayTransaction", {
    referenceId: "REF1", amount, currency: "USD", phone: "616", status: "PROCESSING",
    companyId: C, invoiceId: INV, tenantId: TEN, rawResponse: null,
  });
  return db;
}

const payments = () => h.db.all("financialPayment").filter((p) => p.gatewayReference === "REF1");
const overpayments = () => h.db.all("postingFailure").filter((r) => r.operation === "WAAFI_OVERPAYMENT");
const hppWebhook = (amount: number) => ({
  companyId: C,
  payload: { event: "authorization", merchant_uid: "M", payment: { status: "APPROVED", reference_id: "REF1", transaction_id: "WP-1", amount, currency: "USD" } } as never,
  rawPayload: {} as never,
});

function legacyCallback(body: object) {
  const res = { status: () => res, send: () => res, json: () => res };
  const req = { method: "POST", query: { token: "legacy-token" }, body, headers: { "user-agent": "legacy" } };
  return Promise.resolve(waafiPayCallbackWebhook(req as unknown as Request, res as unknown as Response));
}

beforeEach(() => setup(300));

describe("Q4-5: a WaafiPay overpayment leaves a durable row", () => {
  it("500 taken against 300 owed: the payment is recorded as before, AND one WAAFI_OVERPAYMENT row says what to settle", async () => {
    setup(500);
    const out = await handleWaafiPayHppWebhook(hppWebhook(500));
    expect(out.handled).toBe(true);
    expect(payments()).toEqual([expect.objectContaining({ amount: 500 })]);
    expect(overpayments()).toEqual([
      expect.objectContaining({ companyId: C, sourceType: "WAAFI_PAY_TRANSACTION", sourceId: "REF1", errorName: "OVERPAYMENT" }),
    ]);
    expect(overpayments()[0].errorMessage).toBe(
      "WaafiPay took 500.00 for INV-25-0001, which owed 300.00. The payment was recorded with the excess 200.00 on rent. " +
        "Settle the excess outside the system or hold it as credit; do not use the in-system WaafiPay refund until Phase 1.",
    );
    // The log line is still written too.
    const logLine = h.logs.find((l) => l.startsWith("[WAAFI_OVERPAYMENT] REF1: 500.00 taken"));
    expect(logLine).toBeDefined();
    // RC5 (ledger N1): neither directs staff to the in-system refund, which
    // (known-bugs row 11) moves the Owner's rent into Company Other Income.
    for (const text of [String(overpayments()[0].errorMessage), logLine!]) {
      expect(text).not.toMatch(/refund the excess/i);
    }
    expect(logLine).toContain("settle the excess outside the system");
  });

  it("a re-delivered approval (or a racing poll) finds the payment and adds no second row", async () => {
    setup(500);
    await handleWaafiPayHppWebhook(hppWebhook(500));
    await finalizeWaafiPayTransaction("REF1", approved("REF1"));
    await finalizeWaafiPayTransaction("REF1", approved("REF1"));
    expect(payments()).toHaveLength(1);
    expect(overpayments()).toHaveLength(1);
  });

  it("the row does not depend on the path: the legacy callback finalizing an in-flight overpaid transaction writes it too", async () => {
    setup(450);
    await legacyCallback(approved("REF1"));
    expect(payments()).toHaveLength(1);
    expect(overpayments()).toEqual([expect.objectContaining({ sourceId: "REF1", errorName: "OVERPAYMENT" })]);
  });

  it("controls: the exact amount, an underpayment, and an excess inside the 0.02 allocation tolerance write no row", async () => {
    for (const amount of [300, 120, 300.01]) {
      setup(amount);
      await handleWaafiPayHppWebhook(hppWebhook(amount));
      expect(payments()).toHaveLength(1);
      expect(overpayments()).toHaveLength(0);
    }
  });
});
