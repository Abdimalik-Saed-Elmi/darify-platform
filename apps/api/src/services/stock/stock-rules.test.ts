import { describe, expect, it } from "vitest";
import {
  allocateDraw,
  classifyStockStatus,
  EXPIRING_SOON_WINDOW_DAYS,
  matchesStockStatusFilter,
  planStockIn,
  summarizeStockStatuses,
  orderOldestFirst,
  planItemUnits,
  planLegacyOpeningBatch,
  planOpeningBatch,
  planSetBatchCost,
  quantityOnHandOf,
  StockRuleError,
  stockValueOf,
  toBaseCostPerUnit,
  toBaseQuantity,
  type BatchLike,
} from "./stock-rules";

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const batch = (over: Partial<BatchLike> & { id: string }): BatchLike => ({
  receivedAt: day("2026-01-01"),
  quantityLeft: 0,
  costPerUnit: 0,
  costMissing: false,
  ...over,
});

describe("planItemUnits", () => {
  it("requires a base unit", () => {
    expect(() => planItemUnits({ baseUnitId: "" })).toThrow(StockRuleError);
    expect(() => planItemUnits({})).toThrow("Base unit is required");
  });

  it("keeps a base unit with no buying unit, clearing any size", () => {
    expect(planItemUnits({ baseUnitId: "pc", buyingUnitSize: 12 })).toEqual({
      baseUnitId: "pc",
      buyingUnitId: null,
      buyingUnitSize: null,
    });
  });

  it("requires a buying unit size above one base unit", () => {
    expect(() => planItemUnits({ baseUnitId: "pc", buyingUnitId: "box" })).toThrow(
      "How many base units",
    );
    expect(() =>
      planItemUnits({ baseUnitId: "pc", buyingUnitId: "box", buyingUnitSize: 0 }),
    ).toThrow(StockRuleError);
    expect(
      planItemUnits({ baseUnitId: "pc", buyingUnitId: "box", buyingUnitSize: 12 }),
    ).toEqual({ baseUnitId: "pc", buyingUnitId: "box", buyingUnitSize: 12 });
  });

  it("refuses a buying unit equal to the base unit", () => {
    expect(() =>
      planItemUnits({ baseUnitId: "pc", buyingUnitId: "pc", buyingUnitSize: 2 }),
    ).toThrow("must differ");
  });
});

describe("buying unit → base unit conversion", () => {
  it("converts a quantity in buying units to base units", () => {
    expect(toBaseQuantity({ quantity: 1, inBuyingUnit: true, buyingUnitSize: 12 })).toBe(12);
    expect(toBaseQuantity({ quantity: 2.5, inBuyingUnit: true, buyingUnitSize: 4 })).toBe(10);
  });

  it("leaves a base-unit quantity alone", () => {
    expect(toBaseQuantity({ quantity: 7, inBuyingUnit: false, buyingUnitSize: 12 })).toBe(7);
  });

  it("converts a cost per buying unit to a cost per base unit (1 box of 12 at $24 → $2)", () => {
    expect(toBaseCostPerUnit({ costPerUnit: 24, inBuyingUnit: true, buyingUnitSize: 12 })).toBe(2);
    expect(toBaseCostPerUnit({ costPerUnit: 1, inBuyingUnit: true, buyingUnitSize: 3 })).toBe(
      0.3333,
    );
    expect(toBaseCostPerUnit({ costPerUnit: 5, inBuyingUnit: false, buyingUnitSize: 3 })).toBe(5);
  });

  it("refuses a buying-unit quantity when the item has no buying unit", () => {
    expect(() =>
      toBaseQuantity({ quantity: 1, inBuyingUnit: true, buyingUnitSize: null }),
    ).toThrow("no buying unit");
  });
});

describe("planOpeningBatch", () => {
  const now = day("2026-10-04");

  it("turns Opening stock, cost and date into the first batch", () => {
    expect(
      planOpeningBatch({
        openingStock: "40",
        openingCostPerUnit: 2.5,
        openingDate: "2026-10-01",
        now,
      }),
    ).toEqual({
      quantity: 40,
      costPerUnit: 2.5,
      receivedAt: new Date("2026-10-01"),
      costMissing: false,
    });
  });

  it("requires all three fields", () => {
    expect(() =>
      planOpeningBatch({ openingStock: "", openingCostPerUnit: 1, openingDate: "2026-10-01", now }),
    ).toThrow("Opening stock is required");
    expect(() =>
      planOpeningBatch({ openingStock: 1, openingCostPerUnit: null, openingDate: "2026-10-01", now }),
    ).toThrow("Opening cost per unit is required");
    expect(() =>
      planOpeningBatch({ openingStock: 1, openingCostPerUnit: 1, openingDate: undefined, now }),
    ).toThrow("Opening date is required");
  });

  it("refuses negative values and a future date", () => {
    expect(() =>
      planOpeningBatch({ openingStock: -1, openingCostPerUnit: 1, openingDate: "2026-10-01", now }),
    ).toThrow(StockRuleError);
    expect(() =>
      planOpeningBatch({ openingStock: 1, openingCostPerUnit: -1, openingDate: "2026-10-01", now }),
    ).toThrow(StockRuleError);
    expect(() =>
      planOpeningBatch({ openingStock: 1, openingCostPerUnit: 1, openingDate: "2026-12-01", now }),
    ).toThrow("future");
  });

  it("allows zero Opening stock (a Supply not yet delivered)", () => {
    expect(
      planOpeningBatch({ openingStock: 0, openingCostPerUnit: 3, openingDate: "2026-10-04", now })
        .quantity,
    ).toBe(0);
  });
});

