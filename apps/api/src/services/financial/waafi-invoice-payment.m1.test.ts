import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * M1 (Tier 2, ADR-034; backend-money #20-22): one WaafiPay transaction gives
 * at most one payment, an approval after a cancel or auto-fail is recorded,
 * the webhook amount is checked, and the rent-overpay exemption covers only the
 * gateway payment being recorded.
 *
 * The global prisma client is an in-memory FakePrisma whose transactions abort
 * the later writer with a write conflict, as MongoDB does.
 */

const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));

vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));
vi.mock("@/services/rent-schedule.service", () => ({ syncRentScheduleFromInvoice: async () => undefined }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { assertNotOverpaid } from "@/services/financial/rent-postings.service";
import {
  finalizeWaafiPayTransaction,
  handleWaafiPayHppWebhook,
} from "./waafi-invoice-payment.service";
import { truncateWaafiAmount, webhookAmountMatches } from "@/services/waafipay.service";

const C = "000000000000000000000c01";
const INV = "000000000000000000000101";
const TEN = "000000000000000000000201";
const ACC = "000000000000000000000301";
const approved = (referenceId: string) => ({ responseCode: "2001", responseMsg: "Payment approved", params: { referenceId, state: "APPROVED", transactionId: "WP-1" } });

function setup(opts: { status?: string; amount?: number; balance?: number } = {}) {
  const db = new FakePrisma({ schema: true });
  h.db = db;
  db.seed("company", { id: C, name: "Co", currency: "USD", email: "c@x", phone: "1", country: "SO", city: "M" });
  db.seed("account", { id: ACC, companyId: C, name: "EVC", code: "EVC", type: "MOBILE_MONEY", balance: 0, isDeleted: false, isActive: true });
  const balance = opts.balance ?? 300;
  db.seed("invoice", {
    id: INV, companyId: C, invoiceNumber: "INV-25-0001", tenantId: TEN, unitId: "u1", buildingId: "b1", leaseId: "l1",
    totalAmount: 300, rentAmount: 300, securityDepositAmount: null, includesSecurityDeposit: false,
    waterAmount: null, electricityAmount: null, wasteAmount: null, paidAmount: 300 - balance, balance, status: "PENDING",
    dueDate: new Date("2025-03-05T00:00:00Z"), invoiceDate: new Date("2025-03-01T00:00:00Z"),
    periodStartDate: new Date("2025-03-01T00:00:00Z"), periodEndDate: new Date("2025-03-31T00:00:00Z"), isDeleted: false,
  });
  db.seed("waafiPayTransaction", {
    referenceId: "REF1", amount: opts.amount ?? 100, currency: "USD", phone: "616", status: opts.status ?? "PROCESSING",
    companyId: C, invoiceId: INV, tenantId: TEN, rawResponse: null,
  });
  return db;
}

const payments = () => h.db.all("financialPayment").filter((p) => p.gatewayReference === "REF1");
const txRow = () => h.db.all("waafiPayTransaction").find((t) => t.referenceId === "REF1")!;

beforeEach(() => setup());

describe("M1: one WaafiPay transaction, at most one payment", () => {
  it("two finalizes at once (webhook + poll) record exactly one payment", async () => {
    const [a, b] = await Promise.all([finalizeWaafiPayTransaction("REF1", approved("REF1")), finalizeWaafiPayTransaction("REF1", approved("REF1"))]);
    expect(payments()).toHaveLength(1);
    expect(a.financialPaymentId).toBe(b.financialPaymentId);
    expect(txRow()).toMatchObject({ status: "COMPLETED", financialPaymentId: payments()[0].id });
    expect(h.db.all("account").find((x) => x.id === ACC)!.balance).toBe(100);
  });

  it("a finalize after the payment exists records nothing more", async () => {
    await finalizeWaafiPayTransaction("REF1", approved("REF1"));
    const again = await finalizeWaafiPayTransaction("REF1", approved("REF1"));
    expect(again.alreadyCompleted).toBe(true);
    expect(payments()).toHaveLength(1);
  });
});

describe("M1: approval after a cancel or auto-fail", () => {
  for (const status of ["CANCELLED", "FAILED"]) {
    it(`${status}, then the signed, amount-checked webhook says approved: the payment is recorded`, async () => {
      setup({ status });
      // RC2: only that path passes lateApprovalVerified (waafi-late-approval.rc2.test.ts covers the rest).
      const out = await finalizeWaafiPayTransaction("REF1", approved("REF1"), { lateApprovalVerified: true });
      expect(out.status).toBe("COMPLETED");
      expect(payments()).toHaveLength(1);
      expect(payments()[0].amount).toBe(100);
    });
    it(`${status}, with no fresh approval: stays ${status}, nothing recorded`, async () => {
      setup({ status });
      const out = await finalizeWaafiPayTransaction("REF1");
      expect(out.status).toBe(status);
      expect(payments()).toHaveLength(0);
    });
  }
});

describe("M1: the webhook amount is checked", () => {
  const webhook = (amount: unknown, currency = "USD") => ({
    companyId: C,
    payload: { event: "authorization", merchant_uid: "M", payment: { status: "APPROVED", reference_id: "REF1", transaction_id: "WP-1", amount, currency } } as never,
    rawPayload: {} as never,
  });

  it("an approval for a different amount records nothing, and the refusal is terminal (Q4-4)", async () => {
    const out = await handleWaafiPayHppWebhook(webhook(1));
    expect(out.handled).toBe(false);
    expect(payments()).toHaveLength(0);
    expect(txRow().status).toBe("AMOUNT_REFUSED");
  });
  it("an approval in another currency records nothing", async () => {
    await handleWaafiPayHppWebhook(webhook(100, "SOS"));
    expect(payments()).toHaveLength(0);
  });
  it("an approval for the transaction's amount records the payment", async () => {
    await handleWaafiPayHppWebhook(webhook(100));
    expect(payments()).toHaveLength(1);
  });
  it("webhookAmountMatches: missing or non-numeric amounts do not match; cents noise does", () => {
    expect(webhookAmountMatches({ amount: 100, currency: "USD" }, {})).toBe(false);
    expect(webhookAmountMatches({ amount: 100, currency: "USD" }, { amount: "abc" })).toBe(false);
    expect(webhookAmountMatches({ amount: 100, currency: "USD" }, { amount: "100.00", currency: "usd" })).toBe(true);
    expect(webhookAmountMatches({ amount: 0.3, currency: "USD" }, { amount: 0.1 + 0.2 })).toBe(true);
  });
  it("truncateWaafiAmount: whole cents stay themselves, anything between them goes down", () => {
    for (let cents = 0; cents <= 200_000; cents++) if (truncateWaafiAmount(cents / 100) !== cents / 100) expect.fail(`${cents / 100} became ${truncateWaafiAmount(cents / 100)}`);
    expect([19.99, 0.29, 1.15, 4.35, 8_500_000.07].map(truncateWaafiAmount)).toEqual([19.99, 0.29, 1.15, 4.35, 8_500_000.07]);
    expect([0.009, 19.999, 1.1499, 33.333333].map(truncateWaafiAmount)).toEqual([0, 19.99, 1.14, 33.33]);
  });
});

describe("M1: the overpay check applies to every payment but the gateway one being recorded", () => {
  it("a manual payment on an Invoice that already has a gateway payment is refused if it overpays rent", async () => {
    setup({ balance: 300 });
    await finalizeWaafiPayTransaction("REF1", approved("REF1")); // 100 of 300, gateway
    h.db.seed("financialPayment", {
      companyId: C, invoiceId: INV, tenantId: TEN, unitId: "u1", amount: 250, accountId: ACC, paidAt: new Date("2025-03-18T09:00:01Z"),
      receiptNumber: "MANUAL-1", status: "PAID", isDeleted: false, allocatedRent: 250,
    });
    await expect(assertNotOverpaid(h.db.direct, C, INV)).rejects.toThrow(/billed only/);
    // The gateway payment itself may still put an excess on rent (the money is already taken).
    await expect(assertNotOverpaid(h.db.direct, C, INV, { allowRentOver: true })).resolves.toBeUndefined();
  });
});
