import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { adjustStock, openStock, receiveStock, setMissingBatchCost, withStockTransaction } from "./stock.service";
import { previewSupplyUsage, recordSupplyUsage, StockAccessError } from "./supply-usage.service";

const C = "c1";

function setup() {
  const db = new FakePrisma();
  db.defaults.stockBatch = { expiresAt: null, reference: null, notes: null, recordedById: null };
  db.defaults.ownerLedgerTransaction = { isDeleted: false };
  db.seed("inventoryItem", {
    id: "s1",
    companyId: C,
    name: "Pipe tape",
    isDeleted: false,
    isActive: true,
    quantityOnHand: 0,
    stockOpenedAt: null,
  });
  db.seed("building", { id: "bA", companyId: C });
  db.seed("unit", { id: "uOwned", companyId: C, buildingId: "bA", isDeleted: false });
  db.seed("unit", { id: "uFree", companyId: C, buildingId: "bA", isDeleted: false });
  db.seed("unit", { id: "uOther", companyId: C, buildingId: "bB", isDeleted: false });
  db.seed("user", { id: "owner1", name: "Hodan" });
  db.seed("ownership", {
    companyId: C,
    unitId: "uOwned",
    ownerId: "owner1",
    isActive: true,
    isDeleted: false,
    startDate: new Date("2025-01-01"),
  });
  db.seed("maintenanceRequest", { id: "mr1", companyId: C, buildingId: "bA", unitId: "uOwned", isDeleted: false });
  db.seed("maintenanceRequest", { id: "mrB", companyId: C, buildingId: "bA", unitId: null, isDeleted: false });
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) =>
    withStockTransaction(work, { client: db.runner });
  const ref = { companyId: C, kind: "SUPPLY" as const, itemId: "s1" };
  return { db, run, ref };
}

/** 10 at $2 (opening) then 12 at $3 (Stock In). */
async function twoBatches(ctx: ReturnType<typeof setup>) {
  await ctx.run((tx) =>
    openStock(tx, {
      ...ctx.ref,
      plan: { quantity: 10, costPerUnit: 2, receivedAt: new Date("2026-09-01"), costMissing: false },
    }),
  );
  const { batch } = await ctx.run((tx) =>
    receiveStock(tx, { ...ctx.ref, quantity: 12, costPerUnit: 3, receivedAt: new Date("2026-09-10") }),
  );
  const opening = ctx.db.all("stockBatch").find((b) => b.source === "OPENING")!;
  return { openingId: opening.id as string, stockInId: batch.id };
}

const usedAt = new Date("2026-10-02T09:00:00Z");
const base = { companyId: C, itemId: "s1", usedAt, recordedById: "staff1" };

describe("recordSupplyUsage", () => {
  it("takes oldest batch first and records quantity and cost from each batch (10 at $2 + 2 at $3 = $26)", async () => {
    const ctx = setup();
    await twoBatches(ctx);
    const result = await ctx.run((tx) => recordSupplyUsage(tx, { ...base, quantity: 12 }));

    expect(result.draw.allocations.map((a) => [a.quantity, a.costPerUnit, a.cost])).toEqual([
      [10, 2, 20],
      [2, 3, 6],
    ]);
    expect(result.usage).toMatchObject({ quantityUsed: 12, totalCost: 26, costMissing: false });
    expect(result.usage.unitCost ?? null).toBeNull();
    expect(result.quantityOnHand).toBe(10);
    const draws = ctx.db.all("stockBatchDraw");
    expect(draws).toHaveLength(2);
    expect(draws.every((d) => d.sourceType === "SUPPLY_USAGE" && d.sourceId === result.usage.id)).toBe(true);
    expect(ctx.db.all("inventoryItem")[0].quantityOnHand).toBe(10);
  });

  it("takes stock only from the batch picked", async () => {
    const ctx = setup();
    const { stockInId } = await twoBatches(ctx);
    const result = await ctx.run((tx) =>
      recordSupplyUsage(tx, { ...base, quantity: 4, batchId: stockInId }),
    );
    expect(result.usage).toMatchObject({ totalCost: 12, batchId: stockInId });
    expect(ctx.db.all("stockBatch").map((b) => b.quantityLeft)).toEqual([10, 8]);
  });

  it("is rejected without enough stock, and nothing is written", async () => {
    const ctx = setup();
    const { openingId } = await twoBatches(ctx);
    await expect(ctx.run((tx) => recordSupplyUsage(tx, { ...base, quantity: 23 }))).rejects.toThrow(
      "Not enough stock (22 on hand)",
    );
    await expect(
      ctx.run((tx) => recordSupplyUsage(tx, { ...base, quantity: 11, batchId: openingId })),
    ).rejects.toThrow("Not enough stock in this batch");
    expect(ctx.db.all("inventoryUsage")).toHaveLength(0);
    expect(ctx.db.all("stockBatchDraw")).toHaveLength(0);
  });

  it("is for the Maintenance Request's Unit when linked", async () => {
    const ctx = setup();
    await twoBatches(ctx);
    const { usage } = await ctx.run((tx) =>
      recordSupplyUsage(tx, { ...base, quantity: 1, maintenanceRequestId: "mr1" }),
    );
    expect(usage).toMatchObject({ maintenanceRequestId: "mr1", unitId: "uOwned", chargedToOwner: false });
    await expect(
      ctx.run((tx) => recordSupplyUsage(tx, { ...base, quantity: 1, maintenanceRequestId: "mrB", unitId: "uOther" })),
    ).rejects.toThrow("not in the Maintenance Request's Building");
  });

  it("keeps a Building Manager to their Buildings", async () => {
    const ctx = setup();
    await twoBatches(ctx);
    await expect(
      ctx.run((tx) => recordSupplyUsage(tx, { ...base, quantity: 1, unitId: "uOther", allowedBuildingIds: ["bA"] })),
    ).rejects.toBeInstanceOf(StockAccessError);
  });
});

