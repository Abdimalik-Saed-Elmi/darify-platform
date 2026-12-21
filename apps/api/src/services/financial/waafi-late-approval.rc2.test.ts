import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * Release conditions 2 and 4 (ledger review of M1, 2026-11-06).
 *
 * RC2: an approval that arrives after the transaction was CANCELLED or FAILED
 * (staff cancel, stale auto-fail) records a payment ONLY on the signed,
 * amount-checked HPP webhook path. Every other path (the legacy ?token=
 * callback, which has no signature and no amount; a poll or reconcile that
 * races a terminal status) leaves it final, as before M1.
 *
 * Condition 4: a refused late approval and a refused mismatched approval each
 * leave a durable PostingFailure row (operation WAAFI_APPROVAL_REFUSED) that
 * staff reconcile, which the stale auto-fail does not overwrite.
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
  finalizeWaafiPayTransaction,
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

function setup(opts: { status?: string; updatedAt?: Date } = {}) {
  const db = new FakePrisma({ schema: true });
  h.db = db;
  db.seed("company", { id: C, name: "Co", currency: "USD", email: "c@x", phone: "1", country: "SO", city: "M" });
  db.seed("account", { id: ACC, companyId: C, name: "EVC", code: "EVC", type: "MOBILE_MONEY", balance: 0, isDeleted: false, isActive: true });
  db.seed("invoice", {
    id: INV, companyId: C, invoiceNumber: "INV-25-0001", tenantId: TEN, unitId: "u1", buildingId: "b1", leaseId: "l1",
    totalAmount: 300, rentAmount: 300, securityDepositAmount: null, includesSecurityDeposit: false,
    waterAmount: null, electricityAmount: null, wasteAmount: null, paidAmount: 0, balance: 300, status: "PENDING",
    dueDate: new Date("2025-03-05T00:00:00Z"), invoiceDate: new Date("2025-03-01T00:00:00Z"),
    periodStartDate: new Date("2025-03-01T00:00:00Z"), periodEndDate: new Date("2025-03-31T00:00:00Z"), isDeleted: false,
  });
  db.seed("waafiPayTransaction", {
    referenceId: "REF1", amount: 100, currency: "USD", phone: "616", status: opts.status ?? "PROCESSING",
    companyId: C, invoiceId: INV, tenantId: TEN, rawResponse: null, ...(opts.updatedAt ? { updatedAt: opts.updatedAt } : {}),
  });
  return db;
}

const payments = () => h.db.all("financialPayment").filter((p) => p.gatewayReference === "REF1");
const txRow = () => h.db.all("waafiPayTransaction").find((t) => t.referenceId === "REF1")!;
const refusals = () => h.db.all("postingFailure").filter((r) => r.operation === "WAAFI_APPROVAL_REFUSED");

/** POST /api/v1/webhooks/waafipay?token=… with the old callback's body: no signature, no amount. */
function unsignedCallback(body: object) {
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

const hppWebhook = (amount: unknown) => ({
  companyId: C,
  payload: { event: "authorization", merchant_uid: "M", payment: { status: "APPROVED", reference_id: "REF1", transaction_id: "WP-1", amount, currency: "USD" } } as never,
  rawPayload: {} as never,
});

beforeEach(() => setup());

describe("RC2: an unverified late approval leaves the transaction final", () => {
  for (const status of ["CANCELLED", "FAILED"]) {
    it(`${status}: the callback without a signature is refused; a poll that finds an approval records no payment, and leaves a refusal row`, async () => {
      setup({ status });
      expect(await unsignedCallback(approved("REF1"))).toBe(403);
      expect(refusals()).toEqual([]);
      await finalizeWaafiPayTransaction("REF1", approved("REF1"));
      expect(payments()).toHaveLength(0);
      expect(txRow().status).toBe(status);
      expect(h.db.all("account").find((a) => a.id === ACC)!.balance).toBe(0);
      expect(refusals()).toEqual([
        expect.objectContaining({ companyId: C, sourceType: "WAAFI_PAY_TRANSACTION", sourceId: "REF1", errorName: "LATE_APPROVAL_UNVERIFIED" }),
      ]);
    });
  }

  it("a poll or reconcile finalize that races a terminal status records nothing, and leaves a refusal row", async () => {
    setup({ status: "FAILED" });
    const out = await finalizeWaafiPayTransaction("REF1", approved("REF1"));
    expect(out.status).toBe("FAILED");
    expect(payments()).toHaveLength(0);
    expect(refusals()).toHaveLength(1);
  });

  it("the signed, amount-checked HPP webhook still records a late approval (M1, W10), with no refusal row", async () => {
    setup({ status: "CANCELLED" });
    const out = await handleWaafiPayHppWebhook(hppWebhook(100));
    expect(out.handled).toBe(true);
    expect(payments()).toHaveLength(1);
    expect(txRow().status).toBe("COMPLETED");
    expect(refusals()).toHaveLength(0);
  });

  it("control: an approval still finalizes an in-flight (PROCESSING) transaction, as before M1", async () => {
    await finalizeWaafiPayTransaction("REF1", approved("REF1"));
    expect(payments()).toHaveLength(1);
    expect(refusals()).toHaveLength(0);
  });
});

describe("condition 4: a refused mismatched approval leaves a durable record", () => {
  it("the HPP webhook for 1.00 against 100 writes a refusal row, and the stale auto-fail does not remove or change it", async () => {
    setup({ updatedAt: new Date(Date.now() - 60 * 60 * 1000) });
    await handleWaafiPayHppWebhook(hppWebhook(1));
    expect(payments()).toHaveLength(0);
    const [row] = refusals();
    expect(row).toMatchObject({ companyId: C, sourceType: "WAAFI_PAY_TRANSACTION", sourceId: "REF1", errorName: "AMOUNT_MISMATCH" });
    expect(row.errorMessage).toMatch(/1 .*100/);

    // Round 4 Q4-4: the refusal is terminal (AMOUNT_REFUSED), so the stale
    // auto-fail no longer reaches the transaction at all, and the row is unchanged.
    h.db.all("waafiPayTransaction")[0].updatedAt = new Date(Date.now() - 60 * 60 * 1000);
    await reconcileInFlightWaafiTransactions(INV);
    expect(txRow().status).toBe("AMOUNT_REFUSED");
    expect(txRow().responseMsg).toMatch(/does not match/);
    expect(refusals()).toEqual([row]);
  });
});
