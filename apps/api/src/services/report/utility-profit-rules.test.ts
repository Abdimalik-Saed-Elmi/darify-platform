import { describe, expect, it } from "vitest";
import { buildUtilityProfitRows, periodMonth } from "./utility-profit-rules";

describe("buildUtilityProfitRows", () => {
  it("the ticket's example: 10,000 kWh bought at 0.30, 9,200 kWh billed at 0.40", () => {
    // Tenants' Utility Charges: 9,200 kWh over several Units at 0.40.
    const charges = [4000, 3000, 2200].map((units) => ({
      buildingId: "b1",
      month: "2026-09",
      utilityType: "ELECTRICITY",
      unitsUsed: units,
      amount: units * 0.4,
    }));
    const { rows, totals } = buildUtilityProfitRows({
      bills: [{ buildingId: "b1", month: "2026-09", utilityType: "ELECTRICITY", usage: 10000, totalAmount: 3000 }],
      charges,
      buildingNames: { b1: "Hodan Towers" },
      unitLabels: { ELECTRICITY: "kWh" },
    });
    expect(rows).toEqual([
      {
        buildingId: "b1",
        buildingName: "Hodan Towers",
        month: "2026-09",
        utilityType: "ELECTRICITY",
        metered: true,
        unitLabel: "kWh",
        bought: 10000,
        billed: 9200,
        lost: 800,
        lostPct: 8,
        cost: 3000,
        income: 3680,
        profit: 680,
        billCount: 1,
        chargeCount: 3,
      },
    ]);
    expect(totals).toEqual({ cost: 3000, income: 3680, profit: 680 });
  });

  it("waste rows show cost, income and profit only", () => {
    const { rows } = buildUtilityProfitRows({
      bills: [{ buildingId: "b1", month: "2026-09", utilityType: "WASTE", usage: null, totalAmount: 100 }],
      charges: [
        { buildingId: "b1", month: "2026-09", utilityType: "WASTE", unitsUsed: null, amount: 10 },
        { buildingId: "b1", month: "2026-09", utilityType: "WASTE", unitsUsed: null, amount: 10 },
      ],
    });
    expect(rows[0]).toMatchObject({
      metered: false,
      bought: null,
      billed: null,
      lost: null,
      lostPct: null,
      cost: 100,
      income: 20,
      profit: -80,
    });
  });

  it("keeps Buildings, months and utilities apart; a month with no bill has no loss", () => {
    const { rows, totals } = buildUtilityProfitRows({
      bills: [
        { buildingId: "b1", month: "2026-08", utilityType: "WATER", usage: 100, totalAmount: 50 },
        { buildingId: "b2", month: "2026-09", utilityType: "WATER", usage: 200, totalAmount: 100 },
      ],
      charges: [
        { buildingId: "b1", month: "2026-09", utilityType: "WATER", unitsUsed: 90, amount: 108 },
        { buildingId: "b2", month: "2026-09", utilityType: "WATER", unitsUsed: 190, amount: 228 },
      ],
      buildingNames: { b1: "A", b2: "B" },
    });
    expect(rows.map((r) => [r.buildingName, r.month, r.lost, r.profit])).toEqual([
      ["A", "2026-09", null, 108],
      ["B", "2026-09", 10, 128],
      ["A", "2026-08", 100, -50],
    ]);
    expect(totals).toEqual({ cost: 150, income: 336, profit: 186 });
  });
});

describe("periodMonth", () => {
  it("uses the middle of the period, so stored times never shift the month", () => {
    expect(periodMonth(new Date("2026-08-31T21:00:00Z"), new Date("2026-09-29T21:00:00Z"), "Africa/Mogadishu")).toBe("2026-09");
    expect(periodMonth(new Date("2026-09-01T00:00:00Z"), new Date("2026-09-30T00:00:00Z"), "Africa/Mogadishu")).toBe("2026-09");
    expect(periodMonth(new Date("2026-09-01T00:00:00Z"), null, "Africa/Mogadishu")).toBe("2026-09");
  });
});
