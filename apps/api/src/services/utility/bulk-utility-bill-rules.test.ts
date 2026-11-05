import { describe, expect, it } from "vitest";
import {
  assertBulkBillCancellable,
  bulkBillTotals,
  cancelledPeriodKey,
  isBulkBillOverdue,
  periodsOverlap,
  planBulkBillPayment,
  planBulkUtilityBill,
  planBuyingSettings,
  sellingRateOf,
  suggestedBulkBillTotal,
  utilityMargin,
  type BulkBillProvider,
} from "./bulk-utility-bill-rules";

const day = (d: string) => new Date(`${d}T00:00:00Z`);
const electricity: BulkBillProvider = {
  id: "uc1",
  type: "ELECTRICITY",
  isOwnCompanyUtility: true,
  buyingRate: 0.3,
  unitLabel: "kWh",
  supplierId: "beco",
};
const waste: BulkBillProvider = { ...electricity, id: "uc3", type: "WASTE", buyingRate: 120, unitLabel: null };
const september = { periodStart: day("2026-09-01"), periodEnd: day("2026-09-30") };

describe("utilityMargin", () => {
  it("shows the ticket's example: buy 0.30, sell 0.40 → 0.10 per kWh (33%)", () => {
    expect(utilityMargin({ sellingRate: 0.4, buyingRate: 0.3 })).toEqual({
      margin: 0.1,
      marginPct: 33.33,
      sellingBelowBuying: false,
    });
  });

  it("warns when the selling rate is below the buying rate", () => {
    const m = utilityMargin({ sellingRate: 0.25, buyingRate: 0.3 });
    expect(m?.sellingBelowBuying).toBe(true);
    expect(m?.margin).toBe(-0.05);
    expect(m?.marginPct).toBe(-16.67);
  });

  it("is null until both rates are set; % is null on a zero buying rate", () => {
    expect(utilityMargin({ sellingRate: 0.4, buyingRate: null })).toBeNull();
    expect(utilityMargin({ sellingRate: undefined, buyingRate: 0.3 })).toBeNull();
    expect(utilityMargin({ sellingRate: 1, buyingRate: 0 })?.marginPct).toBeNull();
  });

  it("selling rate is ratePerUnit for metered, the flat fee for waste", () => {
    expect(sellingRateOf({ type: "WATER", ratePerUnit: 1.2, fixedAmount: 5 })).toBe(1.2);
    expect(sellingRateOf({ type: "WASTE", ratePerUnit: 1.2, fixedAmount: 5 })).toBe(5);
  });

  it("buying settings: blank clears, negatives and junk are refused", () => {
    expect(planBuyingSettings({ buyingRate: "" })).toEqual({ buyingRate: null });
    expect(planBuyingSettings({ buyingRate: "0.3" })).toEqual({ buyingRate: 0.3 });
    expect(() => planBuyingSettings({ buyingRate: -1 })).toThrow(/negative/);
    expect(() => planBuyingSettings({ buyingRate: "abc" })).toThrow(/number/);
  });
});

