/**
 * Pure Stock history rules (no Prisma): one item's Stock In, use, sale and
 * Stock Adjustment rows, newest first, with who recorded each. Works for
 * Supplies and Shop Products alike: quantities come from Stock Batches and
 * the StockBatchDraws that point at each record (sourceType + sourceId).
 */
import { roundMoney, roundQuantity } from "./stock-rules";

export type StockHistoryType =
  | "OPENING"
  | "STOCK_IN"
  | "USE"
  | "SALE"
  /** Stock put back by a voided Shop sale (+). */
  | "SALE_VOID"
  | "LOSS"
  | "WRITE_DOWN"
  | "OUT";

export type HistoryBatch = {
  id: string;
  source: "OPENING" | "STOCK_IN";
  receivedAt: Date;
  createdAt: Date;
  quantityReceived: number;
  /** Current cost (after any write-down). */
  costPerUnit: number;
  costMissing: boolean;
  /** Stock In: what was paid. */
  totalCost: number | null;
  recordedById: string | null;
  reference: string | null;
};

export type HistoryDraw = {
  batchId: string;
  quantity: number;
  costPerUnit: number;
  costMissing: boolean;
  sourceType: string;
  sourceId: string;
  drawnAt: Date;
};

export type HistoryAdjustment = {
  id: string;
  kind: "QUANTITY_LOSS" | "COST_WRITE_DOWN";
  reason: string;
  note: string | null;
  batchId: string;
  quantity: number;
  costPerUnit: number;
  newCostPerUnit: number | null;
  valueLost: number;
  costMissing: boolean;
  adjustedAt: Date;
  createdAt: Date;
  recordedById: string;
};

export type HistoryUsage = {
  id: string;
  quantityUsed: number;
  usedAt: Date;
  createdAt: Date;
  recordedById: string;
  reason: string | null;
  /** Legacy typed cost (usages from before Stock Batches). */
  unitCost: number | null;
  maintenanceRequest: { id: string; title: string } | null;
  unit: { id: string; unitNumber: string } | null;
  chargedToOwner: boolean | null;
};

/** A Shop sale line of this product. Lines from before Stock Batches have no draws. */
export type HistorySaleLine = {
  id: string;
  saleId: string;
  saleNumber: string;
  quantity: number;
  soldAt: Date;
  createdAt: Date;
  cashierId: string;
  /** Set when the sale was voided: who voided it (shown on the SALE_VOID row). */
  voidedById?: string | null;
};

export type DrawGroupBatch = {
  batchId: string;
  quantity: number;
  costPerUnit: number;
  costMissing: boolean;
  cost: number;
};

export type DrawGroup = {
  sourceType: string;
  sourceId: string;
  drawnAt: Date;
  quantity: number;
  /** Σ cost of the draws with a known cost. */
  cost: number;
  costMissing: boolean;
  batches: DrawGroupBatch[];
};

export type StockHistoryRow = {
  /** Unique across types: "<type>:<sourceId>". */
  id: string;
  type: StockHistoryType;
  /** The Stock Batch, usage, sale line or Stock Adjustment id. */
  sourceId: string;
  at: Date;
  /** + in, − out, 0 for a cost write-down. Base unit. */
  quantityChange: number;
  /** Stock In: cost bought at; use/sale/loss: cost taken out; write-down: value lost. */
  value: number | null;
  costMissing: boolean;
  user: { id: string; name: string | null } | null;
  reason?: string | null;
  note?: string | null;
  reference?: string | null;
  batchId?: string;
  batches?: DrawGroupBatch[];
  costPerUnit?: number;
  newCostPerUnit?: number | null;
  maintenanceRequest?: { id: string; title: string } | null;
  unit?: { id: string; unitNumber: string } | null;
  chargedToOwner?: boolean;
  /** SALE rows: the sale the line belongs to. */
  sale?: { id: string; saleNumber: string };
};

/** One record's draws added up, keyed "<sourceType>:<sourceId>". */
export function groupDrawsBySource(draws: HistoryDraw[]): Map<string, DrawGroup> {
  const groups = new Map<string, DrawGroup>();
  for (const d of draws) {
    const key = `${d.sourceType}:${d.sourceId}`;
    let g = groups.get(key);
    if (!g) {
      g = {
        sourceType: d.sourceType,
        sourceId: d.sourceId,
        drawnAt: d.drawnAt,
        quantity: 0,
        cost: 0,
        costMissing: false,
        batches: [],
      };
      groups.set(key, g);
    }
    const cost = d.costMissing ? 0 : roundMoney(d.quantity * d.costPerUnit);
    g.batches.push({
      batchId: d.batchId,
      quantity: d.quantity,
      costPerUnit: d.costPerUnit,
      costMissing: d.costMissing,
      cost,
    });
    g.quantity = roundQuantity(g.quantity + d.quantity);
    g.cost = roundMoney(g.cost + cost);
    if (d.costMissing) g.costMissing = true;
  }
  return groups;
}

const SOURCE_ROW_TYPE: Record<string, StockHistoryType> = {
  SUPPLY_USAGE: "USE",
  SHOP_SALE_LINE: "SALE",
  STOCK_ADJUSTMENT: "LOSS",
  SHOP_SALE_VOID: "SALE_VOID",
};

