/**
 * Pure Stock Batch rules (no Prisma), shared by Supplies and Shop Products.
 * See ADR-0003: stock is held as Stock Batches, each with its own cost per
 * unit, drawn oldest batch first unless staff pick one. Quantities are always
 * in the item's base Unit of Measure. `stock.service.ts` applies these.
 */
import { JournalRuleError } from "@/services/books/journal-rules";

/** A rule the user broke (shown to them as a 400). */
export class StockRuleError extends Error {
  readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = "StockRuleError";
  }
}

/**
 * The user-facing message when `err` is a broken stock rule (respond 400), else
 * null. Includes the books' rules a stock event can break (e.g. dated before
 * the Books Start Date).
 */
export function stockRuleMessage(err: unknown): string | null {
  return err instanceof StockRuleError || err instanceof JournalRuleError ? err.message : null;
}

/** Quantities are Float: round away binary drift (0.1 + 0.2). */
export const roundQuantity = (n: number) => Math.round(n * 1e6) / 1e6;
/** Money in cents. */
export const roundMoney = (n: number) => Math.round(n * 100) / 100;
/** A cost per base unit keeps sub-cent precision (a box of 3 at $1 → $0.3333). */
export const roundUnitCost = (n: number) => Math.round(n * 1e4) / 1e4;

const QUANTITY_EPSILON = 1e-6;
export const DAY_MS = 24 * 60 * 60 * 1000;

export function parseNumber(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).trim());
  return Number.isFinite(n) ? n : null;
}

export function parseDate(value: unknown): Date | null {
  if (value === undefined || value === null || value === "") return null;
  const d = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d;
}

// ---------------------------------------------------------------- units

export type ItemUnits = {
  baseUnitId: string;
  buyingUnitId: string | null;
  buyingUnitSize: number | null;
};

/** An item's base unit (required) and optional buying unit holding a fixed number of base units. */
export function planItemUnits(input: {
  baseUnitId?: string | null;
  buyingUnitId?: string | null;
  buyingUnitSize?: unknown;
}): ItemUnits {
  const baseUnitId = input.baseUnitId?.trim();
  if (!baseUnitId) throw new StockRuleError("Base unit is required");
  const buyingUnitId = input.buyingUnitId?.trim() || null;
  if (!buyingUnitId) return { baseUnitId, buyingUnitId: null, buyingUnitSize: null };
  if (buyingUnitId === baseUnitId) {
    throw new StockRuleError("The buying unit must differ from the base unit");
  }
  const size = parseNumber(input.buyingUnitSize);
  if (size === null || size <= 0) {
    throw new StockRuleError("How many base units are in one buying unit? Enter a number above zero");
  }
  return { baseUnitId, buyingUnitId, buyingUnitSize: roundQuantity(size) };
}

function buyingSize(buyingUnitSize: number | null): number {
  if (!buyingUnitSize || buyingUnitSize <= 0) {
    throw new StockRuleError("This item has no buying unit");
  }
  return buyingUnitSize;
}

/** A quantity entered in the buying unit or the base unit, in base units. */
export function toBaseQuantity(input: {
  quantity: number;
  inBuyingUnit: boolean;
  buyingUnitSize: number | null;
}): number {
  if (!input.inBuyingUnit) return roundQuantity(input.quantity);
  return roundQuantity(input.quantity * buyingSize(input.buyingUnitSize));
}

/** A cost per buying unit (or per base unit), as a cost per base unit. */
export function toBaseCostPerUnit(input: {
  costPerUnit: number;
  inBuyingUnit: boolean;
  buyingUnitSize: number | null;
}): number {
  if (!input.inBuyingUnit) return roundUnitCost(input.costPerUnit);
  return roundUnitCost(input.costPerUnit / buyingSize(input.buyingUnitSize));
}

// ---------------------------------------------------------------- batches

export type BatchPlan = {
  quantity: number;
  costPerUnit: number;
  receivedAt: Date;
  costMissing: boolean;
};

