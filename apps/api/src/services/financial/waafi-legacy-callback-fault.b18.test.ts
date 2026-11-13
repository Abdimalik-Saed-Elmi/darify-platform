import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * Brief 18 (ledger review of P2-1 slice 7, finding F2): a database error on
 * the legacy `?token=` WaafiPay callback is caught by the handler.
 *
 * Before: `waafiPayCallbackWebhook` ended with `return handleLegacyCallback(…)`
 * and no `await`, so an unexpected error inside it (the row read, the write of
 * the provider's answer, the finalize) was not seen by the handler's own
 * catch. It left the handler as a rejected promise. Express 4 drops the
 * promise a route handler returns, so no answer was sent and the rejection was
 * unhandled, which stops a Node process.
 *
 * Now the call is awaited: the error is logged and answered 500 (the handler's
 * existing error path), the provider delivers again, and nothing about the
 * money changes: the approval is stored on the row before finalize runs, the
 * WAAFI_APPROVED_NOT_RECORDED row is written, the row stays in flight.
 *
 * The handler is called here as Express calls it: the promise it returns is
 * dropped, and the test waits for the answer. A listener counts unhandled
 * rejections. The global prisma client is an in-memory FakePrisma; the
 * database error is injected at the client (a transaction that cannot start,
 * a read that fails).
 */

const h = vi.hoisted(() => ({
  db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
  errors: [] as unknown[][],
  /** Every `prisma.$transaction` rejects: the database is unreachable while the Payment is recorded. */
  failTransaction: false,
  /** `prisma.waafiPayTransaction.findUnique` rejects: the database is unreachable when the row is read. */
  failLookup: false,
}));

vi.mock("@/lib/prisma", () => ({
  default: new Proxy(
    {},
    {
      get: (_t, prop) => {
        if (prop === "$transaction" && h.failTransaction) {
          return async () => {
            throw new Error("database timed out");
          };
        }
        const real = (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop];
        if (prop === "waafiPayTransaction" && h.failLookup) {
          return {
            ...(real as Record<string, unknown>),
            findUnique: async () => {
              throw new Error("database unreachable");
            },
          };
        }
        return real;
      },
    },
  ),
}));
vi.mock("@/utils/logger", () => ({
  default: { error: (...args: unknown[]) => void h.errors.push(args), warn: () => undefined, info: () => undefined },
}));
vi.mock("@/services/rent-schedule.service", () => ({ syncRentScheduleFromInvoice: async () => undefined }));
vi.mock("@/services/waafipay-webhook.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/waafipay-webhook.service")>()),
  resolveCompanyWaafiSettings: async (input: { token?: string }) =>
    input.token === "legacy-token" ? { companyId: C, webhookSecret: "legacy-token", webhookSigningSecretEncrypted: null } : null,
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { waafiPayCallbackWebhook } from "@/controller/public/WaafiPayWebhookController";
import { registerBooksModulePorts } from "@/routes/books-module-ports";

// The controller reaches pm through the payment-rail port: plug the modules in, as the app does.
registerBooksModulePorts();

const C = "000000000000000000000c01";
const INV = "000000000000000000000101";
const TEN = "000000000000000000000201";
const ACC = "000000000000000000000301";
const approved = (referenceId: string) => ({ responseCode: "2001", responseMsg: "Payment approved", params: { referenceId, state: "APPROVED", transactionId: "WP-1" } });

const unhandled: unknown[] = [];
const onUnhandled = (reason: unknown) => void unhandled.push(reason);
/** Long enough for Node to report a rejection nobody handled. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 25));

beforeEach(() => {
  const db = new FakePrisma({ schema: true });
  h.db = db;
  h.errors.length = 0;
  h.failTransaction = false;
  h.failLookup = false;
  unhandled.length = 0;
  process.on("unhandledRejection", onUnhandled);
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
    referenceId: "REF1", amount: 100, currency: "USD", phone: "616", status: "PROCESSING",
    companyId: C, invoiceId: INV, tenantId: TEN, rawResponse: null,
  });
});

afterEach(() => {
  process.off("unhandledRejection", onUnhandled);
});

const payments = () => h.db.all("financialPayment").filter((p) => p.gatewayReference === "REF1");
const txRow = () => h.db.all("waafiPayTransaction").find((t) => t.referenceId === "REF1")!;
const unrecorded = () => h.db.all("postingFailure").filter((r) => r.operation === "WAAFI_APPROVED_NOT_RECORDED");
const balance = () => h.db.all("account").find((a) => a.id === ACC)!.balance;
const handlerErrors = () => h.errors.filter((args) => args[0] === "waafiPayCallbackWebhook").map((args) => (args[1] as Error).message);

/**
 * POST /api/v1/webhooks/waafipay/callback?token=… as Express 4 calls a route handler: the promise
 * the handler returns is dropped. Resolves with the status once an answer is sent, or with null
 * when none was sent within `waitMs`.
 */
