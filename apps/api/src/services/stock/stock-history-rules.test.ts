import { describe, expect, it } from "vitest";
import { buildStockHistory, groupDrawsBySource } from "./stock-history-rules";

const d = (iso: string) => new Date(iso);

const batches = [
  {
    id: "b1",
    source: "OPENING" as const,
    receivedAt: d("2026-09-01T00:00:00Z"),
    createdAt: d("2026-09-01T00:00:00Z"),
    quantityReceived: 10,
    costPerUnit: 1.5, // written down from 2
    costMissing: false,
    totalCost: null,
    recordedById: "u1",
    reference: null,
  },
  {
    id: "b2",
    source: "STOCK_IN" as const,
    receivedAt: d("2026-09-10T00:00:00Z"),
    createdAt: d("2026-09-10T00:00:00Z"),
    quantityReceived: 12,
    costPerUnit: 3,
    costMissing: false,
    totalCost: 36,
    recordedById: "u2",
    reference: "INV-7",
  },
];

const draws = [
  // one usage spanning two batches
  { batchId: "b1", quantity: 8, costPerUnit: 2, costMissing: false, sourceType: "SUPPLY_USAGE", sourceId: "use1", drawnAt: d("2026-09-15T10:00:00Z") },
  { batchId: "b2", quantity: 2, costPerUnit: 3, costMissing: false, sourceType: "SUPPLY_USAGE", sourceId: "use1", drawnAt: d("2026-09-15T10:00:00Z") },
  // a loss
  { batchId: "b2", quantity: 1, costPerUnit: 3, costMissing: false, sourceType: "STOCK_ADJUSTMENT", sourceId: "adj1", drawnAt: d("2026-09-20T00:00:00Z") },
];

const adjustments = [
  { id: "adj1", kind: "QUANTITY_LOSS" as const, reason: "DAMAGED" as const, note: "dropped", batchId: "b2", quantity: 1, costPerUnit: 3, newCostPerUnit: null, valueLost: 3, costMissing: false, adjustedAt: d("2026-09-20T00:00:00Z"), createdAt: d("2026-09-20T01:00:00Z"), recordedById: "u1" },
  { id: "adj2", kind: "COST_WRITE_DOWN" as const, reason: "EXPIRED" as const, note: null, batchId: "b1", quantity: 2, costPerUnit: 2, newCostPerUnit: 1.5, valueLost: 1, costMissing: false, adjustedAt: d("2026-09-25T00:00:00Z"), createdAt: d("2026-09-25T00:00:00Z"), recordedById: "u2" },
];

const usages = [
  { id: "use1", quantityUsed: 10, usedAt: d("2026-09-15T10:00:00Z"), createdAt: d("2026-09-15T10:00:01Z"), recordedById: "u2", reason: "Leak", unitCost: null, maintenanceRequest: { id: "mr1", title: "Kitchen leak" }, unit: { id: "unit1", unitNumber: "A-1" }, chargedToOwner: true },
  // from before Stock Batches: no draws, typed cost
  { id: "old1", quantityUsed: 3, usedAt: d("2026-08-01T00:00:00Z"), createdAt: d("2026-08-01T00:00:00Z"), recordedById: "u1", reason: null, unitCost: 2, maintenanceRequest: null, unit: null, chargedToOwner: false },
];

const userNames = new Map([
  ["u1", "Amina"],
  ["u2", "Bashir"],
]);

describe("groupDrawsBySource", () => {
  it("adds up one record's draws across batches", () => {
    const groups = groupDrawsBySource(draws);
    expect(groups.get("SUPPLY_USAGE:use1")).toEqual({
      sourceType: "SUPPLY_USAGE",
      sourceId: "use1",
      drawnAt: d("2026-09-15T10:00:00Z"),
      quantity: 10,
      cost: 22,
      costMissing: false,
      batches: [
        { batchId: "b1", quantity: 8, costPerUnit: 2, costMissing: false, cost: 16 },
        { batchId: "b2", quantity: 2, costPerUnit: 3, costMissing: false, cost: 6 },
      ],
    });
    expect(groups.size).toBe(2);
  });
});