/** Opening stock, Opening cost per unit and opening date of a new item → its first Stock Batch. */
export function planOpeningBatch(input: {
  openingStock: unknown;
  openingCostPerUnit: unknown;
  openingDate: unknown;
  now: Date;
}): BatchPlan {
  const quantity = parseNumber(input.openingStock);
  if (quantity === null) throw new StockRuleError("Opening stock is required");
  if (quantity < 0) throw new StockRuleError("Opening stock cannot be negative");
  const cost = parseNumber(input.openingCostPerUnit);
  if (cost === null) throw new StockRuleError("Opening cost per unit is required");
  if (cost < 0) throw new StockRuleError("Opening cost per unit cannot be negative");
  const receivedAt = parseDate(input.openingDate);
  if (!receivedAt) throw new StockRuleError("Opening date is required");
  // A day of slack: "today" in the Company's timezone may be ahead of UTC.
  if (receivedAt.getTime() > input.now.getTime() + DAY_MS) {
    throw new StockRuleError("Opening date cannot be in the future");
  }
  return {
    quantity: roundQuantity(quantity),
    costPerUnit: roundUnitCost(cost),
    receivedAt,
    costMissing: false,
  };
}

/**
 * An item that existed before Stock Batches: its current quantity becomes one
 * opening batch, dated when the item was created. Its cost is the Shop
 * Product's stored unit cost when it has one, otherwise unknown ("cost
 * missing") until someone sets it once. Nothing to open when it holds nothing.
 */
export function planLegacyOpeningBatch(item: {
  quantityOnHand: number;
  createdAt: Date;
  /** A Shop Product's stored cost, if it had one: then the cost is known. */
  unitCost?: number | null;
}): BatchPlan | null {
  const quantity = roundQuantity(item.quantityOnHand);
  if (!(quantity > 0)) return null;
  const cost = item.unitCost;
  if (cost != null && Number.isFinite(cost) && cost >= 0) {
    return { quantity, costPerUnit: roundUnitCost(cost), receivedAt: item.createdAt, costMissing: false };
  }
  return { quantity, costPerUnit: 0, receivedAt: item.createdAt, costMissing: true };
}

/** A cost-missing batch's cost can be set once. */
export function planSetBatchCost(batch: { costMissing: boolean }, costPerUnit: unknown): number {
  if (!batch.costMissing) throw new StockRuleError("This Stock Batch's cost is already set");
  const cost = parseNumber(costPerUnit);
  if (cost === null) throw new StockRuleError("Cost per unit is required");
  if (cost < 0) throw new StockRuleError("Cost per unit cannot be negative");
  return roundUnitCost(cost);
}

export type BatchLike = {
  id: string;
  receivedAt: Date;
  createdAt?: Date;
  quantityLeft: number;
  costPerUnit: number;
  costMissing: boolean;
};