function legacyCallbackAsExpressCallsIt(body: object, waitMs = 3000): Promise<number | null> {
  return new Promise((resolve) => {
    let status = 200;
    const timer = setTimeout(() => resolve(null), waitMs);
    const answered = () => {
      clearTimeout(timer);
      resolve(status);
    };
    const res = {
      status(c: number) {
        status = c;
        return res;
      },
      send() {
        answered();
        return res;
      },
      json() {
        answered();
        return res;
      },
    };
    const req = { method: "POST", query: { token: "legacy-token" }, body, headers: { "user-agent": "legacy" } };
    void waafiPayCallbackWebhook(req as unknown as Request, res as unknown as Response);
  });
}

describe("Brief 18 (P21S7-F2): a database error on the legacy WaafiPay callback is caught by the handler", () => {
  it("the database fails while the Payment is recorded: answered 500 and logged, no unhandled rejection, the approval stored and alarmed; delivered again, it is recorded once", async () => {
    h.failTransaction = true;
    expect(await legacyCallbackAsExpressCallsIt(approved("REF1"))).toBe(500);
    await settle();
    expect(unhandled).toEqual([]);
    expect(handlerErrors()).toEqual(["database timed out"]);

    // The money side is as it was before the await: nothing recorded, the approval kept for the retry, the alarm row written.
    expect(payments()).toHaveLength(0);
    expect(balance()).toBe(0);
    expect(txRow().status).toBe("PROCESSING");
    expect(txRow().rawResponse).toMatchObject({ responseCode: "2001", params: { state: "APPROVED" } });
    expect(unrecorded().map((r) => [r.sourceId, r.errorName])).toEqual([["REF1", "FINALIZE_FAILED"]]);
    expect(String(unrecorded()[0].errorMessage)).toContain("(the legacy callback)");
    expect(String(unrecorded()[0].errorMessage)).toContain("database timed out");

    // The provider delivers again (it was answered 500) once the database is back: one Payment, no more.
    h.failTransaction = false;
    expect(await legacyCallbackAsExpressCallsIt(approved("REF1"))).toBe(200);
    expect(payments()).toHaveLength(1);
    expect(payments()[0]).toMatchObject({ amount: 100, invoiceId: INV, companyId: C });
    expect(txRow().status).toBe("COMPLETED");
    expect(balance()).toBe(100);
    expect(await legacyCallbackAsExpressCallsIt(approved("REF1"))).toBe(200);
    expect(payments()).toHaveLength(1);
    expect(balance()).toBe(100);
    await settle();
    expect(unhandled).toEqual([]);
  });

  it("the database fails when the transaction row is read: answered 500 and logged, no unhandled rejection, nothing written", async () => {
    h.failLookup = true;
    expect(await legacyCallbackAsExpressCallsIt(approved("REF1"))).toBe(500);
    await settle();
    expect(unhandled).toEqual([]);
    expect(handlerErrors()).toEqual(["database unreachable"]);
    expect(payments()).toHaveLength(0);
    expect(txRow()).toMatchObject({ status: "PROCESSING", rawResponse: null });
    expect(h.db.all("postingFailure")).toHaveLength(0);

    h.failLookup = false;
    expect(await legacyCallbackAsExpressCallsIt(approved("REF1"))).toBe(200);
    expect(payments()).toHaveLength(1);
    expect(txRow().status).toBe("COMPLETED");
  });

  it("the handler's promise itself never rejects on a database error (what Express would otherwise drop)", async () => {
    h.failTransaction = true;
    const res = { status: () => res, send: () => res, json: () => res };
    const req = { method: "POST", query: { token: "legacy-token" }, body: approved("REF1"), headers: { "user-agent": "legacy" } };
    await expect(waafiPayCallbackWebhook(req as unknown as Request, res as unknown as Response)).resolves.toBeDefined();
  });

  it("control: with no fault the callback records the Payment and answers 200, as before", async () => {
    expect(await legacyCallbackAsExpressCallsIt(approved("REF1"))).toBe(200);
    expect(payments()).toHaveLength(1);
    expect(h.db.all("postingFailure")).toHaveLength(0);
    expect(handlerErrors()).toEqual([]);
    await settle();
    expect(unhandled).toEqual([]);
  });
});
