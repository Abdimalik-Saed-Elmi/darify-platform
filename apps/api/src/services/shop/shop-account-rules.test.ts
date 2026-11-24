import { describe, expect, it } from "vitest";
import {
  buildShopAccountRows,
  planShopAccountPayment,
  planShopSaleVoid,
  shopAccountBalance,
} from "./shop-account-rules";

const now = new Date("2026-10-05T12:00:00Z");

describe("shopAccountBalance", () => {
  it("is what was owed on sales minus Shop Account payments", () => {
    expect(shopAccountBalance({ owed: 12.5, paid: 2.25 })).toBe(10.25);
    expect(shopAccountBalance({ owed: null, paid: null })).toBe(0);
    expect(shopAccountBalance({ owed: 0.3, paid: 0.1 + 0.2 })).toBe(0);
  });
});

describe("planShopAccountPayment", () => {
  const base = { balance: 10, paidIntoAccountId: "cash", paymentMethodId: "evc", now };

  it("plans a payment up to what is owed", () => {
    expect(planShopAccountPayment({ ...base, amount: "4.5" })).toEqual({
      amount: 4.5,
      balanceAfter: 5.5,
      paidIntoAccountId: "cash",
      paymentMethodId: "evc",
      paidAt: now,
    });
    expect(planShopAccountPayment({ ...base, amount: 10 }).balanceAfter).toBe(0);
  });

  it("refuses zero, nonsense, or more than is owed", () => {
    expect(() => planShopAccountPayment({ ...base, amount: 0 })).toThrow(
      "Payment amount must be greater than zero",
    );
    expect(() => planShopAccountPayment({ ...base, amount: "abc" })).toThrow(
      "Payment amount must be greater than zero",
    );
    expect(() => planShopAccountPayment({ ...base, amount: 10.01 })).toThrow(
      "Payment cannot be more than the $10.00 owed on the Shop Account",
    );
    expect(() => planShopAccountPayment({ ...base, balance: 0, amount: 1 })).toThrow(
      "Payment cannot be more than the $0.00 owed",
    );
  });

  it("requires the Cash & Bank Account and the payment method", () => {
    expect(() => planShopAccountPayment({ ...base, amount: 1, paidIntoAccountId: "" })).toThrow(
      'Choose the Cash & Bank Account it was "Paid into"',
    );
    expect(() => planShopAccountPayment({ ...base, amount: 1, paymentMethodId: null })).toThrow(
      "Choose the payment method",
    );
  });

  it("takes a past date, refuses a future one", () => {
    const paidAt = "2026-10-01T08:00:00Z";
    expect(planShopAccountPayment({ ...base, amount: 1, paidAt }).paidAt).toEqual(new Date(paidAt));
    expect(() => planShopAccountPayment({ ...base, amount: 1, paidAt: "2026-10-06T12:00:00Z" })).toThrow(
      "Payment date cannot be in the future",
    );
  });
});

describe("buildShopAccountRows", () => {
  it("joins per-Tenant sums into rows, Tenants with no payments included", () => {
    const rows = buildShopAccountRows({
      tenants: [
        { id: "t2", displayName: "Bilan", contactEmail: null, contactPhone: null },
        { id: "t1", displayName: "Amina", contactEmail: "a@x", contactPhone: null },
      ],
      saleSums: [
        { tenantId: "t1", saleCount: 3, grandTotal: 30, amountPaid: 10, amountOwed: 20 },
        { tenantId: "t2", saleCount: 1, grandTotal: 5, amountPaid: 5, amountOwed: 0 },
      ],
      paymentSums: [{ tenantId: "t1", amount: 12.5 }],
    });
    expect(rows.map((r) => [r.tenant.id, r.saleCount, r.totalPayments, r.outstandingBalance])).toEqual([
      ["t1", 3, 12.5, 7.5],
      ["t2", 1, 0, 0],
    ]);
    expect(rows[0]).toMatchObject({ totalSales: 30, totalPaidOnSales: 10, totalOwedOnSales: 20 });
  });
});

describe("planShopSaleVoid", () => {
  const sale = {
    status: "COMPLETED" as const,
    voidedAt: null,
    amountPaid: 4,
    amountOwed: 3,
    paidIntoAccountId: "cash",
    cashAndBankTransactionId: "tx1",
    linesWithoutDraws: 0,
  };

  it("reverses the cash paid and removes the amount owed", () => {
    expect(planShopSaleVoid({ sale, reason: "  Wrong item ", shopAccountBalance: 3, now })).toEqual({
      reason: "Wrong item",
      voidedAt: now,
      reverseCash: { accountId: "cash", amount: 4 },
      owedRemoved: 3,
      shopAccountBalanceAfter: 0,
    });
  });

  it("a Shop Account sale moves no cash; a fully paid one leaves the Shop Account alone", () => {
    const credit = { ...sale, amountPaid: 0, paidIntoAccountId: null, cashAndBankTransactionId: null };
    expect(planShopSaleVoid({ sale: credit, reason: "x", shopAccountBalance: 9, now }).reverseCash).toBeNull();
    const paid = { ...sale, amountOwed: 0 };
    expect(planShopSaleVoid({ sale: paid, reason: "x", shopAccountBalance: 0, now })).toMatchObject({
      owedRemoved: 0,
      shopAccountBalanceAfter: 0,
    });
  });

  it("needs a reason and refuses a second void", () => {
    expect(() => planShopSaleVoid({ sale, reason: "  ", shopAccountBalance: 3, now })).toThrow(
      "A reason is required to void a sale",
    );
    expect(() =>
      planShopSaleVoid({ sale: { ...sale, status: "VOIDED" }, reason: "x", shopAccountBalance: 3, now }),
    ).toThrow("This sale is already voided");
    expect(() =>
      planShopSaleVoid({ sale: { ...sale, voidedAt: now }, reason: "x", shopAccountBalance: 3, now }),
    ).toThrow("This sale is already voided");
  });

  it("refuses when the owed amount was already paid off (the Shop Account would go into credit)", () => {
    expect(() => planShopSaleVoid({ sale, reason: "x", shopAccountBalance: 1, now })).toThrow(
      "the Tenant has already paid $2.00 of this sale's $3.00 on their Shop Account",
    );
  });

  it("refuses a sale from before Stock Batches", () => {
    expect(() =>
      planShopSaleVoid({ sale: { ...sale, linesWithoutDraws: 1 }, reason: "x", shopAccountBalance: 3, now }),
    ).toThrow("recorded before Stock Batches");
  });
});