/** The order stock is used and sold in: oldest received first. */
export function orderOldestFirst<T extends BatchLike>(batches: T[]): T[] {
  const time = (d?: Date) => (d ? d.getTime() : 0);
  return [...batches].sort(
    (a, b) =>
      time(a.receivedAt) - time(b.receivedAt) ||
      time(a.createdAt) - time(b.createdAt) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

/** An item's quantity on hand is always the sum of quantity left across its batches. */
export function quantityOnHandOf(batches: Pick<BatchLike, "quantityLeft">[]): number {
  return roundQuantity(batches.reduce((sum, b) => sum + b.quantityLeft, 0));
}

/**
 * What the stock is worth: Σ quantity left × batch cost. Cost-missing batches
 * add nothing; their quantity is reported so the page can say so.
 */
export function stockValueOf(
  batches: Pick<BatchLike, "quantityLeft" | "costPerUnit" | "costMissing">[],
): { value: number; costMissingQuantity: number } {
  let value = 0;
  let costMissingQuantity = 0;
  for (const b of batches) {
    if (b.costMissing) costMissingQuantity += b.quantityLeft;
    else value += b.quantityLeft * b.costPerUnit;
  }
  return { value: roundMoney(value), costMissingQuantity: roundQuantity(costMissingQuantity) };
}

export type DrawAllocation = {
  batchId: string;
  quantity: number;
  costPerUnit: number;
  costMissing: boolean;
  /** quantity × costPerUnit, in cents. */
  cost: number;
};

export type DrawPlan = {
  allocations: DrawAllocation[];
  totalCost: number;
  /** Some of it came from a cost-missing batch, so totalCost is a lower bound. */
  hasMissingCost: boolean;
};

/**
 * Split a use, sale or Stock Adjustment across batches: oldest batch first, or
 * only the batch staff picked. Rejected if the stock is not there.
 */
export function allocateDraw(
  batches: BatchLike[],
  quantity: number,
  options: { batchId?: string | null } = {},
): DrawPlan {
  const wanted = roundQuantity(quantity);
  if (!(wanted > 0)) throw new StockRuleError("Quantity must be greater than zero");

  let candidates: BatchLike[];
  if (options.batchId) {
    const chosen = batches.find((b) => b.id === options.batchId);
    if (!chosen) throw new StockRuleError("Stock Batch not found");
    candidates = [chosen];
  } else {
    candidates = orderOldestFirst(batches);
  }

  const available = quantityOnHandOf(candidates);
  if (available + QUANTITY_EPSILON < wanted) {
    throw new StockRuleError(
      options.batchId
        ? `Not enough stock in this batch (${available} left)`
        : `Not enough stock (${available} on hand)`,
    );
  }

  const allocations: DrawAllocation[] = [];
  let remaining = wanted;
  for (const b of candidates) {
    if (remaining <= QUANTITY_EPSILON) break;
    if (b.quantityLeft <= QUANTITY_EPSILON) continue;
    const take = roundQuantity(Math.min(b.quantityLeft, remaining));
    allocations.push({
      batchId: b.id,
      quantity: take,
      costPerUnit: b.costPerUnit,
      costMissing: b.costMissing,
      cost: roundMoney(take * b.costPerUnit),
    });
    remaining = roundQuantity(remaining - take);
  }

  return {
    allocations,
    totalCost: roundMoney(allocations.reduce((s, a) => s + a.cost, 0)),
    hasMissingCost: allocations.some((a) => a.costMissing),
  };
}

// ---------------------------------------------------------------- Stock In

export type StockInPlan = {
  /** In base units. */
  quantity: number;
  /** Per base unit. */
  costPerUnit: number;
  /** What leaves the Cash & Bank Account: quantity × cost as entered, in cents. */
  totalCost: number;
  receivedAt: Date;
  expiresAt: Date | null;
  cashAndBankAccountId: string;
  supplierId: string | null;
  /** What staff typed, kept on the batch so the Stock In reads back as entered. */
  entered: { quantity: number; inBuyingUnit: boolean; costPerUnit: number };
};

/**
 * A Stock In as entered (quantity and cost in the buying unit or the base
 * unit) → the batch in base units and the amount paid. Everything is paid when
 * bought, so a Cash & Bank Account is required; a Supplier is optional.
 */
export function planStockIn(
  input: {
    quantity: unknown;
    inBuyingUnit?: boolean;
    costPerUnit: unknown;
    receivedAt?: unknown;
    expiresAt?: unknown;
    cashAndBankAccountId?: string | null;
    supplierId?: string | null;
    now: Date;
  },
  item: { buyingUnitSize: number | null },
): StockInPlan {
  const enteredQuantity = parseNumber(input.quantity);
  if (enteredQuantity === null || !(enteredQuantity > 0)) {
    throw new StockRuleError("Quantity received must be greater than zero");
  }
  const enteredCost = parseNumber(input.costPerUnit);
  if (enteredCost === null || enteredCost < 0) {
    throw new StockRuleError("Cost per unit is required (zero or more)");
  }
  const cashAndBankAccountId = input.cashAndBankAccountId?.trim();
  if (!cashAndBankAccountId) {
    throw new StockRuleError("Choose the Cash & Bank Account this stock was paid from");
  }
  const receivedAt =
    input.receivedAt === undefined || input.receivedAt === null || input.receivedAt === ""
      ? input.now
      : parseDate(input.receivedAt);
  if (!receivedAt) throw new StockRuleError("Date received is not a valid date");
  if (receivedAt.getTime() > input.now.getTime() + DAY_MS) {
    throw new StockRuleError("Date received cannot be in the future");
  }
  const expiresAt =
    input.expiresAt === undefined || input.expiresAt === null || input.expiresAt === ""
      ? null
      : parseDate(input.expiresAt);
  if (input.expiresAt && !expiresAt) throw new StockRuleError("Expiry date is not a valid date");
  if (expiresAt && expiresAt.getTime() < receivedAt.getTime() - DAY_MS) {
    throw new StockRuleError("Expiry date cannot be before the date received");
  }

  const inBuyingUnit = !!input.inBuyingUnit;
  const units = { inBuyingUnit, buyingUnitSize: item.buyingUnitSize };
  return {
    quantity: toBaseQuantity({ quantity: enteredQuantity, ...units }),
    costPerUnit: toBaseCostPerUnit({ costPerUnit: enteredCost, ...units }),
    totalCost: roundMoney(enteredQuantity * enteredCost),
    receivedAt,
    expiresAt,
    cashAndBankAccountId,
    supplierId: input.supplierId?.trim() || null,
    entered: { quantity: roundQuantity(enteredQuantity), inBuyingUnit, costPerUnit: enteredCost },
  };
}

// ---------------------------------------------------------------- status

/** A batch with stock left that expires within this many days shows "Expiring soon". */
export const EXPIRING_SOON_WINDOW_DAYS = 30;

export type StockLevel = "OK" | "LOW" | "OUT";
export type StockBadge = "LOW" | "OUT" | "EXPIRING_SOON";
export type StockStatusFilter = "LOW" | "OUT" | "EXPIRING_SOON";

export type StockStatus = {
  /** OUT at zero; LOW at or below the minimum level; otherwise OK. */
  level: StockLevel;
  /** A batch with stock left expires within the window (or already has). */
  expiringSoon: boolean;
  /** Quantity left in those batches. */
  expiringQuantity: number;
  /** Earliest expiry among batches with stock left. */
  nextExpiryAt: Date | null;
  /** Badges to show, in order. */
  badges: StockBadge[];
};

/** Status of a Supply or Shop Product: Low / Out / Expiring soon. */
export function classifyStockStatus(input: {
  quantityOnHand: number;
  minimumStockLevel: number;
  batches: { quantityLeft: number; expiresAt: Date | null }[];
  now: Date;
  windowDays?: number;
}): StockStatus {
  const onHand = roundQuantity(input.quantityOnHand);
  const level: StockLevel =
    onHand <= QUANTITY_EPSILON ? "OUT" : onHand <= input.minimumStockLevel ? "LOW" : "OK";

  const windowEnd = input.now.getTime() + (input.windowDays ?? EXPIRING_SOON_WINDOW_DAYS) * DAY_MS;
  let nextExpiryAt: Date | null = null;
  let expiringQuantity = 0;
  for (const b of input.batches) {
    if (!b.expiresAt || b.quantityLeft <= QUANTITY_EPSILON) continue;
    if (!nextExpiryAt || b.expiresAt.getTime() < nextExpiryAt.getTime()) nextExpiryAt = b.expiresAt;
    if (b.expiresAt.getTime() <= windowEnd) expiringQuantity += b.quantityLeft;
  }
  const expiringSoon = expiringQuantity > QUANTITY_EPSILON;

  const badges: StockBadge[] = [];
  if (level !== "OK") badges.push(level);
  if (expiringSoon) badges.push("EXPIRING_SOON");
  return {
    level,
    expiringSoon,
    expiringQuantity: roundQuantity(expiringQuantity),
    nextExpiryAt,
    badges,
  };
}

export type StockStatusSummary = {
  total: number;
  ok: number;
  low: number;
  out: number;
  expiringSoon: number;
};

/** Summary counts for the list; an item may be both Low/Out and Expiring soon. */
export function summarizeStockStatuses(
  statuses: Pick<StockStatus, "level" | "expiringSoon">[],
): StockStatusSummary {
  const summary: StockStatusSummary = { total: 0, ok: 0, low: 0, out: 0, expiringSoon: 0 };
  for (const s of statuses) {
    summary.total++;
    if (s.level === "OK") summary.ok++;
    else if (s.level === "LOW") summary.low++;
    else summary.out++;
    if (s.expiringSoon) summary.expiringSoon++;
  }
  return summary;
}

/** The list's status filter: exactly the items a badge (and its summary count) covers. */
export function matchesStockStatusFilter(
  status: Pick<StockStatus, "level" | "expiringSoon">,
  filter: StockStatusFilter | null | undefined,
): boolean {
  if (!filter) return true;
  if (filter === "LOW") return status.level === "LOW";
  if (filter === "OUT") return status.level === "OUT";
  return status.expiringSoon;
}

/** Parse a `status` query value into a filter (unknown values mean no filter). */
export function parseStockStatusFilter(value: unknown): StockStatusFilter | null {
  const v = String(value ?? "").trim().toUpperCase();
  return v === "LOW" || v === "OUT" || v === "EXPIRING_SOON" ? v : null;
}