export function buildStockHistory(input: {
  batches: HistoryBatch[];
  draws: HistoryDraw[];
  adjustments: HistoryAdjustment[];
  usages?: HistoryUsage[];
  saleLines?: HistorySaleLine[];
  userNames: Map<string, string>;
}): StockHistoryRow[] {
  const user = (id: string | null | undefined) =>
    id ? { id, name: input.userNames.get(id) ?? null } : null;
  const rows: (StockHistoryRow & { recordedAt: Date })[] = [];

  // A batch's cost when it came in: before its first write-down, if any.
  const firstWriteDown = new Map<string, HistoryAdjustment>();
  for (const a of input.adjustments) {
    if (a.kind !== "COST_WRITE_DOWN") continue;
    const seen = firstWriteDown.get(a.batchId);
    if (!seen || a.adjustedAt.getTime() < seen.adjustedAt.getTime()) firstWriteDown.set(a.batchId, a);
  }
  for (const b of input.batches) {
    const originalCost = firstWriteDown.get(b.id)?.costPerUnit ?? b.costPerUnit;
    rows.push({
      id: `${b.source}:${b.id}`,
      type: b.source,
      sourceId: b.id,
      at: b.receivedAt,
      recordedAt: b.createdAt,
      quantityChange: b.quantityReceived,
      value: b.costMissing ? null : b.totalCost ?? roundMoney(b.quantityReceived * originalCost),
      costMissing: b.costMissing,
      user: user(b.recordedById),
      reference: b.reference,
    });
  }

  const usages = new Map((input.usages ?? []).map((u) => [u.id, u]));
  const adjustments = new Map(input.adjustments.map((a) => [a.id, a]));
  const saleLines = new Map((input.saleLines ?? []).map((l) => [l.id, l]));
  const saleRow = (l: HistorySaleLine) => ({
    recordedAt: l.createdAt,
    user: user(l.cashierId),
    sale: { id: l.saleId, saleNumber: l.saleNumber },
  });
  const usageRow = (u: HistoryUsage) => ({
    reason: u.reason,
    maintenanceRequest: u.maintenanceRequest,
    unit: u.unit,
    chargedToOwner: !!u.chargedToOwner,
  });

  for (const g of groupDrawsBySource(input.draws).values()) {
    const type = SOURCE_ROW_TYPE[g.sourceType] ?? "OUT";
    const base = {
      id: `${type}:${g.sourceId}`,
      type,
      sourceId: g.sourceId,
      at: g.drawnAt,
      recordedAt: g.drawnAt,
      quantityChange: -g.quantity,
      // A return (negative draws) carries a negative cost: show the value put back.
      value: Math.abs(g.cost),
      costMissing: g.costMissing,
      user: null as StockHistoryRow["user"],
      batches: g.batches,
    };
    if (type === "USE") {
      const u = usages.get(g.sourceId);
      rows.push(
        u ? { ...base, recordedAt: u.createdAt, user: user(u.recordedById), ...usageRow(u) } : base,
      );
    } else if (type === "SALE") {
      const l = saleLines.get(g.sourceId);
      rows.push(l ? { ...base, ...saleRow(l) } : base);
    } else if (type === "SALE_VOID") {
      const l = saleLines.get(g.sourceId);
      rows.push(l ? { ...base, user: user(l.voidedById), sale: { id: l.saleId, saleNumber: l.saleNumber } } : base);
    } else if (type === "LOSS") {
      const a = adjustments.get(g.sourceId);
      rows.push(
        a
          ? {
              ...base,
              recordedAt: a.createdAt,
              user: user(a.recordedById),
              reason: a.reason,
              note: a.note,
              batchId: a.batchId,
              costPerUnit: a.costPerUnit,
            }
          : base,
      );
    } else {
      rows.push(base);
    }
  }

  // Usages from before Stock Batches have no draws.
  const drawn = new Set(input.draws.filter((d) => d.sourceType === "SUPPLY_USAGE").map((d) => d.sourceId));
  for (const u of usages.values()) {
    if (drawn.has(u.id)) continue;
    rows.push({
      id: `USE:${u.id}`,
      type: "USE",
      sourceId: u.id,
      at: u.usedAt,
      recordedAt: u.createdAt,
      quantityChange: -u.quantityUsed,
      value: u.unitCost != null ? roundMoney(u.quantityUsed * u.unitCost) : null,
      costMissing: u.unitCost == null,
      user: user(u.recordedById),
      ...usageRow(u),
    });
  }

  // Sale lines from before Stock Batches have no draws either; their cost is unknown.
  const sold = new Set(input.draws.filter((d) => d.sourceType === "SHOP_SALE_LINE").map((d) => d.sourceId));
  for (const l of saleLines.values()) {
    if (sold.has(l.id)) continue;
    rows.push({
      id: `SALE:${l.id}`,
      type: "SALE",
      sourceId: l.id,
      at: l.soldAt,
      quantityChange: -l.quantity,
      value: null,
      costMissing: true,
      ...saleRow(l),
    });
  }

  for (const a of input.adjustments) {
    if (a.kind !== "COST_WRITE_DOWN") continue;
    rows.push({
      id: `WRITE_DOWN:${a.id}`,
      type: "WRITE_DOWN",
      sourceId: a.id,
      at: a.adjustedAt,
      recordedAt: a.createdAt,
      quantityChange: 0,
      value: a.valueLost,
      costMissing: false,
      user: user(a.recordedById),
      reason: a.reason,
      note: a.note,
      batchId: a.batchId,
      costPerUnit: a.costPerUnit,
      newCostPerUnit: a.newCostPerUnit,
    });
  }

  rows.sort(
    (x, y) =>
      y.at.getTime() - x.at.getTime() ||
      y.recordedAt.getTime() - x.recordedAt.getTime() ||
      (x.id < y.id ? 1 : x.id > y.id ? -1 : 0),
  );
  return rows.map(({ recordedAt: _recordedAt, ...row }) => row);
}
