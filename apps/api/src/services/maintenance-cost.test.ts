import { describe, expect, it } from "vitest";
import { costSupplyUsage, summarizeMaintenanceCost } from "./maintenance-cost";

describe("summarizeMaintenanceCost", () => {
  it("adds Expenses and costed Supplies into one total", () => {
    expect(
      summarizeMaintenanceCost({
        expenses: [{ amount: 120 }, { amount: 30.5 }],
        supplies: [
          { quantityUsed: 2, unitCost: 12.25 },
          { quantityUsed: 3, unitCost: 1 },
        ],
      }),
    ).toEqual({
      expensesTotal: 150.5,
      suppliesTotal: 27.5,
      total: 178,
      uncostedSupplyCount: 0,
    });
  });

  it("counts Supply usage recorded without a cost instead of guessing", () => {
    expect(
      summarizeMaintenanceCost({
        expenses: [],
        supplies: [
          { quantityUsed: 4, unitCost: null },
          { quantityUsed: 1, unitCost: 5 },
        ],
      }),
    ).toEqual({
      expensesTotal: 0,
      suppliesTotal: 5,
      total: 5,
      uncostedSupplyCount: 1,
    });
  });

  it("is zero for a request with nothing recorded", () => {
    expect(summarizeMaintenanceCost({ expenses: [], supplies: [] })).toEqual({
      expensesTotal: 0,
      suppliesTotal: 0,
      total: 0,
      uncostedSupplyCount: 0,
    });
  });
});

describe("repair cost from Stock Batch draws", () => {
  it("costs a usage spanning two batches at each batch's cost (10 at $2 + 2 at $3 = $26)", () => {
    const usage = {
      quantityUsed: 12,
      unitCost: null,
      draws: [
        { quantity: 10, costPerUnit: 2, costMissing: false },
        { quantity: 2, costPerUnit: 3, costMissing: false },
      ],
    };
    expect(costSupplyUsage(usage)).toEqual({ cost: 26, costMissing: false });
    expect(
      summarizeMaintenanceCost({ expenses: [{ amount: 100 }], supplies: [usage] }),
    ).toEqual({ expensesTotal: 100, suppliesTotal: 26, total: 126, uncostedSupplyCount: 0 });
  });

  it("prefers the draws over a legacy typed unit cost", () => {
    expect(
      costSupplyUsage({
        quantityUsed: 2,
        unitCost: 99,
        draws: [{ quantity: 2, costPerUnit: 1.5, costMissing: false }],
      }),
    ).toEqual({ cost: 3, costMissing: false });
  });

  it("counts the known part and flags a draw from a cost-missing batch", () => {
    const usage = {
      quantityUsed: 5,
      unitCost: null,
      draws: [
        { quantity: 3, costPerUnit: 0, costMissing: true },
        { quantity: 2, costPerUnit: 4, costMissing: false },
      ],
    };
    expect(costSupplyUsage(usage)).toEqual({ cost: 8, costMissing: true });
    expect(summarizeMaintenanceCost({ expenses: [], supplies: [usage] })).toMatchObject({
      suppliesTotal: 8,
      uncostedSupplyCount: 1,
    });
  });

  it("an old usage with no draws and no typed cost has no cost", () => {
    expect(costSupplyUsage({ quantityUsed: 1, unitCost: null, draws: [] })).toEqual({
      cost: null,
      costMissing: true,
    });
  });
});
