import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Brief 17, P2-1 slice 7, R9-27 (a): opening the stock items from before Stock
 * Batches is the stock area's write, and the books ask for it through the
 * stock port (`stockSubledger().openLegacyItems`) where they used to import
 * `openLegacyStockItems`. The Stock valuation report reads its items through
 * the stock service.
 *
 * The global prisma client is an in-memory FakePrisma, as in the WaafiPay
 * suites: the opening runs on the app's own client, one transaction per item.
 */

const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));

vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { registerBooksModulePorts } from "@/routes/books-module-ports";
import { resetCatchUpProvidersForTests } from "@/services/books/ports/catch-up-port";
import { resetSourceDescribersForTests } from "@/services/books/ports/source-port";
import { resetSubledgersForTests, stockSubledger } from "@/services/books/ports/subledger-port";
import { getStockValuationReport } from "@/services/report/stock-valuation.service";
import { resetDrawRepostsForTests } from "@/services/stock/stock-postings.service";
import { stockItemLabels, unopenedStockItemIds } from "@/services/stock/stock.service";

const C = "c1";
const OTHER = "c2";
const at = (d: string) => new Date(`${d}T08:00:00Z`);

function setup() {
  const db = new FakePrisma();
  h.db = db;
  db.defaults.stockBatch = { expiresAt: null, reference: null, notes: null, recordedById: null };
  db.seed("company", { id: C, currency: "USD" });
  const item = { companyId: C, isDeleted: false, isActive: true, quantityOnHand: 0, stockOpenedAt: null, createdAt: at("2026-09-01") };
  // Two Supplies from before Stock Batches, one with stock and one without; one already opened.
  db.seed("inventoryItem", { ...item, id: "s-legacy", name: "Bulbs", quantityOnHand: 4 });
  db.seed("inventoryItem", { ...item, id: "s-empty", name: "Pipe tape", quantityOnHand: 0 });
  db.seed("inventoryItem", { ...item, id: "s-opened", name: "Paint", quantityOnHand: 2, stockOpenedAt: at("2026-09-02") });
  db.seed("inventoryItem", { ...item, id: "s-deleted", name: "Old locks", quantityOnHand: 9, isDeleted: true });
  db.seed("inventoryItem", { ...item, id: "s-other", companyId: OTHER, name: "Theirs", quantityOnHand: 7 });
  // A Shop Product from before Stock Batches, cost unknown.
  db.seed("saleProductCategory", { id: "cat1", companyId: C, name: "Drinks" });
  db.seed("saleProduct", { ...item, id: "p-legacy", categoryId: "cat1", name: "Juice", sellingPrice: 2, unitCost: null, unitOfMeasure: "bottle", quantityOnHand: 5 });
  return db;
}

const batches = () => h.db.all("stockBatch");
const batchOf = (itemId: string) => batches().filter((b) => b.itemId === itemId);
const itemRow = (model: "inventoryItem" | "saleProduct", id: string) => h.db.all(model).find((i) => i.id === id)!;

beforeEach(() => {
  setup();
  registerBooksModulePorts();
});

afterEach(() => {
  resetCatchUpProvidersForTests();
  resetSubledgersForTests();
  resetSourceDescribersForTests();
  resetDrawRepostsForTests();
});

describe("R9-27: the books open legacy stock items through the stock port", () => {
  it("opens every never-opened item of the Company that holds stock, once, and nothing else", async () => {
    await stockSubledger().openLegacyItems(C);

    expect(batchOf("s-legacy")).toHaveLength(1);
    expect(batchOf("s-legacy")[0]).toMatchObject({ companyId: C, itemKind: "SUPPLY", source: "OPENING", quantityReceived: 4, costMissing: true });
    expect(batchOf("p-legacy")).toHaveLength(1);
    expect(batchOf("p-legacy")[0]).toMatchObject({ companyId: C, itemKind: "SHOP_PRODUCT", source: "OPENING", quantityReceived: 5, costMissing: true });
    expect(itemRow("inventoryItem", "s-legacy").stockOpenedAt).toBeTruthy();
    expect(itemRow("saleProduct", "p-legacy").stockOpenedAt).toBeTruthy();

    // No stock, already opened, deleted, or another Company's: left alone.
    expect(batchOf("s-empty")).toHaveLength(0);
    expect(batchOf("s-opened")).toHaveLength(0);
    expect(batchOf("s-deleted")).toHaveLength(0);
    expect(batchOf("s-other")).toHaveLength(0);
    expect(itemRow("inventoryItem", "s-other").stockOpenedAt).toBeNull();
    expect(batches()).toHaveLength(2);

    // Asked again (every GET of the Opening Balances or the health check asks): nothing more is written.
    await stockSubledger().openLegacyItems(C);
    expect(batches()).toHaveLength(2);
  });

  it("opens only the kinds asked for", async () => {
    await stockSubledger().openLegacyItems(C, ["SUPPLY"]);
    expect(batchOf("s-legacy")).toHaveLength(1);
    expect(batchOf("p-legacy")).toHaveLength(0);
    expect(itemRow("saleProduct", "p-legacy").stockOpenedAt).toBeNull();
  });

  it("with no stock area registered the books' call throws; it never skips the opening quietly", () => {
    resetSubledgersForTests();
    expect(() => stockSubledger()).toThrow(/no stock subledger registered/);
  });
});

describe("R9-27: the Stock valuation report's item reads are in the stock service", () => {
  it("unopenedStockItemIds lists the never-opened items of one kind that hold stock", async () => {
    expect(await unopenedStockItemIds(h.db.direct, C, "SUPPLY")).toEqual(["s-legacy"]);
    expect(await unopenedStockItemIds(h.db.direct, C, "SHOP_PRODUCT")).toEqual(["p-legacy"]);
    expect(await unopenedStockItemIds(h.db.direct, OTHER, "SUPPLY")).toEqual(["s-other"]);
  });

  it("stockItemLabels names the items asked for, within the Company, deleted ones included; no ids, no read", async () => {
    expect(await stockItemLabels(h.db.direct, C, "SUPPLY", [])).toEqual([]);
    const supplies = await stockItemLabels(h.db.direct, C, "SUPPLY", ["s-legacy", "s-deleted", "s-other"]);
    expect(supplies.map((s) => s.id).sort()).toEqual(["s-deleted", "s-legacy"]);
    expect(supplies.find((s) => s.id === "s-legacy")).toMatchObject({ name: "Bulbs", unitName: null, categoryName: null });
    const products = await stockItemLabels(h.db.direct, C, "SHOP_PRODUCT", ["p-legacy"]);
    // No base unit on the product: the unit shown is its own unitOfMeasure, as the report showed it.
    expect(products).toEqual([expect.objectContaining({ id: "p-legacy", name: "Juice", unitName: "bottle" })]);
  });

  it("the report opens the legacy items it is asked about and values them, cost missing", async () => {
    const report = await getStockValuationReport({ companyId: C, asOf: at("2026-12-31"), kinds: ["SUPPLY", "SHOP_PRODUCT"] });
    expect(batches()).toHaveLength(2);
    expect(JSON.stringify(report)).toContain("Bulbs");
    expect(JSON.stringify(report)).toContain("Juice");
    expect(JSON.stringify(report)).not.toContain("Theirs");
  });
});