describe("planLegacyOpeningBatch", () => {
  it("opens an existing item's current quantity as one batch flagged cost missing", () => {
    const createdAt = day("2025-03-01");
    expect(planLegacyOpeningBatch({ quantityOnHand: 17, createdAt })).toEqual({
      quantity: 17,
      costPerUnit: 0,
      receivedAt: createdAt,
      costMissing: true,
    });
  });

  it("needs no batch when the item holds nothing", () => {
    expect(planLegacyOpeningBatch({ quantityOnHand: 0, createdAt: day("2025-03-01") })).toBeNull();
  });

  it("uses a Shop Product's stored unit cost when it has one", () => {
    const createdAt = day("2025-03-01");
    expect(planLegacyOpeningBatch({ quantityOnHand: 4, createdAt, unitCost: 0.35 })).toEqual({
      quantity: 4,
      costPerUnit: 0.35,
      receivedAt: createdAt,
      costMissing: false,
    });
    expect(planLegacyOpeningBatch({ quantityOnHand: 4, createdAt, unitCost: null })?.costMissing).toBe(true);
    expect(planLegacyOpeningBatch({ quantityOnHand: 4, createdAt, unitCost: -1 })?.costMissing).toBe(true);
  });
});

describe("planSetBatchCost", () => {
  it("sets a missing cost once", () => {
    expect(planSetBatchCost({ costMissing: true }, "1.25")).toBe(1.25);
  });

  it("refuses when the cost is already known", () => {
    expect(() => planSetBatchCost({ costMissing: false }, 3)).toThrow("already set");
  });

  it("refuses a negative or empty cost", () => {
    expect(() => planSetBatchCost({ costMissing: true }, -1)).toThrow(StockRuleError);
    expect(() => planSetBatchCost({ costMissing: true }, "")).toThrow(StockRuleError);
  });
});

describe("quantity on hand and stock value", () => {
  const batches = [
    batch({ id: "a", quantityLeft: 10, costPerUnit: 2 }),
    batch({ id: "b", quantityLeft: 0.1, costPerUnit: 3 }),
    batch({ id: "c", quantityLeft: 0.2, costPerUnit: 3 }),
  ];

  it("quantity on hand is the sum of quantity left (no float drift)", () => {
    expect(quantityOnHandOf(batches)).toBe(10.3);
    expect(quantityOnHandOf([])).toBe(0);
  });

  it("stock value is the sum of quantity left × batch cost, in cents", () => {
    expect(stockValueOf(batches)).toEqual({ value: 20.9, costMissingQuantity: 0 });
  });

  it("leaves cost-missing batches out of the value and reports their quantity", () => {
    expect(
      stockValueOf([
        batch({ id: "a", quantityLeft: 4, costPerUnit: 2.5 }),
        batch({ id: "b", quantityLeft: 6, costPerUnit: 0, costMissing: true }),
      ]),
    ).toEqual({ value: 10, costMissingQuantity: 6 });
  });
});

describe("orderOldestFirst", () => {
  it("orders by received date, then creation, then id", () => {
    const ordered = orderOldestFirst([
      batch({ id: "z", receivedAt: day("2026-02-01") }),
      batch({ id: "y", receivedAt: day("2026-01-01"), createdAt: day("2026-01-05") }),
      batch({ id: "x", receivedAt: day("2026-01-01"), createdAt: day("2026-01-02") }),
    ]);
    expect(ordered.map((b) => b.id)).toEqual(["x", "y", "z"]);
  });
});

