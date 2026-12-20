import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * Brief 17, P2-1 slice 7, R9-25 (a): the books' WaafiPay webhook controller no
 * longer imports pm. It hands the event to the handler registered for the
 * transaction's kind on the payment-rail port.
 *
 * Two things are pinned here, through the real controller:
 * - with the app's registration, an approval becomes a recorded Payment
 *   exactly as before, and pm's refusals are where they were (the amount
 *   check on a signed approval);
 * - with NO handler registered, the webhook is answered 500 and nothing is
 *   written: no Payment, no change to the transaction, no "processed" event
 *   row. The provider's re-delivery, once the handler is registered, records
 *   the Payment. An approval is never acknowledged and dropped.
 *
 * The global prisma client is an in-memory FakePrisma, as in the M1 suites.
 */

const h = vi.hoisted(() => ({
  db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
  errors: [] as unknown[][],
}));

vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({
  default: { error: (...args: unknown[]) => void h.errors.push(args), warn: () => undefined, info: () => undefined },
}));
vi.mock("@/services/rent-schedule.service", () => ({ syncRentScheduleFromInvoice: async () => undefined }));
vi.mock("@/services/waafipay-webhook.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/waafipay-webhook.service")>()),
  // The legacy callback is authenticated by its token; the signed webhook by its merchant and signature.
  resolveCompanyWaafiSettings: async (input: { token?: string; merchantUid?: string }) =>
    input.token === "legacy-token"
      ? { companyId: C, webhookSecret: "legacy-token", webhookSigningSecretEncrypted: null }
      : input.merchantUid === "M"
        ? { companyId: C, webhookSecret: "legacy-token", webhookSigningSecretEncrypted: "encrypted" }
        : null,
  decryptWebhookSigningSecret: () => "signing-secret",
  // The signature itself is the rail's own check and is not what this suite is about.
  verifyWaafiPayWebhookSignature: () => ({ ok: true as const }),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { waafiPayCallbackWebhook } from "@/controller/public/WaafiPayWebhookController";
import { registerBooksModulePorts } from "@/routes/books-module-ports";
import {
  assertPaymentRailKindsHandled,
  PAYMENT_RAIL_KIND,
  PAYMENT_RAIL_KINDS,
  paymentRailHandler,
  paymentRailKindOf,
  registerPaymentRailHandler,
  resetPaymentRailHandlersForTests,
} from "@/services/books/ports/payment-rail-port";
import { rentInvoicePaymentRail } from "./waafi-payment-rail";

const C = "000000000000000000000c01";
const INV = "000000000000000000000101";
const TEN = "000000000000000000000201";
const ACC = "000000000000000000000301";
const approved = (referenceId: string) => ({ responseCode: "2001", responseMsg: "Payment approved", params: { referenceId, state: "APPROVED", transactionId: "WP-1" } });

function setup() {
  const db = new FakePrisma({ schema: true });
  h.db = db;
  h.errors.length = 0;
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
    referenceId: "REF1", amount: 100, currency: "USD", phone: "616", status: "PROCESSING",
    companyId: C, invoiceId: INV, tenantId: TEN, rawResponse: null,
  });
  return db;
}

const payments = () => h.db.all("financialPayment").filter((p) => p.gatewayReference === "REF1");
const txRow = () => h.db.all("waafiPayTransaction").find((t) => t.referenceId === "REF1")!;
const refusals = () => h.db.all("postingFailure").filter((r) => r.operation === "WAAFI_APPROVAL_REFUSED");
const processedEvents = () => h.db.all("waafiPayWebhookEvent");
const balance = () => h.db.all("account").find((a) => a.id === ACC)!.balance;

function answer() {
  const out = { status: 200 };
  const res = {
    status(c: number) {
      out.status = c;
      return res;
    },
    send: () => res,
    json: () => res,
  };
  return { out, res: res as unknown as Response };
}

/** POST /api/v1/webhooks/waafipay?token=… with the old callback's body: no signature, no amount. */
async function unsignedCallback(body: object): Promise<number> {
  const { out, res } = answer();
  const req = { method: "POST", query: { token: "legacy-token" }, body, headers: { "user-agent": "legacy" } };
  await waafiPayCallbackWebhook(req as unknown as Request, res);
  return out.status;
}

/** POST /api/v1/webhooks/waafipay with a signed HPP authorization event. */
async function signedWebhook(amount: unknown, eventId = "evt-1"): Promise<number> {
  const { out, res } = answer();
  const body = { event: "authorization", merchant_uid: "M", payment: { status: "APPROVED", reference_id: "REF1", transaction_id: "WP-1", amount, currency: "USD" } };
  const req = { method: "POST", query: {}, body, headers: { "user-agent": "WaafiPay", "x-webhook-event-id": eventId } };
  await waafiPayCallbackWebhook(req as unknown as Request, res);
  return out.status;
}

