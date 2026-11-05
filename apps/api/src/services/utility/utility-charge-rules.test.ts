import { describe, expect, it } from "vitest";
import {
  addChargesToInvoice,
  placeUtilityCharge,
  priceUtilityCharge,
  utilitiesPeriodForRent,
} from "./utility-charge-rules";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("priceUtilityCharge", () => {
  it("prices metered usage from consecutive Meter Readings", () => {
    expect(
      priceUtilityCharge({ type: "ELECTRICITY", previousReading: 1200, currentReading: 1350, ratePerUnit: 0.3 }),
    ).toEqual({ previousReading: 1200, currentReading: 1350, unitsUsed: 150, ratePerUnit: 0.3, amount: 45 });
  });

  it("charges waste as a flat fee with no readings", () => {
    expect(priceUtilityCharge({ type: "WASTE", fixedAmount: 5 })).toEqual({
      previousReading: null,
      currentReading: null,
      unitsUsed: null,
      ratePerUnit: null,
      amount: 5,
    });
  });

  it("rejects a reading lower than the previous one", () => {
    expect(() =>
      priceUtilityCharge({ type: "WATER", previousReading: 90, currentReading: 80, ratePerUnit: 1 }),
    ).toThrow(/lower than the previous reading/);
  });

  it("requires a rate for metered utilities and a fee for waste", () => {
    expect(() => priceUtilityCharge({ type: "WATER", previousReading: 0, currentReading: 5 })).toThrow(/rate/);
    expect(() => priceUtilityCharge({ type: "WASTE" })).toThrow(/fee/);
  });
});

describe("placeUtilityCharge", () => {
  const september = {
    id: "inv-sep",
    periodStartDate: d("2026-09-01"),
    periodEndDate: d("2026-09-30"),
    paidAmount: 0,
    status: "PENDING",
  };

  it("adds the charge to that period's Invoice while nothing has been paid on it", () => {
    expect(
      placeUtilityCharge({ leaseRent: 500, chargePeriodEnd: d("2026-09-30"), invoices: [september] }),
    ).toEqual({ kind: "ATTACH", invoiceId: "inv-sep" });
  });

  it("bills a separate utility-only Invoice once that period's Invoice has payments", () => {
    expect(
      placeUtilityCharge({
        leaseRent: 500,
        chargePeriodEnd: d("2026-09-30"),
        invoices: [{ ...september, paidAmount: 100, status: "PARTIALLY_PAID" }],
      }),
    ).toEqual({ kind: "UTILITY_ONLY" });
  });

  it("bills straight away on a utility-only Invoice when the period has no Invoice yet", () => {
    expect(
      placeUtilityCharge({ leaseRent: 500, chargePeriodEnd: d("2026-10-31"), invoices: [september] }),
    ).toEqual({ kind: "UTILITY_ONLY" });
  });

  it("ignores cancelled invoices", () => {
    expect(
      placeUtilityCharge({
        leaseRent: 500,
        chargePeriodEnd: d("2026-09-30"),
        invoices: [{ ...september, status: "CANCELLED" }],
      }),
    ).toEqual({ kind: "UTILITY_ONLY" });
  });

  it("bills owner-occupier leases (no rent invoices) straight away", () => {
    expect(placeUtilityCharge({ leaseRent: 0, chargePeriodEnd: d("2026-09-30"), invoices: [] })).toEqual({
      kind: "UTILITY_ONLY",
    });
  });
});

describe("addChargesToInvoice", () => {
  it("adds each utility to its column and to the total and balance", () => {
    expect(
      addChargesToInvoice(
        { waterAmount: null, electricityAmount: 10, wasteAmount: null, totalAmount: 510, paidAmount: 0 },
        [
          { type: "WATER", amount: 20 },
          { type: "ELECTRICITY", amount: 45 },
          { type: "WASTE", amount: 5 },
        ],
      ),
    ).toEqual({
      waterAmount: 20,
      electricityAmount: 55,
      wasteAmount: 5,
      totalAmount: 580,
      balance: 580,
    });
  });
});

describe("utilitiesPeriodForRent", () => {
  const local = (y: number, m: number, day: number) => new Date(y, m - 1, day);

  it("defaults utilities to the calendar month before the rent period", () => {
    expect(
      utilitiesPeriodForRent({ periodStart: local(2026, 9, 1), periodEnd: local(2026, 9, 30) }),
    ).toEqual({ periodStart: local(2026, 8, 1), periodEnd: local(2026, 8, 31) });
  });

  it("wraps to December of the previous year for a January rent period", () => {
    expect(
      utilitiesPeriodForRent({ periodStart: local(2027, 1, 1), periodEnd: local(2027, 1, 31) }),
    ).toEqual({ periodStart: local(2026, 12, 1), periodEnd: local(2026, 12, 31) });
  });

  it("uses the rent period itself when asked for the same month", () => {
    const rent = { periodStart: local(2026, 9, 1), periodEnd: local(2026, 9, 30) };
    expect(utilitiesPeriodForRent(rent, "SAME_AS_RENT")).toEqual(rent);
  });
});
