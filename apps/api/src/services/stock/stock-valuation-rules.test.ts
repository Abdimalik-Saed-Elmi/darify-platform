import { describe, expect, it } from "vitest";
import { buildStockValuation, type ValuationBatch } from "./stock-valuation-rules";

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const batch = (over: Partial<ValuationBatch> & { id: string; itemId: string }): ValuationBatch => ({
  itemKind: "SUPPLY",
  source: "STOCK_IN",
  receivedAt: day("2026-09-01"),
  quantityReceived: 10,
  costPerUnit: 2,
  costMissing: false,
  expiresAt: null,
  supplierName: null,
  ...over,
});

const items = [
  { kind: "SUPPLY" as const, id: "s1", name: "Paint", unitName: "litre", categoryName: "Finishes" },
  { kind: "SUPPLY" as const, id: "s2", name: "Bulbs", unitName: "piece", categoryName: "Electrical" },
  { kind: "SHOP_PRODUCT" as const, id: "p1", name: "Soap", unitName: "piece", categoryName: null },
];

describe("buildStockValuation", () => {
  it("lists each item's batches with quantity left, cost and value, with totals", () => {
    const result = buildStockValuation({
      asOf: day("2026-10-01"),
      items,
      batches: [
        batch({ id: "b1", itemId: "s1", source: "OPENING", quantityReceived: 10, costPerUnit: 2 }),
        batch({ id: "b2", itemId: "s1", receivedAt: day("2026-09-15"), quantityReceived: 4, costPerUnit: 3, supplierName: "Hardware Co" }),
        batch({ id: "b3", itemId: "s2", quantityReceived: 12, costPerUnit: 0.5 }),
      ],
      draws: [{ batchId: "b1", quantity: 6, drawnAt: day("2026-09-20") }],
    });

    expect(result.items.map((i) => i.name)).toEqual(["Bulbs", "Paint"]);
    const paint = result.items.find((i) => i.itemId === "s1")!;
    expect(paint).toMatchObject({ quantity: 8, value: 20, costMissingQuantity: 0 });
    expect(paint.batches.map((b) => [b.batchId, b.quantityLeft, b.costPerUnit, b.value])).toEqual([
      ["b1", 4, 2, 8],
      ["b2", 4, 3, 12],
    ]);
    expect(paint.batches[1].supplierName).toBe("Hardware Co");
    expect(result.totals).toEqual({
      value: 26,
      itemCount: 2,
      batchCount: 3,
      costMissingQuantity: 0,
      byKind: { SUPPLY: 26, SHOP_PRODUCT: 0 },
    });
  });

  it("values stock as of a date: later batches and later draws are left out", () => {
    const result = buildStockValuation({
      asOf: day("2026-09-10"),
      items,
      batches: [
        batch({ id: "b1", itemId: "s1", quantityReceived: 10, costPerUnit: 2 }),
        batch({ id: "b2", itemId: "s1", receivedAt: day("2026-09-15"), quantityReceived: 4 }),
      ],
      draws: [
        { batchId: "b1", quantity: 3, drawnAt: day("2026-09-05") },
        { batchId: "b1", quantity: 5, drawnAt: day("2026-09-12") },
      ],
    });
    expect(result.items).toHaveLength(1);
    expect(result.items[0].batches).toEqual([
      expect.objectContaining({ batchId: "b1", quantityLeft: 7, value: 14 }),
    ]);
    expect(result.totals.value).toBe(14);
  });

  it("leaves out batches and items with nothing left", () => {
    const result = buildStockValuation({
      asOf: day("2026-10-01"),
      items,
      batches: [
        batch({ id: "b1", itemId: "s1", quantityReceived: 2 }),
        batch({ id: "b2", itemId: "s2", quantityReceived: 1 }),
      ],
      draws: [
        { batchId: "b1", quantity: 2, drawnAt: day("2026-09-02") },
        { batchId: "b2", quantity: 0.4, drawnAt: day("2026-09-02") },
      ],
    });
    expect(result.items.map((i) => i.itemId)).toEqual(["s2"]);
    expect(result.items[0].quantity).toBe(0.6);
    expect(result.totals.batchCount).toBe(1);
  });

  it("reports cost-missing stock by quantity, adding nothing to the value", () => {
    const result = buildStockValuation({
      asOf: day("2026-10-01"),
      items,
      batches: [
        batch({ id: "b1", itemId: "s1", source: "OPENING", quantityReceived: 5, costPerUnit: 0, costMissing: true }),
        batch({ id: "b2", itemId: "s1", quantityReceived: 2, costPerUnit: 1.25 }),
      ],
      draws: [],
    });
    expect(result.items[0]).toMatchObject({ quantity: 7, value: 2.5, costMissingQuantity: 5 });
    expect(result.items[0].batches[0]).toMatchObject({ costMissing: true, value: 0 });
    expect(result.totals.costMissingQuantity).toBe(5);
  });

  it("covers Shop Products too, after Supplies, totalled by kind", () => {
    const result = buildStockValuation({
      asOf: day("2026-10-01"),
      items,
      batches: [
        batch({ id: "b1", itemId: "s1", quantityReceived: 1, costPerUnit: 10 }),
        batch({ id: "b2", itemId: "p1", itemKind: "SHOP_PRODUCT", quantityReceived: 3, costPerUnit: 1.5 }),
      ],
      draws: [],
    });
    expect(result.items.map((i) => [i.kind, i.name])).toEqual([
      ["SUPPLY", "Paint"],
      ["SHOP_PRODUCT", "Soap"],
    ]);
    expect(result.totals.byKind).toEqual({ SUPPLY: 10, SHOP_PRODUCT: 4.5 });
    expect(result.totals.value).toBe(14.5);
  });

  it("keeps a batch whose item record is gone, under an unknown item name", () => {
    const result = buildStockValuation({
      asOf: day("2026-10-01"),
      items: [],
      batches: [batch({ id: "b1", itemId: "gone", quantityReceived: 1, costPerUnit: 1 })],
      draws: [],
    });
    expect(result.items[0]).toMatchObject({ itemId: "gone", name: "Unknown item", value: 1 });
  });

  it("sums value per batch in cents so totals add up", () => {
    const result = buildStockValuation({
      asOf: day("2026-10-01"),
      items,
      batches: [
        batch({ id: "b1", itemId: "s1", quantityReceived: 3, costPerUnit: 0.3333 }),
        batch({ id: "b2", itemId: "s1", quantityReceived: 3, costPerUnit: 0.3333 }),
      ],
      draws: [],
    });
    const paint = result.items[0];
    expect(paint.batches.map((b) => b.value)).toEqual([1, 1]);
    expect(paint.value).toBe(2);
    expect(result.totals.value).toBe(2);
  });
});