describe("planBulkUtilityBill", () => {
  it("pre-fills usage × buying rate for electricity", () => {
    const plan = planBulkUtilityBill(electricity, { ...september, usage: 10000 });
    expect(plan).toMatchObject({
      utilityType: "ELECTRICITY",
      usage: 10000,
      unitLabel: "kWh",
      buyingRate: 0.3,
      suggestedTotal: 3000,
      totalAmount: 3000,
      balance: 3000,
      supplierId: "beco",
      periodKey: "2026-09-01..2026-09-30",
    });
  });

  it("lets staff correct the total to the paper bill (taxes, fees)", () => {
    const plan = planBulkUtilityBill(electricity, { ...september, usage: 10000, totalAmount: "3150.50" });
    expect(plan.suggestedTotal).toBe(3000);
    expect(plan.totalAmount).toBe(3150.5);
  });

  it("waste takes just an amount, pre-filled from the per-Building buying rate", () => {
    const plan = planBulkUtilityBill(waste, { ...september, usage: 999 });
    expect(plan).toMatchObject({ usage: null, unitLabel: null, suggestedTotal: 120, totalAmount: 120 });
    expect(planBulkUtilityBill(waste, { ...september, totalAmount: 95 }).totalAmount).toBe(95);
  });

  it("without a buying rate the total must be typed", () => {
    const noRate = { ...electricity, buyingRate: null };
    expect(() => planBulkUtilityBill(noRate, { ...september, usage: 500 })).toThrow(/no buying rate/);
    expect(planBulkUtilityBill(noRate, { ...september, usage: 500, totalAmount: 200 })).toMatchObject({
      suggestedTotal: null,
      totalAmount: 200,
    });
  });

  it("refuses external providers, missing usage, bad periods and zero totals", () => {
    expect(() => planBulkUtilityBill({ ...electricity, isOwnCompanyUtility: false }, { ...september, usage: 1 })).toThrow(
      /in-house/,
    );
    expect(() => planBulkUtilityBill(electricity, { ...september })).toThrow(/usage/);
    expect(() => planBulkUtilityBill(electricity, { ...september, usage: -5 })).toThrow(/negative/);
    expect(() =>
      planBulkUtilityBill(electricity, { periodStart: day("2026-09-30"), periodEnd: day("2026-09-01"), usage: 1 }),
    ).toThrow(/on or after/);
    expect(() => planBulkUtilityBill(electricity, { ...september, usage: 0 })).toThrow(/more than zero/);
    expect(() => planBulkUtilityBill(waste, { ...september, totalAmount: 0 })).toThrow(/more than zero/);
  });

  it("a typed Supplier overrides the provider's", () => {
    expect(planBulkUtilityBill(electricity, { ...september, usage: 1, supplierId: "other" }).supplierId).toBe("other");
  });

  it("suggested total helper", () => {
    expect(suggestedBulkBillTotal("WATER", 1.25, 80)).toBe(100);
    expect(suggestedBulkBillTotal("WATER", null, 80)).toBeNull();
    expect(suggestedBulkBillTotal("WASTE", 50, null)).toBe(50);
  });

  it("periods overlap by day; a cancelled key frees the slot", () => {
    expect(periodsOverlap(september, { periodStart: day("2026-09-30"), periodEnd: day("2026-10-30") })).toBe(true);
    expect(periodsOverlap(september, { periodStart: day("2026-10-01"), periodEnd: day("2026-10-31") })).toBe(false);
    expect(cancelledPeriodKey("2026-09-01..2026-09-30", "b1")).toBe("2026-09-01..2026-09-30:cancelled:b1");
  });
});

describe("bill status and payments", () => {
  it("Unpaid → Part paid → Paid; cancelled stays Cancelled", () => {
    expect(bulkBillTotals({ totalAmount: 3000 }, [])).toEqual({ paidAmount: 0, balance: 3000, status: "UNPAID" });
    expect(bulkBillTotals({ totalAmount: 3000 }, [{ amount: 1000 }])).toEqual({
      paidAmount: 1000,
      balance: 2000,
      status: "PART_PAID",
    });
    expect(bulkBillTotals({ totalAmount: 3000 }, [{ amount: 1000 }, { amount: 2000 }]).status).toBe("PAID");
    expect(bulkBillTotals({ totalAmount: 3000, cancelled: true }, []).status).toBe("CANCELLED");
  });

  it("a payment is capped at the balance (cannot overpay)", () => {
    expect(planBulkBillPayment({ status: "PART_PAID", balance: 2000 }, { amount: "2000", accountId: "cash" })).toEqual({
      amount: 2000,
      balanceAfter: 0,
    });
    expect(() => planBulkBillPayment({ status: "PART_PAID", balance: 2000 }, { amount: 2000.01, accountId: "cash" })).toThrow(
      /more than the balance of 2000.00/,
    );
  });

  it("refuses zero, no account, paid and cancelled bills", () => {
    expect(() => planBulkBillPayment({ status: "UNPAID", balance: 10 }, { amount: 0, accountId: "cash" })).toThrow(/more than zero/);
    expect(() => planBulkBillPayment({ status: "UNPAID", balance: 10 }, { amount: 5 })).toThrow(/Cash & Bank/);
    expect(() => planBulkBillPayment({ status: "PAID", balance: 0 }, { amount: 5, accountId: "cash" })).toThrow(/already paid/);
    expect(() => planBulkBillPayment({ status: "CANCELLED", balance: 10 }, { amount: 5, accountId: "cash" })).toThrow(/cancelled/);
  });

  it("a bill with active payments cannot be cancelled", () => {
    expect(() => assertBulkBillCancellable({ status: "PART_PAID" }, 1)).toThrow(/payments first/);
    expect(() => assertBulkBillCancellable({ status: "CANCELLED" }, 0)).toThrow(/already/);
    expect(() => assertBulkBillCancellable({ status: "UNPAID" }, 0)).not.toThrow();
  });

  it("overdue = balance left after the due date", () => {
    const now = day("2026-10-10");
    expect(isBulkBillOverdue({ status: "UNPAID", balance: 5, dueDate: day("2026-10-09") }, now)).toBe(true);
    expect(isBulkBillOverdue({ status: "UNPAID", balance: 5, dueDate: day("2026-10-10") }, now)).toBe(false);
    expect(isBulkBillOverdue({ status: "PAID", balance: 0, dueDate: day("2026-10-01") }, now)).toBe(false);
    expect(isBulkBillOverdue({ status: "UNPAID", balance: 5, dueDate: null }, now)).toBe(false);
  });
});