beforeEach(() => {
  setup();
  resetPaymentRailHandlersForTests();
});

describe("R9-25: the port itself", () => {
  it("the app's registration handles every kind; pm takes the one kind there is; it is idempotent", () => {
    expect(PAYMENT_RAIL_KINDS).toEqual(["RENT_INVOICE"]);
    expect(() => assertPaymentRailKindsHandled()).toThrow(/no payment-rail handler registered for RENT_INVOICE/);
    registerBooksModulePorts();
    registerBooksModulePorts();
    expect(() => assertPaymentRailKindsHandled()).not.toThrow();
    expect(paymentRailHandler(PAYMENT_RAIL_KIND.RENT_INVOICE)).toMatchObject({ area: "pm", kind: "RENT_INVOICE" });
    expect(paymentRailHandler(PAYMENT_RAIL_KIND.RENT_INVOICE)).toBe(rentInvoicePaymentRail);
  });

  it("a kind with no handler throws, naming it; a second area on a kind and an unknown kind are refused", () => {
    expect(() => paymentRailHandler(PAYMENT_RAIL_KIND.RENT_INVOICE)).toThrow(/no payment-rail handler registered for RENT_INVOICE/);
    registerBooksModulePorts();
    expect(() => registerPaymentRailHandler({ ...rentInvoicePaymentRail, area: "assoc" })).toThrow(/already handled by pm: one handler per kind/);
    expect(() => registerPaymentRailHandler({ ...rentInvoicePaymentRail, area: "assoc", kind: "LEVY" as never })).toThrow(/not among PAYMENT_RAIL_KINDS/);
    // Still pm's.
    expect(paymentRailHandler(PAYMENT_RAIL_KIND.RENT_INVOICE).area).toBe("pm");
  });

  it("every transaction on the rail today is a rent Invoice's", () => {
    expect(paymentRailKindOf({ referenceId: "REF1" })).toBe("RENT_INVOICE");
    expect(paymentRailKindOf()).toBe("RENT_INVOICE");
  });
});

describe("R9-25: with the app's registration, the webhook records the Payment as before", () => {
  beforeEach(() => registerBooksModulePorts());

  it("a callback without a signature: 403, no Payment, the transaction untouched", async () => {
    expect(await unsignedCallback(approved("REF1"))).toBe(403);
    expect(payments()).toHaveLength(0);
    expect(txRow()).toMatchObject({ status: "PROCESSING", rawResponse: null });
    expect(balance()).toBe(0);
  });

  it("the signed webhook for the right amount: 200, one Payment, the event recorded as processed; delivered again, nothing more", async () => {
    expect(await signedWebhook(100)).toBe(200);
    expect(payments()).toHaveLength(1);
    expect(txRow().status).toBe("COMPLETED");
    expect(processedEvents().map((e) => e.eventId)).toEqual(["evt-1"]);
    expect(await signedWebhook(100)).toBe(200);
    expect(payments()).toHaveLength(1);
    expect(balance()).toBe(100);
  });

  it("the signed webhook for another amount is still refused by pm where it was: AMOUNT_REFUSED, no Payment, the refusal row", async () => {
    expect(await signedWebhook(1)).toBe(200);
    expect(payments()).toHaveLength(0);
    expect(txRow().status).toBe("AMOUNT_REFUSED");
    expect(refusals()).toHaveLength(1);
    expect(balance()).toBe(0);
  });
});

describe("R9-25: a webhook that arrives before the modules are registered fails loudly and drops nothing", () => {
  it("the signed webhook: 500, no Payment, the event NOT recorded as processed; the same event delivered again after registration is recorded", async () => {
    expect(await signedWebhook(100, "evt-9")).toBe(500);
    expect(payments()).toHaveLength(0);
    expect(txRow()).toMatchObject({ status: "PROCESSING", rawResponse: null });
    expect(processedEvents()).toHaveLength(0);
    expect(h.errors).toHaveLength(1);
    expect(String((h.errors[0][1] as Error).message)).toMatch(/no payment-rail handler registered for RENT_INVOICE/);

    registerBooksModulePorts();
    expect(await signedWebhook(100, "evt-9")).toBe(200);
    expect(payments()).toHaveLength(1);
    expect(txRow().status).toBe("COMPLETED");
    expect(processedEvents().map((e) => e.eventId)).toEqual(["evt-9"]);
  });
});
