import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * RC4 (ledger review of the M1 re-cut, release condition 1): AMOUNT_REFUSED is
 * terminal under a race, not just in sequence.
 *
 * Each writer below reads the transaction while it is PENDING or PROCESSING,
 * and later writes its status. If the signed webhook's amount refusal commits
 * between that read and that write, the write must not overwrite
 * AMOUNT_REFUSED. Each test makes the refusal land at exactly that point: the
 * code under test gets the stale in-flight copy from its first read, while the
 * stored row is already AMOUNT_REFUSED.
 *
 * The synchronous purchase answer is the one that matters most: written
 * unconditionally, it puts the refused transaction back in flight, where the
 * unsigned legacy callback can finalize it (the Q4-4 bypass).
 */

type Hook = (model: string, method: string, real: () => Promise<unknown>) => Promise<unknown>;
const h = vi.hoisted(() => ({
  db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
  hook: null as Hook | null,
  purchase: null as null | (() => Promise<unknown>),
}));

vi.mock("@/lib/prisma", () => ({
  // The global client, with one interception point: h.hook sees every model call.
  default: new Proxy(
    {},
    {
      get: (_t, prop) => {
        const target = (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop];
        if (typeof prop !== "string" || prop.startsWith("$") || !target || typeof target !== "object") return target;
        return new Proxy(target as Record<string, unknown>, {
          get: (delegate, method) => {
            const fn = delegate[method as string];
            if (typeof fn !== "function") return fn;
            return (args: unknown) => {
              const real = () => (fn as (a: unknown) => Promise<unknown>).call(delegate, args);
              return h.hook ? h.hook(prop, String(method), real) : real();
            };
          },
        });
      },
    },
  ),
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
  // The provider's synchronous purchase answer; the test decides what happens while it is awaited.
  initiatePurchase: async () => h.purchase!(),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { waafiPayCallbackWebhook } from "@/controller/public/WaafiPayWebhookController";
import {
  cancelWaafiPayTransaction,
  finalizeWaafiPayTransaction,
  getWaafiPayTransactionStatus,
  handleWaafiPayHppWebhook,
  initiateInvoiceWaafiPayment,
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
const awaiting = (referenceId: string) => ({ responseCode: "2001", responseMsg: "RCS_SUCCESS", params: { referenceId, state: "PENDING" } });
const declined = (referenceId: string) => ({ responseCode: "5310", responseMsg: "Customer declined the payment", params: { referenceId } });
const STALE = new Date("2020-01-01T00:00:00Z");

function setup(raw: object = awaiting("REF1"), updatedAt?: Date) {
  const db = new FakePrisma({ schema: true });
  h.db = db;
  h.hook = null;
  h.purchase = null;
  db.seed("company", { id: C, name: "Co", currency: "USD", email: "c@x", phone: "1", country: "SO", city: "M", businessType: "PROPERTY_MANAGEMENT" });
  db.seed("account", { id: ACC, companyId: C, name: "EVC", code: "EVC", type: "MOBILE_MONEY", balance: 0, isDeleted: false, isActive: true });
  db.seed("invoice", {
    id: INV, companyId: C, invoiceNumber: "INV-25-0001", tenantId: TEN, unitId: "u1", buildingId: "b1", leaseId: "l1",
    totalAmount: 300, rentAmount: 300, securityDepositAmount: null, includesSecurityDeposit: false,
    waterAmount: null, electricityAmount: null, wasteAmount: null, paidAmount: 0, balance: 300, status: "PENDING",
    allowWaafiPay: true,
    dueDate: new Date("2025-03-05T00:00:00Z"), invoiceDate: new Date("2025-03-01T00:00:00Z"),
    periodStartDate: new Date("2025-03-01T00:00:00Z"), periodEndDate: new Date("2025-03-31T00:00:00Z"), isDeleted: false,
  });
  db.seed("waafiPayTransaction", {
    referenceId: "REF1", amount: 100, currency: "USD", phone: "616", status: "PROCESSING", responseCode: (raw as { responseCode: string }).responseCode,
    companyId: C, invoiceId: INV, tenantId: TEN, rawResponse: raw, ...(updatedAt ? { updatedAt } : {}),
  });
  return db;
}

const txRow = (ref = "REF1") => h.db.all("waafiPayTransaction").find((t) => t.referenceId === ref)!;
const payments = () => h.db.all("financialPayment");
const refusals = () => h.db.all("postingFailure").filter((r) => r.operation === "WAAFI_APPROVAL_REFUSED");

/** The signed HPP webhook reporting 1.00 against the transaction's 100 (probe W09's shape). */
const mismatch = (referenceId: string) => ({
  companyId: C,
  payload: { event: "authorization", merchant_uid: "M", payment: { status: "APPROVED", reference_id: referenceId, transaction_id: "WP-1", amount: 1, currency: "USD" } } as never,
  rawPayload: { amount: 1 } as never,
});

/**
 * The race: the first `waafiPayTransaction.<method>` call by the code under test
 * returns its (in-flight) result, and the signed webhook's amount refusal
 * commits before that code goes on to write.
 */
function refusalLandsAfterFirstRead(method: "findUnique" | "findMany", referenceId = "REF1") {
  const seen: unknown[] = [];
  h.hook = async (model, m, real) => {
    const out = await real();
    if (model === "waafiPayTransaction" && m === method) {
      h.hook = null;
      seen.push(out);
      await handleWaafiPayHppWebhook(mismatch(referenceId));
      expect(txRow(referenceId).status).toBe("AMOUNT_REFUSED");
    }
    return out;
  };
  return seen;
}

/** POST /api/v1/webhooks/waafipay?token=… (the unsigned legacy callback). */
function legacyCallback(body: object) {
  const res = { status: () => res, send: () => res, json: () => res };
  const req = { method: "POST", query: { token: "legacy-token" }, body, headers: { "user-agent": "legacy" } };
  return waafiPayCallbackWebhook(req as unknown as Request, res as unknown as Response);
}

beforeEach(() => setup());

describe("RC4 condition 1: markWaafiTransactionTerminal is a compare-and-set", () => {
  it("reconcile, failure-code branch: a refusal after its read survives", async () => {
    setup(declined("REF1"));
    const seen = refusalLandsAfterFirstRead("findMany");
    await reconcileInFlightWaafiTransactions(INV);
    expect((seen[0] as Array<{ status: string }>)[0].status).toBe("PROCESSING");
    expect(txRow().status).toBe("AMOUNT_REFUSED");
    expect(txRow().responseMsg).toMatch(/does not match/);
  });

  it("reconcile, stale auto-fail: a refusal after its read survives", async () => {
    setup(awaiting("REF1"), STALE);
    refusalLandsAfterFirstRead("findMany");
    await reconcileInFlightWaafiTransactions(INV);
    expect(txRow().status).toBe("AMOUNT_REFUSED");
  });

  it("poll, failure-code branch: the refusal survives, and the poll answers AMOUNT_REFUSED", async () => {
    setup(declined("REF1"));
    refusalLandsAfterFirstRead("findUnique");
    const polled = await getWaafiPayTransactionStatus("REF1");
    expect(txRow().status).toBe("AMOUNT_REFUSED");
    expect(polled?.status).toBe("AMOUNT_REFUSED");
  });

  it("poll, stale auto-fail: the refusal survives, and the poll answers AMOUNT_REFUSED", async () => {
    setup(awaiting("REF1"), STALE);
    refusalLandsAfterFirstRead("findUnique");
    const polled = await getWaafiPayTransactionStatus("REF1");
    expect(txRow().status).toBe("AMOUNT_REFUSED");
    expect(polled?.status).toBe("AMOUNT_REFUSED");
  });

  it("cancel: the refusal survives, and cancel answers AMOUNT_REFUSED", async () => {
    refusalLandsAfterFirstRead("findUnique");
    const out = await cancelWaafiPayTransaction({ companyId: C, invoiceId: INV, referenceId: "REF1" });
    expect(txRow().status).toBe("AMOUNT_REFUSED");
    expect(out.status).toBe("AMOUNT_REFUSED");
  });

  it("then a later signed approval for the right amount still records nothing", async () => {
    setup(declined("REF1"));
    refusalLandsAfterFirstRead("findMany");
    await reconcileInFlightWaafiTransactions(INV);
    await handleWaafiPayHppWebhook({ ...mismatch("REF1"), payload: { event: "authorization", merchant_uid: "M", payment: { status: "APPROVED", reference_id: "REF1", transaction_id: "WP-1", amount: 100, currency: "USD" } } as never });
    expect(payments()).toHaveLength(0);
    expect(txRow().status).toBe("AMOUNT_REFUSED");
  });
});

describe("RC4 condition 1: finalize's failure branch is a compare-and-set", () => {
  it("a failure answer read before the refusal does not overwrite AMOUNT_REFUSED", async () => {
    refusalLandsAfterFirstRead("findUnique");
    const out = await finalizeWaafiPayTransaction("REF1", declined("REF1"));
    expect(txRow().status).toBe("AMOUNT_REFUSED");
    expect(out.status).toBe("AMOUNT_REFUSED");
  });
});

describe("RC4 condition 1: the synchronous purchase answer is a compare-and-set", () => {
  /** The signed webhook's refusal arrives while the purchase call is still waiting for its answer. */
  function purchaseAnswersAfterRefusal(answer: (ref: string) => object) {
    h.purchase = async () => {
      const tx = h.db.all("waafiPayTransaction").find((t) => t.referenceId !== "REF1")!;
      await handleWaafiPayHppWebhook(mismatch(tx.referenceId as string));
      expect(tx.status).toBe("AMOUNT_REFUSED");
      return answer(tx.referenceId as string);
    };
  }
  const fresh = () => h.db.all("waafiPayTransaction").find((t) => t.referenceId !== "REF1")!;

  beforeEach(() => {
    // Nothing else in flight on the invoice, so a new attempt may start.
    txRow().status = "CANCELLED";
  });

  it("an 'awaiting approval' answer does not put the refused transaction back in flight", async () => {
    purchaseAnswersAfterRefusal(awaiting);
    const out = await initiateInvoiceWaafiPayment({ companyId: C, invoiceId: INV, tenantId: TEN, phone: "252616000000", amount: 100 });
    expect(fresh().status).toBe("AMOUNT_REFUSED");
    expect(out.status).toBe("AMOUNT_REFUSED");
  });

  it("THE BYPASS: so the unsigned legacy callback still can't finalize it afterwards", async () => {
    purchaseAnswersAfterRefusal(awaiting);
    await initiateInvoiceWaafiPayment({ companyId: C, invoiceId: INV, tenantId: TEN, phone: "252616000000", amount: 100 });
    await legacyCallback(approved(fresh().referenceId as string));
    expect(payments()).toHaveLength(0);
    expect(fresh().status).toBe("AMOUNT_REFUSED");
  });

  it("an 'approved' answer does not complete it or record a payment, and initiate does not answer COMPLETED", async () => {
    purchaseAnswersAfterRefusal(approved);
    const out = await initiateInvoiceWaafiPayment({ companyId: C, invoiceId: INV, tenantId: TEN, phone: "252616000000", amount: 100 });
    expect(payments()).toHaveLength(0);
    expect(fresh().status).toBe("AMOUNT_REFUSED");
    expect(out.status).toBe("AMOUNT_REFUSED");
    expect(out.financialPaymentId).toBeUndefined();
    // The synchronous approval is refused like any unsigned late approval, and leaves its own row.
    expect(refusals().map((r) => r.errorName)).toEqual(["AMOUNT_MISMATCH", "LATE_APPROVAL_UNVERIFIED"]);
  });

  it("a failure answer does not overwrite AMOUNT_REFUSED", async () => {
    purchaseAnswersAfterRefusal(declined);
    const out = await initiateInvoiceWaafiPayment({ companyId: C, invoiceId: INV, tenantId: TEN, phone: "252616000000", amount: 100 });
    expect(fresh().status).toBe("AMOUNT_REFUSED");
    expect(out.status).toBe("AMOUNT_REFUSED");
  });

  it("a purchase call that throws does not overwrite AMOUNT_REFUSED with FAILED", async () => {
    h.purchase = async () => {
      await handleWaafiPayHppWebhook(mismatch(fresh().referenceId as string));
      throw new Error("WaafiPay timed out");
    };
    await expect(
      initiateInvoiceWaafiPayment({ companyId: C, invoiceId: INV, tenantId: TEN, phone: "252616000000", amount: 100 }),
    ).rejects.toThrow("WaafiPay timed out");
    expect(fresh().status).toBe("AMOUNT_REFUSED");
  });
});

describe("RC4 condition 1 (F-W2): only the path that records the payment writes COMPLETED", () => {
  beforeEach(() => {
    txRow().status = "CANCELLED";
  });

  it("an approved synchronous answer whose recording throws leaves the row in flight, not COMPLETED without a payment", async () => {
    h.purchase = async () => approved(h.db.all("waafiPayTransaction").find((t) => t.referenceId !== "REF1")!.referenceId as string);
    // Recording fails: no Cash & Bank account to deposit into.
    h.db.state.collections.set("account", []);
    await expect(
      initiateInvoiceWaafiPayment({ companyId: C, invoiceId: INV, tenantId: TEN, phone: "252616000000", amount: 100 }),
    ).rejects.toThrow();
    const row = h.db.all("waafiPayTransaction").find((t) => t.referenceId !== "REF1")!;
    expect(payments()).toHaveLength(0);
    expect(row.status).toBe("PROCESSING");
    expect(row.financialPaymentId ?? null).toBeNull();
  });

  it("an amount refusal between the synchronous approval and its recording wins: no payment, AMOUNT_REFUSED", async () => {
    h.purchase = async () => approved(h.db.all("waafiPayTransaction").find((t) => t.referenceId !== "REF1")!.referenceId as string);
    // The refusal commits right after the synchronous answer is written, before finalize reads.
    let armed = false;
    h.hook = async (model, m, real) => {
      if (model === "waafiPayTransaction" && m === "updateMany" && !armed) {
        armed = true;
        const out = await real();
        h.hook = null;
        await handleWaafiPayHppWebhook(mismatch(h.db.all("waafiPayTransaction").find((t) => t.referenceId !== "REF1")!.referenceId as string));
        return out;
      }
      return real();
    };
    const out = await initiateInvoiceWaafiPayment({ companyId: C, invoiceId: INV, tenantId: TEN, phone: "252616000000", amount: 100 });
    expect(payments()).toHaveLength(0);
    expect(out.status).toBe("AMOUNT_REFUSED");
    expect(h.db.all("waafiPayTransaction").find((t) => t.referenceId !== "REF1")!.status).toBe("AMOUNT_REFUSED");
  });
});

describe("RC4 condition 1 controls: with no race, every writer behaves as before", () => {
  it("reconcile still fails a declined in-flight transaction", async () => {
    setup(declined("REF1"));
    await reconcileInFlightWaafiTransactions(INV);
    expect(txRow().status).toBe("CANCELLED");
  });

  it("poll still auto-fails a stale one as CANCELLED", async () => {
    setup(awaiting("REF1"), STALE);
    const polled = await getWaafiPayTransactionStatus("REF1");
    expect(polled?.status).toBe("CANCELLED");
    expect(txRow().status).toBe("CANCELLED");
  });

  it("cancel still cancels", async () => {
    const out = await cancelWaafiPayTransaction({ companyId: C, invoiceId: INV, referenceId: "REF1" });
    expect(out.status).toBe("CANCELLED");
    expect(txRow().status).toBe("CANCELLED");
  });

  it("finalize still records a failure answer", async () => {
    const out = await finalizeWaafiPayTransaction("REF1", declined("REF1"));
    expect(out.status).toBe("CANCELLED");
    expect(txRow().status).toBe("CANCELLED");
  });

  it("the synchronous answer still sets PROCESSING, and an approved one still completes", async () => {
    txRow().status = "CANCELLED";
    h.purchase = async () => awaiting(h.db.all("waafiPayTransaction").find((t) => t.referenceId !== "REF1")!.referenceId as string);
    const out = await initiateInvoiceWaafiPayment({ companyId: C, invoiceId: INV, tenantId: TEN, phone: "252616000000", amount: 100 });
    expect(out.status).toBe("PROCESSING");
    setup();
    txRow().status = "CANCELLED";
    h.purchase = async () => approved(h.db.all("waafiPayTransaction").find((t) => t.referenceId !== "REF1")!.referenceId as string);
    const done = await initiateInvoiceWaafiPayment({ companyId: C, invoiceId: INV, tenantId: TEN, phone: "252616000000", amount: 100 });
    expect(done.status).toBe("COMPLETED");
    expect(payments()).toHaveLength(1);
  });
});

/** The signed HPP webhook for the transaction's own amount (100). */
const signedApproval = (referenceId: string) => ({
  companyId: C,
  payload: { event: "authorization", merchant_uid: "M", payment: { status: "APPROVED", reference_id: referenceId, transaction_id: "WP-2", amount: 100, currency: "USD" } } as never,
  rawPayload: { amount: 100 } as never,
});

describe("RC4 condition 2 (R5-A1-5a): a signed amount refusal binds whatever the status", () => {
  for (const status of ["CANCELLED", "FAILED"] as const) {
    it(`a mismatch on a ${status} transaction moves it to AMOUNT_REFUSED and leaves the row`, async () => {
      txRow().status = status;
      await handleWaafiPayHppWebhook(mismatch("REF1"));
      expect(txRow().status).toBe("AMOUNT_REFUSED");
      expect(payments()).toHaveLength(0);
      expect(refusals().map((r) => r.errorName)).toEqual(["AMOUNT_MISMATCH"]);
    });

    it(`after a mismatch on ${status}, a signed approval for the right amount records nothing and appends a row`, async () => {
      txRow().status = status;
      await handleWaafiPayHppWebhook(mismatch("REF1"));
      await handleWaafiPayHppWebhook(signedApproval("REF1"));
      expect(payments()).toHaveLength(0);
      expect(txRow().status).toBe("AMOUNT_REFUSED");
      expect(refusals().map((r) => r.errorName)).toEqual(["AMOUNT_MISMATCH", "AMOUNT_MISMATCH"]);
    });
  }

  it("control: without a mismatch, a signed approval on CANCELLED is still recorded (RC2's late approval)", async () => {
    txRow().status = "CANCELLED";
    await handleWaafiPayHppWebhook(signedApproval("REF1"));
    expect(payments()).toHaveLength(1);
    expect(txRow().status).toBe("COMPLETED");
  });

  it("COMPLETED is never touched: a mismatch after the payment keeps COMPLETED and the payment, and leaves the row", async () => {
    await handleWaafiPayHppWebhook(signedApproval("REF1"));
    const paid = { ...txRow() };
    expect(paid.status).toBe("COMPLETED");
    await handleWaafiPayHppWebhook(mismatch("REF1"));
    expect(txRow().status).toBe("COMPLETED");
    expect(txRow().financialPaymentId).toBe(paid.financialPaymentId);
    expect(payments()).toHaveLength(1);
    expect(refusals().map((r) => r.errorName)).toEqual(["AMOUNT_MISMATCH"]);
  });
});
