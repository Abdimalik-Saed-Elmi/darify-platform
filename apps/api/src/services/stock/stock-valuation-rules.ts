/**
 * Pure Stock valuation rules (no Prisma): what stock is worth, item by item
 * and batch by batch, as of a date. A batch's quantity left on a date is what
 * it received minus the draws (uses, sales, Stock Adjustments) taken from it
 * up to that date, so the report can be run for any past date. Covers
 * Supplies and Shop Products alike. Cost-missing batches add nothing to the
 * value; their quantity is reported instead (see `stockValueOf`).
 */
import { roundMoney, roundQuantity } from "./stock-rules";

export type StockKind = "SUPPLY" | "SHOP_PRODUCT";

/** Items list in this order: Supplies, then Shop Products. */
export const STOCK_KIND_ORDER: readonly StockKind[] = ["SUPPLY", "SHOP_PRODUCT"];

export type ValuationItem = {
  kind: StockKind;
  id: string;
  name: string;
  unitName: string | null;
  categoryName: string | null;
};

export type ValuationBatch = {
  id: string;
  itemKind: StockKind;
  itemId: string;
  source: "OPENING" | "STOCK_IN";
  receivedAt: Date;
  quantityReceived: number;
  costPerUnit: number;
  costMissing: boolean;
  expiresAt: Date | null;
  supplierName: string | null;
};

export type ValuationDraw = { batchId: string; quantity: number; drawnAt: Date };

/**
 * A cost write-down (Stock Adjustment COST_WRITE_DOWN): from adjustedAt on,
 * the batch is worth less. `costPerUnit` is its cost before the write-down.
 */
export type ValuationWriteDown = { batchId: string; adjustedAt: Date; costPerUnit: number };

export type ValuationBatchRow = {
  batchId: string;
  source: "OPENING" | "STOCK_IN";
  receivedAt: Date;
  expiresAt: Date | null;
  supplierName: string | null;
  quantityLeft: number;
  costPerUnit: number;
  costMissing: boolean;
  /** quantityLeft × costPerUnit in cents; 0 when the cost is missing. */
  value: number;
};

export type ValuationItemRow = {
  kind: StockKind;
  itemId: string;
  name: string;
  unitName: string | null;
  categoryName: string | null;
  /** Σ quantity left, in the item's base unit. */
  quantity: number;
  value: number;
  costMissingQuantity: number;
  batches: ValuationBatchRow[];
};

export type StockValuation = {
  asOf: Date;
  items: ValuationItemRow[];
  totals: {
    value: number;
    itemCount: number;
    batchCount: number;
    /** Mixed units across items; shown only as a warning that value is understated. */
    costMissingQuantity: number;
    byKind: Record<StockKind, number>;
  };
};

const QUANTITY_EPSILON = 1e-6;

export function buildStockValuation(input: {
  asOf: Date;
  items: ValuationItem[];
  batches: ValuationBatch[];
  draws: ValuationDraw[];
  writeDowns?: ValuationWriteDown[];
}): StockValuation {
  const asOf = input.asOf.getTime();

  // A batch's cost on the date: its cost before the first write-down made after it.
  const costBefore = new Map<string, { at: number; costPerUnit: number }>();
  for (const w of input.writeDowns ?? []) {
    const at = w.adjustedAt.getTime();
    if (at <= asOf) continue;
    const seen = costBefore.get(w.batchId);
    if (!seen || at < seen.at) costBefore.set(w.batchId, { at, costPerUnit: w.costPerUnit });
  }

  const drawnByBatch = new Map<string, number>();
  for (const d of input.draws) {
    if (d.drawnAt.getTime() > asOf) continue;
    drawnByBatch.set(d.batchId, (drawnByBatch.get(d.batchId) ?? 0) + d.quantity);
  }

  const itemKey = (kind: StockKind, id: string) => `${kind}:${id}`;
  const itemInfo = new Map(input.items.map((i) => [itemKey(i.kind, i.id), i]));
  const rows = new Map<string, ValuationItemRow>();

  const ordered = [...input.batches].sort(
    (a, b) => a.receivedAt.getTime() - b.receivedAt.getTime() || (a.id < b.id ? -1 : 1),
  );
  for (const b of ordered) {
    if (b.receivedAt.getTime() > asOf) continue;
    const quantityLeft = roundQuantity(b.quantityReceived - (drawnByBatch.get(b.id) ?? 0));
    if (quantityLeft <= QUANTITY_EPSILON) continue;

    const key = itemKey(b.itemKind, b.itemId);
    let row = rows.get(key);
    if (!row) {
      const info = itemInfo.get(key);
      row = {
        kind: b.itemKind,
        itemId: b.itemId,
        name: info?.name ?? "Unknown item",
        unitName: info?.unitName ?? null,
        categoryName: info?.categoryName ?? null,
        quantity: 0,
        value: 0,
        costMissingQuantity: 0,
        batches: [],
      };
      rows.set(key, row);
    }
    const costPerUnit = costBefore.get(b.id)?.costPerUnit ?? b.costPerUnit;
    const value = b.costMissing ? 0 : roundMoney(quantityLeft * costPerUnit);
    row.batches.push({
      batchId: b.id,
      source: b.source,
      receivedAt: b.receivedAt,
      expiresAt: b.expiresAt,
      supplierName: b.supplierName,
      quantityLeft,
      costPerUnit,
      costMissing: b.costMissing,
      value,
    });
    row.quantity = roundQuantity(row.quantity + quantityLeft);
    row.value = roundMoney(row.value + value);
    if (b.costMissing) row.costMissingQuantity = roundQuantity(row.costMissingQuantity + quantityLeft);
  }

  const items = [...rows.values()].sort(
    (a, b) =>
      STOCK_KIND_ORDER.indexOf(a.kind) - STOCK_KIND_ORDER.indexOf(b.kind) ||
      a.name.localeCompare(b.name) ||
      (a.itemId < b.itemId ? -1 : 1),
  );

  const byKind: Record<StockKind, number> = { SUPPLY: 0, SHOP_PRODUCT: 0 };
  let value = 0;
  let batchCount = 0;
  let costMissingQuantity = 0;
  for (const i of items) {
    byKind[i.kind] = roundMoney(byKind[i.kind] + i.value);
    value = roundMoney(value + i.value);
    batchCount += i.batches.length;
    costMissingQuantity = roundQuantity(costMissingQuantity + i.costMissingQuantity);
  }

  return {
    asOf: input.asOf,
    items,
    totals: { value, itemCount: items.length, batchCount, costMissingQuantity, byKind },
  };
}