describe("allocateDraw", () => {
  const batches = [
    batch({ id: "new", receivedAt: day("2026-03-01"), quantityLeft: 5, costPerUnit: 3 }),
    batch({ id: "old", receivedAt: day("2026-01-01"), quantityLeft: 10, costPerUnit: 2 }),
    batch({ id: "empty", receivedAt: day("2025-12-01"), quantityLeft: 0, costPerUnit: 1 }),
  ];

  it("takes from the oldest batch with stock first (10 at $2 + 2 at $3 = $26)", () => {
    expect(allocateDraw(batches, 12)).toEqual({
      allocations: [
        { batchId: "old", quantity: 10, costPerUnit: 2, costMissing: false, cost: 20 },
        { batchId: "new", quantity: 2, costPerUnit: 3, costMissing: false, cost: 6 },
      ],
      totalCost: 26,
      hasMissingCost: false,
    });
  });

  it("takes only from a chosen batch", () => {
    expect(allocateDraw(batches, 4, { batchId: "new" }).allocations).toEqual([
      { batchId: "new", quantity: 4, costPerUnit: 3, costMissing: false, cost: 12 },
    ]);
  });

  it("rejects a draw the stock is not there for", () => {
    expect(() => allocateDraw(batches, 16)).toThrow("Not enough stock");
    expect(() => allocateDraw(batches, 6, { batchId: "new" })).toThrow("Not enough stock");
    expect(() => allocateDraw(batches, 1, { batchId: "nope" })).toThrow("Stock Batch not found");
  });

  it("requires a quantity above zero", () => {
    expect(() => allocateDraw(batches, 0)).toThrow(StockRuleError);
  });

  it("flags a draw from a cost-missing batch", () => {
    const result = allocateDraw(
      [batch({ id: "open", quantityLeft: 3, costPerUnit: 0, costMissing: true })],
      2,
    );
    expect(result.hasMissingCost).toBe(true);
    expect(result.totalCost).toBe(0);
  });

  it("tolerates float drift when drawing everything", () => {
    const result = allocateDraw(
      [batch({ id: "a", quantityLeft: 0.1 }), batch({ id: "b", quantityLeft: 0.2 })],
      0.3,
    );
    expect(result.allocations.map((a) => a.quantity)).toEqual([0.1, 0.2]);
  });
});

describe("planStockIn", () => {
  const box = { buyingUnitSize: 12 };
  const base = {
    quantity: 1,
    inBuyingUnit: true,
    costPerUnit: 24,
    receivedAt: "2026-10-01",
    cashAndBankAccountId: "acc1",
    now: day("2026-10-05"),
  };

  it("1 box of 12 at $24 is 12 base units at $2 each, $24 paid", () => {
    const plan = planStockIn(base, box);
    expect(plan).toMatchObject({
      quantity: 12,
      costPerUnit: 2,
      totalCost: 24,
      cashAndBankAccountId: "acc1",
      supplierId: null,
      expiresAt: null,
      entered: { quantity: 1, inBuyingUnit: true, costPerUnit: 24 },
    });
    expect(plan.receivedAt).toEqual(new Date("2026-10-01"));
  });

  it("takes a quantity in the base unit as is", () => {
    const plan = planStockIn({ ...base, quantity: 5, inBuyingUnit: false, costPerUnit: 2.5 }, box);
    expect(plan).toMatchObject({ quantity: 5, costPerUnit: 2.5, totalCost: 12.5 });
  });

  it("pays exactly quantity × cost as entered, even when the base cost is rounded", () => {
    const plan = planStockIn({ ...base, quantity: 2, costPerUnit: 1 }, { buyingUnitSize: 3 });
    expect(plan).toMatchObject({ quantity: 6, costPerUnit: 0.3333, totalCost: 2 });
  });

  it("requires a Cash & Bank Account: there is no buying on credit", () => {
    expect(() => planStockIn({ ...base, cashAndBankAccountId: "" }, box)).toThrow(
      "Cash & Bank Account",
    );
    expect(() => planStockIn({ ...base, cashAndBankAccountId: undefined }, box)).toThrow(
      StockRuleError,
    );
  });

  it("requires a quantity above zero and a cost of zero or more", () => {
    expect(() => planStockIn({ ...base, quantity: 0 }, box)).toThrow("greater than zero");
    expect(() => planStockIn({ ...base, quantity: "abc" }, box)).toThrow("greater than zero");
    expect(() => planStockIn({ ...base, costPerUnit: -1 }, box)).toThrow("Cost per unit");
    expect(() => planStockIn({ ...base, costPerUnit: "" }, box)).toThrow("Cost per unit");
  });

  it("refuses a buying unit the item does not have", () => {
    expect(() => planStockIn(base, { buyingUnitSize: null })).toThrow("no buying unit");
  });

  it("stores an optional expiry date and Supplier", () => {
    const plan = planStockIn({ ...base, expiresAt: "2027-03-01", supplierId: " sup1 " }, box);
    expect(plan.expiresAt).toEqual(new Date("2027-03-01"));
    expect(plan.supplierId).toBe("sup1");
  });

  it("refuses an expiry date before the date received, and a future date received", () => {
    expect(() => planStockIn({ ...base, expiresAt: "2026-09-01" }, box)).toThrow("Expiry date");
    expect(() => planStockIn({ ...base, receivedAt: "2026-12-01" }, box)).toThrow("future");
  });

  it("defaults the date received to now", () => {
    const plan = planStockIn({ ...base, receivedAt: undefined }, box);
    expect(plan.receivedAt).toEqual(day("2026-10-05"));
  });
});

