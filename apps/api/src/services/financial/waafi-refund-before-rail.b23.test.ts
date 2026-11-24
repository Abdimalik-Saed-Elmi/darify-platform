import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A REFUND IS REFUSED BEFORE THE PROVIDER IS TOLD TO REFUND.
 *
 * Found by the independent money review of `c2bf90d`, in that commit's own change.
 *
 * `refundPaymentInBooks` now asserts the books are open before it writes anything, which is right. But
 * in `refundWaafiPayPayment` that assertion lives inside the database transaction — **eighty lines
 * after `reversePurchase` has really refunded the money at WaafiPay**. For a Payment dated before the
 * Books Start Date the outcome was:
 *
 *   the provider refunded; the transaction rolled back; the Payment still PAID; no cash row; no
 *   journal entry; and **no alarm**, because the `WAAFI_APPROVED_NOT_RECORDED` machinery covers
 *   approvals and cancels, not refunds.
 *
 * Before that commit the refund was recorded wrongly. After it, not at all — and the operator, told
 * "cannot be recorded or changed", would reasonably press the button again.
 *
 * WHY THIS FILE EXISTS RATHER THAN A CASE IN THE RENT-POSTINGS SUITE. The reviewer measured it: moving
 * the assertion to *after* the cash write leaves all 21 of those tests green, because FakePrisma's
 * `$transaction` works on a snapshot and commits only on success. "No cash moved" is satisfied by
 * rollback alone and says nothing about where the check sits. **Inside one transaction the position is
 * immaterial; the thing that is not transactional is the rail**, and that is what this pins.
 */
const h = vi.hoisted(() => ({
  db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
  reversals: [] as unknown[],
}));

vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));
/** The rail. Calling it means real money has moved at the provider. */
/* The credentials are READ FROM THE DATABASE, not mocked: `isWaafiPayConfigured` lives in the file
   under test, so a module mock cannot reach it. Seeding the row is also the more faithful thing. */
vi.mock("@/utils/sms-credentials-crypto", async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>().catch(() => ({}));
  return { ...real, decryptSmsSecret: () => "test-api-key" };
});
vi.mock("@/services/waafipay.service", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/services/waafipay.service")>();
  return {
    ...real,
    reversePurchase: async (args: unknown) => {
      h.reversals.push(args);
      return { responseCode: "2001", params: { state: "APPROVED" } };
    },
  };
});

import { FakePrisma } from "@/test-support/fake-prisma";
import { refundWaafiPayPayment } from "@/services/financial/waafi-invoice-payment.service";

const C = "665f0000000000000000c001";
const PAY = "665f0000000000000000p001";
const day = (d: string) => new Date(`${d}T00:00:00.000Z`);

/** The books open on 1 October; the Payment is dated 15 September, so it is before the start. */
function seed() {
  h.reversals = [];
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Hamar Homes", currency: "USD", isActive: true, isDeleted: false });
  h.db.seed("booksSettings", { companyId: C, booksStartDate: day("2026-10-01"), chartVersion: 0, lastManualJournalNumber: 0 });
  h.db.seed("financialPayment", {
    id: PAY,
    companyId: C,
    amount: 500,
    paidAt: day("2026-09-15"),
    status: "PAID",
    receiptNumber: "R-OLD",
    isDeleted: false,
    tenantId: "t1",
    paymentMonth: "2026-09",
    paymentMethodId: "pm1",
    accountId: "bank",
  });
  h.db.seed("paymentMethod", { id: "pm1", companyId: C, name: "WaafiPay", isDeleted: false });
  h.db.seed("tenant", { id: "t1", companyId: C, displayName: "Hodan", isDeleted: false });
  h.db.seed("companyWaafiPaySettings", {
    companyId: C,
    merchantUid: "M1",
    apiUserId: "U1",
    apiKeyEncrypted: "enc",
    environment: "PRODUCTION",
  });
  h.db.seed("waafiPayTransaction", {
    id: "wx1",
    companyId: C,
    financialPaymentId: PAY,
    status: "COMPLETED",
    waafiRequestId: "WAAFI-REQ-1",
    rawResponse: { params: { transactionId: "TX-1" } },
    isDeleted: false,
  });
}

beforeEach(() => seed());

describe("a WaafiPay refund of a pre-start Payment", () => {
  it("PLANTED: is refused, and the provider is never told to refund", async () => {
    await expect(
      refundWaafiPayPayment({ companyId: C, paymentId: PAY, refundAmount: 500 } as never),
    ).rejects.toThrow(/Books Start Date/);

    expect(
      h.reversals,
      "the rail must not have been called - money at the provider cannot be rolled back",
    ).toHaveLength(0);

    const payment = (h.db.all("financialPayment") as Array<Record<string, unknown>>)[0];
    expect(payment.status, "and the Payment is untouched").toBe("PAID");
  });
});
