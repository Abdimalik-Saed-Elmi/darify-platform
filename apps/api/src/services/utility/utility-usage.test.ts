import { describe, expect, it } from "vitest";
import { combineUsageByType, summarizeUtilityUsage } from "./utility-usage";

describe("summarizeUtilityUsage", () => {
  it("totals KW, billed and collected from external Utility Bills", () => {
    expect(
      summarizeUtilityUsage({
        type: "ELECTRICITY",
        unitLabel: "KW",
        bills: [
          { unitsUsed: 150, usageCost: 52.5, status: "PAID" },
          { unitsUsed: 100, usageCost: 35, status: "SENT" },
          { unitsUsed: 999, usageCost: 999, status: "CANCELLED" },
        ],
      }),
    ).toEqual({
      type: "ELECTRICITY",
      quantity: 250,
      quantityLabel: "KW",
      billed: 87.5,
      collected: 52.5,
      outstanding: 35,
    });
  });

  it("counts waste collections instead of units", () => {
    expect(
      summarizeUtilityUsage({
        type: "WASTE",
        unitLabel: "month",
        charges: [{ unitsUsed: null, amount: 5 }, { unitsUsed: null, amount: 5 }],
        collectedFromPayments: 5,
      }),
    ).toMatchObject({ quantity: 2, quantityLabel: "collections", billed: 10, collected: 5, outstanding: 5 });
  });

  it("uses in-house Utility Charges and the Payments collected against them", () => {
    expect(
      summarizeUtilityUsage({
        type: "WATER",
        unitLabel: "m³",
        charges: [
          { unitsUsed: 8, amount: 9.6 },
          { unitsUsed: 0, amount: 0 },
          { unitsUsed: 6, amount: 7.2 },
        ],
        collectedFromPayments: 9.6,
      }),
    ).toEqual({
      type: "WATER",
      quantity: 14,
      quantityLabel: "m³",
      billed: 16.8,
      collected: 9.6,
      outstanding: 7.2,
    });
  });
});

describe("combineUsageByType", () => {
  it("adds up providers of the same utility, in electricity, water, waste order", () => {
    const e = { type: "ELECTRICITY" as const, quantity: 100, quantityLabel: "KW", billed: 35, collected: 20, outstanding: 15 };
    const w = { type: "WASTE" as const, quantity: 3, quantityLabel: "collections", billed: 15, collected: 15, outstanding: 0 };
    expect(combineUsageByType([w, e, { ...e, quantity: 50, billed: 17.5, collected: 17.5, outstanding: 0 }])).toEqual([
      { ...e, quantity: 150, billed: 52.5, collected: 37.5, outstanding: 15 },
      w,
    ]);
  });
});