describe("buildStockValuation with cost write-downs", () => {
  const batches = [batch({ id: "b1", itemId: "s1", quantityReceived: 10, costPerUnit: 1.5 })];
  const draws = [{ batchId: "b1", quantity: 2, drawnAt: day("2026-09-05") }];
  // On 2026-09-20 the batch was written down from $2 to $1.50.
  const writeDowns = [{ batchId: "b1", adjustedAt: day("2026-09-20"), costPerUnit: 2 }];

  it("values a batch at its cost before a write-down made after the date", () => {
    const before = buildStockValuation({ asOf: day("2026-09-10"), items, batches, draws, writeDowns });
    expect(before.items[0].batches[0]).toMatchObject({ quantityLeft: 8, costPerUnit: 2, value: 16 });
  });

  it("values it at the written-down cost from the write-down on", () => {
    const after = buildStockValuation({ asOf: day("2026-09-20"), items, batches, draws, writeDowns });
    expect(after.items[0].batches[0]).toMatchObject({ quantityLeft: 8, costPerUnit: 1.5, value: 12 });
  });

  it("uses the earliest later write-down when there were several", () => {
    const result = buildStockValuation({
      asOf: day("2026-09-10"),
      items,
      batches: [batch({ id: "b1", itemId: "s1", quantityReceived: 10, costPerUnit: 1 })],
      draws: [],
      writeDowns: [
        { batchId: "b1", adjustedAt: day("2026-09-25"), costPerUnit: 1.5 },
        { batchId: "b1", adjustedAt: day("2026-09-20"), costPerUnit: 2 },
      ],
    });
    expect(result.items[0].batches[0].costPerUnit).toBe(2);
  });
});