describe("buildStockHistory", () => {
  const history = buildStockHistory({ batches, draws, adjustments, usages, userNames });

  it("lists Stock In, use and adjustment rows newest first, with who", () => {
    expect(history.map((h) => [h.type, h.sourceId, h.user?.name])).toEqual([
      ["WRITE_DOWN", "adj2", "Bashir"],
      ["LOSS", "adj1", "Amina"],
      ["USE", "use1", "Bashir"],
      ["STOCK_IN", "b2", "Bashir"],
      ["OPENING", "b1", "Amina"],
      ["USE", "old1", "Amina"],
    ]);
  });

  it("gives quantity in or out and the cost of each row", () => {
    const byId = new Map(history.map((h) => [h.sourceId, h]));
    // Opening valued at its cost before the write-down.
    expect(byId.get("b1")).toMatchObject({ quantityChange: 10, value: 20, costMissing: false });
    expect(byId.get("b2")).toMatchObject({ quantityChange: 12, value: 36, reference: "INV-7" });
    expect(byId.get("use1")).toMatchObject({
      quantityChange: -10,
      value: 22,
      reason: "Leak",
      maintenanceRequest: { id: "mr1", title: "Kitchen leak" },
      unit: { id: "unit1", unitNumber: "A-1" },
      chargedToOwner: true,
    });
    expect(byId.get("use1")!.batches).toHaveLength(2);
    expect(byId.get("adj1")).toMatchObject({ quantityChange: -1, value: 3, reason: "DAMAGED", note: "dropped" });
    expect(byId.get("adj2")).toMatchObject({
      quantityChange: 0,
      value: 1,
      reason: "EXPIRED",
      costPerUnit: 2,
      newCostPerUnit: 1.5,
    });
    expect(byId.get("old1")).toMatchObject({ quantityChange: -3, value: 6 });
  });

  it("orders same-time rows by when they were recorded, and shows unknown users and sources", () => {
    const at = d("2026-10-01T00:00:00Z");
    const rows = buildStockHistory({
      batches: [],
      draws: [
        { batchId: "b9", quantity: 1, costPerUnit: 0, costMissing: true, sourceType: "SHOP_SALE_LINE", sourceId: "line1", drawnAt: at },
      ],
      adjustments: [
        { ...adjustments[1], id: "late", adjustedAt: at, createdAt: d("2026-10-01T05:00:00Z"), recordedById: "ghost" },
        { ...adjustments[1], id: "early", adjustedAt: at, createdAt: d("2026-10-01T01:00:00Z") },
      ],
      usages: [],
      userNames,
    });
    expect(rows.map((r) => r.sourceId)).toEqual(["late", "early", "line1"]);
    expect(rows[0].user).toEqual({ id: "ghost", name: null });
    expect(rows[2]).toMatchObject({ type: "SALE", quantityChange: -1, value: 0, costMissing: true, user: null });
  });
});

describe("buildStockHistory — Shop sale lines", () => {
  const saleLines = [
    { id: "line1", saleId: "s1", saleNumber: "POS-00007", quantity: 3, soldAt: d("2026-09-16T08:00:00Z"), createdAt: d("2026-09-16T08:00:01Z"), cashierId: "u2" },
    // from before Stock Batches: no draws
    { id: "old2", saleId: "s0", saleNumber: "POS-00001", quantity: 2, soldAt: d("2026-08-02T00:00:00Z"), createdAt: d("2026-08-02T00:00:00Z"), cashierId: "u1" },
  ];
  const saleDraws = [
    { batchId: "b1", quantity: 3, costPerUnit: 2, costMissing: false, sourceType: "SHOP_SALE_LINE", sourceId: "line1", drawnAt: d("2026-09-16T08:00:00Z") },
  ];

  it("shows each sale line with its sale number, cashier and batch cost", () => {
    const rows = buildStockHistory({ batches, draws: saleDraws, adjustments: [], saleLines, userNames });
    const sale = rows.find((r) => r.id === "SALE:line1")!;
    expect(sale).toMatchObject({
      type: "SALE",
      quantityChange: -3,
      value: 6,
      costMissing: false,
      user: { id: "u2", name: "Bashir" },
      sale: { id: "s1", saleNumber: "POS-00007" },
    });
    const old = rows.find((r) => r.id === "SALE:old2")!;
    expect(old).toMatchObject({
      type: "SALE",
      quantityChange: -2,
      value: null,
      costMissing: true,
      user: { id: "u1", name: "Amina" },
      sale: { id: "s0", saleNumber: "POS-00001" },
    });
  });
});

describe("buildStockHistory — voided sale", () => {
  it("shows the stock put back as a SALE_VOID row with the value returned and who voided it", () => {
    const saleLines = [
      { id: "line1", saleId: "s1", saleNumber: "POS-00007", quantity: 3, soldAt: d("2026-09-16T08:00:00Z"), createdAt: d("2026-09-16T08:00:01Z"), cashierId: "u2", voidedById: "u1" },
    ];
    const voidDraws = [
      { batchId: "b1", quantity: 3, costPerUnit: 2, costMissing: false, sourceType: "SHOP_SALE_LINE", sourceId: "line1", drawnAt: d("2026-09-16T08:00:00Z") },
      { batchId: "b1", quantity: -3, costPerUnit: 2, costMissing: false, sourceType: "SHOP_SALE_VOID", sourceId: "line1", drawnAt: d("2026-09-17T08:00:00Z") },
    ];
    const rows = buildStockHistory({ batches, draws: voidDraws, adjustments: [], saleLines, userNames });
    expect(rows[0]).toMatchObject({
      id: "SALE_VOID:line1",
      type: "SALE_VOID",
      quantityChange: 3,
      value: 6,
      user: { id: "u1", name: "Amina" },
      sale: { id: "s1", saleNumber: "POS-00007" },
    });
    expect(rows[1]).toMatchObject({ id: "SALE:line1", quantityChange: -3 });
  });
});