describe("Charge to Owner", () => {
  it("posts the usage cost as an Owner Charge in the same transaction", async () => {
    const ctx = setup();
    await twoBatches(ctx);
    const result = await ctx.run((tx) =>
      recordSupplyUsage(tx, { ...base, quantity: 12, unitId: "uOwned", chargeToOwner: true }),
    );

    const ledger = ctx.db.all("ownerLedgerTransaction");
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({
      ownerId: "owner1",
      unitId: "uOwned",
      type: "OWNER_CHARGE",
      amount: 26,
      runningBalance: -26,
      referenceType: "SUPPLY_USAGE",
      referenceId: result.usage.id,
      recordedById: "staff1",
    });
    expect(result.usage).toMatchObject({
      chargedToOwner: true,
      ownerId: "owner1",
      ownerLedgerTransactionId: ledger[0].id,
    });
    expect(result.ownerCharge).toMatchObject({ ownerId: "owner1", amount: 26 });
  });

  it("is refused on a Unit with no Owner", async () => {
    const ctx = setup();
    await twoBatches(ctx);
    await expect(
      ctx.run((tx) => recordSupplyUsage(tx, { ...base, quantity: 1, unitId: "uFree", chargeToOwner: true })),
    ).rejects.toThrow("no Owner");
    expect(ctx.db.all("stockBatchDraw")).toHaveLength(0);
  });

  it("rolls back the stock and the Owner Charge when saving the usage fails", async () => {
    const ctx = setup();
    await twoBatches(ctx);
    ctx.db.failOn.add("inventoryUsage");
    await expect(
      ctx.run((tx) => recordSupplyUsage(tx, { ...base, quantity: 12, unitId: "uOwned", chargeToOwner: true })),
    ).rejects.toThrow("inventoryUsage.create failed");
    expect(ctx.db.all("ownerLedgerTransaction")).toHaveLength(0);
    expect(ctx.db.all("stockBatchDraw")).toHaveLength(0);
    expect(ctx.db.all("stockBatch").map((b) => b.quantityLeft)).toEqual([10, 12]);
    expect(ctx.db.all("inventoryItem")[0].quantityOnHand).toBe(22);
  });

  it("two usages at once never take the same stock", async () => {
    const ctx = setup();
    await twoBatches(ctx);
    const results = await Promise.allSettled([
      ctx.run((tx) => recordSupplyUsage(tx, { ...base, quantity: 15 })),
      ctx.run((tx) => recordSupplyUsage(tx, { ...base, quantity: 15 })),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(ctx.db.all("inventoryItem")[0].quantityOnHand).toBe(7);
  });
});

describe("previewSupplyUsage", () => {
  it("shows the split and cost and whether the Unit has an Owner, writing nothing", async () => {
    const ctx = setup();
    await twoBatches(ctx);
    const preview = await previewSupplyUsage(ctx.db.direct, {
      companyId: C,
      itemId: "s1",
      quantity: "12",
      maintenanceRequestId: "mr1",
    });
    expect(preview).toMatchObject({
      split: { totalCost: 26, hasMissingCost: false },
      error: null,
      unitId: "uOwned",
      owner: { id: "owner1", name: "Hodan" },
      canChargeToOwner: true,
    });
    const free = await previewSupplyUsage(ctx.db.direct, { companyId: C, itemId: "s1", quantity: 50, unitId: "uFree" });
    expect(free).toMatchObject({ split: null, owner: null, canChargeToOwner: false });
    expect(free.error).toContain("Not enough stock");
    expect(ctx.db.all("stockBatchDraw")).toHaveLength(0);
  });
});

describe("adjustStock", () => {
  it("a quantity loss takes stock out of the batch and records the value lost", async () => {
    const ctx = setup();
    const { stockInId } = await twoBatches(ctx);
    const { adjustment, quantityOnHand } = await ctx.run((tx) =>
      adjustStock(tx, {
        ...ctx.ref,
        batchId: stockInId,
        adjustment: { kind: "QUANTITY_LOSS", quantity: 2, reason: "DAMAGED" },
        recordedById: "mgr1",
        now: new Date("2026-10-05"),
      }),
    );
    expect(adjustment).toMatchObject({
      kind: "QUANTITY_LOSS",
      reason: "DAMAGED",
      quantity: 2,
      costPerUnit: 3,
      valueLost: 6,
      batchId: stockInId,
      recordedById: "mgr1",
      itemKind: "SUPPLY",
      itemId: "s1",
    });
    expect(quantityOnHand).toBe(20);
    expect(ctx.db.all("stockBatchDraw")).toEqual([
      expect.objectContaining({ batchId: stockInId, quantity: 2, sourceType: "STOCK_ADJUSTMENT", sourceId: adjustment.id }),
    ]);
  });

  it("a cost write-down lowers the batch cost; later usage takes the new cost", async () => {
    const ctx = setup();
    const { openingId } = await twoBatches(ctx);
    const { adjustment } = await ctx.run((tx) =>
      adjustStock(tx, {
        ...ctx.ref,
        batchId: openingId,
        adjustment: { kind: "COST_WRITE_DOWN", newCostPerUnit: 1.5, reason: "EXPIRED" },
        recordedById: "mgr1",
        now: new Date("2026-10-05"),
      }),
    );
    expect(adjustment).toMatchObject({ quantity: 10, costPerUnit: 2, newCostPerUnit: 1.5, valueLost: 5 });
    expect(ctx.db.all("stockBatch").find((b) => b.id === openingId)!.costPerUnit).toBe(1.5);
    const { usage } = await ctx.run((tx) => recordSupplyUsage(tx, { ...base, quantity: 10 }));
    expect(usage.totalCost).toBe(15);
  });

  it("refuses a write-down above the cost and rolls back", async () => {
    const ctx = setup();
    const { openingId } = await twoBatches(ctx);
    await expect(
      ctx.run((tx) =>
        adjustStock(tx, {
          ...ctx.ref,
          batchId: openingId,
          adjustment: { kind: "COST_WRITE_DOWN", newCostPerUnit: 5, reason: "DAMAGED" },
          recordedById: "mgr1",
        }),
      ),
    ).rejects.toThrow("lower than");
    expect(ctx.db.all("stockAdjustment")).toHaveLength(0);
  });
});

describe("setMissingBatchCost re-costs usage and losses", () => {
  it("updates the usage's totalCost and the loss's value lost", async () => {
    const ctx = setup();
    const item = ctx.db.all("inventoryItem")[0];
    item.quantityOnHand = 8; // existing Supply from before batches
    item.createdAt = new Date("2025-01-01");
    const { usage } = await ctx.run((tx) => recordSupplyUsage(tx, { ...base, quantity: 3 }));
    expect(usage).toMatchObject({ totalCost: 0, costMissing: true });
    const batchId = ctx.db.all("stockBatch")[0].id as string;
    await ctx.run((tx) =>
      adjustStock(tx, {
        ...ctx.ref,
        batchId,
        adjustment: { kind: "QUANTITY_LOSS", quantity: 1, reason: "MISSING" },
        recordedById: "mgr1",
        now: new Date("2026-10-05"),
      }),
    );
    await ctx.run((tx) => setMissingBatchCost(tx, { ...ctx.ref, batchId, costPerUnit: 4 }));

    expect(ctx.db.all("inventoryUsage")[0]).toMatchObject({ totalCost: 12, costMissing: false });
    expect(ctx.db.all("stockAdjustment")[0]).toMatchObject({ valueLost: 4, costPerUnit: 4, costMissing: false });
  });
});