describe("classifyStockStatus", () => {
  const now = day("2026-10-01");
  const status = (over: Partial<Parameters<typeof classifyStockStatus>[0]> = {}) =>
    classifyStockStatus({ quantityOnHand: 10, minimumStockLevel: 3, batches: [], now, ...over });

  it("is OK above the minimum level", () => {
    expect(status()).toMatchObject({ level: "OK", expiringSoon: false, nextExpiryAt: null });
  });

  it("is Low at or below the minimum level", () => {
    expect(status({ quantityOnHand: 3 }).level).toBe("LOW");
    expect(status({ quantityOnHand: 0.5 }).level).toBe("LOW");
  });

  it("is Out at zero, whatever the minimum", () => {
    expect(status({ quantityOnHand: 0 }).level).toBe("OUT");
    expect(status({ quantityOnHand: 0, minimumStockLevel: 0 }).level).toBe("OUT");
  });

  it("is never Low when no minimum is set and stock is above zero", () => {
    expect(status({ quantityOnHand: 1, minimumStockLevel: 0 }).level).toBe("OK");
  });

  it("is Expiring soon when a batch with stock left expires within the window", () => {
    const s = status({
      batches: [
        { quantityLeft: 4, expiresAt: day("2026-12-01") },
        { quantityLeft: 2, expiresAt: day("2026-10-20") },
        { quantityLeft: 0, expiresAt: day("2026-10-02") },
      ],
    });
    expect(s).toMatchObject({ expiringSoon: true, expiringQuantity: 2 });
    expect(s.nextExpiryAt).toEqual(day("2026-10-20"));
  });

  it("counts an already expired batch with stock left as Expiring soon", () => {
    const s = status({ batches: [{ quantityLeft: 1, expiresAt: day("2026-09-01") }] });
    expect(s.expiringSoon).toBe(true);
  });

  it("ignores batches beyond the window, empty ones, and ones with no expiry", () => {
    const s = status({
      batches: [
        { quantityLeft: 5, expiresAt: day("2026-11-01") },
        { quantityLeft: 0, expiresAt: day("2026-10-05") },
        { quantityLeft: 5, expiresAt: null },
      ],
    });
    expect(s.expiringSoon).toBe(false);
    expect(s.nextExpiryAt).toEqual(day("2026-11-01"));
  });

  it("uses a 30-day window by default and accepts another", () => {
    expect(EXPIRING_SOON_WINDOW_DAYS).toBe(30);
    const batches = [{ quantityLeft: 1, expiresAt: day("2026-10-31") }];
    expect(status({ batches }).expiringSoon).toBe(true);
    expect(status({ batches, windowDays: 7 }).expiringSoon).toBe(false);
  });

  it("lists the badges to show, in order", () => {
    expect(
      status({ quantityOnHand: 1, batches: [{ quantityLeft: 1, expiresAt: day("2026-10-03") }] })
        .badges,
    ).toEqual(["LOW", "EXPIRING_SOON"]);
    expect(status().badges).toEqual([]);
  });
});

describe("summarizeStockStatuses", () => {
  it("counts items per status; Expiring soon overlaps the levels", () => {
    const summary = summarizeStockStatuses([
      { level: "OK", expiringSoon: false },
      { level: "LOW", expiringSoon: true },
      { level: "OUT", expiringSoon: false },
      { level: "LOW", expiringSoon: false },
      { level: "OK", expiringSoon: true },
    ]);
    expect(summary).toEqual({ total: 5, ok: 2, low: 2, out: 1, expiringSoon: 2 });
  });
});

describe("matchesStockStatusFilter", () => {
  it("filters on exactly what each badge and summary count shows", () => {
    const low = { level: "LOW", expiringSoon: false } as const;
    const out = { level: "OUT", expiringSoon: false } as const;
    const exp = { level: "OK", expiringSoon: true } as const;
    expect([low, out, exp].map((s) => matchesStockStatusFilter(s, "LOW"))).toEqual([true, false, false]);
    expect([low, out, exp].map((s) => matchesStockStatusFilter(s, "OUT"))).toEqual([false, true, false]);
    expect([low, out, exp].map((s) => matchesStockStatusFilter(s, "EXPIRING_SOON"))).toEqual([false, false, true]);
    expect(matchesStockStatusFilter(exp, null)).toBe(true);
  });
});
