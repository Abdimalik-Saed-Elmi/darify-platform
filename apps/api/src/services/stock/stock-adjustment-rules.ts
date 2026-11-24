/**
 * Pure Stock Adjustment rules (no Prisma), for Supplies and Shop Products
 * alike (ADR-0003). A Stock Adjustment touches one Stock Batch and is one of:
 *
 * - QUANTITY_LOSS: damaged, expired, missing (or other) stock taken out of the
 *   batch. Value lost = quantity × the batch's cost.
 * - COST_WRITE_DOWN: the batch's cost per unit lowered (never raised) for the
 *   quantity it still holds. Value lost = quantity left × (old − new cost).
 *
 * The value lost is what the books post to Stock Losses (ticket 14).
 */
import {
  DAY_MS,
  parseDate,
  parseNumber,
  roundMoney,
  roundQuantity,
  roundUnitCost,
  StockRuleError,
} from "./stock-rules";

export const STOCK_ADJUSTMENT_KINDS = ["QUANTITY_LOSS", "COST_WRITE_DOWN"] as const;
export type StockAdjustmentKind = (typeof STOCK_ADJUSTMENT_KINDS)[number];

export const STOCK_ADJUSTMENT_REASONS = ["DAMAGED", "EXPIRED", "MISSING", "OTHER"] as const;
export type StockAdjustmentReason = (typeof STOCK_ADJUSTMENT_REASONS)[number];

const QUANTITY_EPSILON = 1e-6;

export type StockAdjustmentInput = {
  kind: unknown;
  /** QUANTITY_LOSS: how much was lost, in the base unit. */
  quantity?: unknown;
  /** COST_WRITE_DOWN: the new cost per base unit. */
  newCostPerUnit?: unknown;
  reason?: unknown;
  note?: unknown;
  /** Defaults to now. */
  adjustedAt?: unknown;
  now: Date;
};

export type AdjustableBatch = {
  id: string;
  quantityLeft: number;
  costPerUnit: number;
  costMissing: boolean;
  receivedAt: Date;
};

export type StockAdjustmentPlan = {
  kind: StockAdjustmentKind;
  batchId: string;
  reason: StockAdjustmentReason;
  note: string | null;
  /** Quantity taken out (loss) or quantity left whose cost was lowered (write-down). */
  quantity: number;
  /** The batch's cost per unit before the adjustment. */
  costPerUnit: number;
  /** Write-down only. */
  newCostPerUnit: number | null;
  valueLost: number;
  /** A loss from a cost-missing batch: valueLost is 0 until its cost is set. */
  costMissing: boolean;
  adjustedAt: Date;
};

const isKind = (v: unknown): v is StockAdjustmentKind =>
  STOCK_ADJUSTMENT_KINDS.includes(v as StockAdjustmentKind);
const isReason = (v: unknown): v is StockAdjustmentReason =>
  STOCK_ADJUSTMENT_REASONS.includes(v as StockAdjustmentReason);

/** Validate a Stock Adjustment against the batch it touches (read in the same transaction). */
export function planStockAdjustment(
  input: StockAdjustmentInput,
  batch: AdjustableBatch,
): StockAdjustmentPlan {
  if (!isKind(input.kind)) {
    throw new StockRuleError("Choose a quantity loss or a cost write-down");
  }
  if (!isReason(input.reason)) {
    throw new StockRuleError("A reason is required (damaged, expired, missing or other)");
  }
  const note = typeof input.note === "string" ? input.note.trim() || null : null;
  if (input.reason === "OTHER" && !note) {
    throw new StockRuleError("Add a note to explain the reason");
  }

  const adjustedAt =
    input.adjustedAt === undefined || input.adjustedAt === null || input.adjustedAt === ""
      ? input.now
      : parseDate(input.adjustedAt);
  if (!adjustedAt) throw new StockRuleError("Adjustment date is not a valid date");
  if (adjustedAt.getTime() > input.now.getTime() + DAY_MS) {
    throw new StockRuleError("Adjustment date cannot be in the future");
  }
  if (adjustedAt.getTime() < batch.receivedAt.getTime() - DAY_MS) {
    throw new StockRuleError("Adjustment date cannot be before the batch came in");
  }

  const base = { batchId: batch.id, reason: input.reason, note, adjustedAt };

  if (input.kind === "QUANTITY_LOSS") {
    const raw = parseNumber(input.quantity);
    const quantity = raw === null ? null : roundQuantity(raw);
    if (quantity === null || !(quantity > 0)) {
      throw new StockRuleError("Quantity lost must be greater than zero");
    }
    if (quantity > batch.quantityLeft + QUANTITY_EPSILON) {
      throw new StockRuleError(`This batch has only ${roundQuantity(batch.quantityLeft)} left`);
    }
    return {
      kind: "QUANTITY_LOSS",
      ...base,
      quantity,
      costPerUnit: batch.costPerUnit,
      newCostPerUnit: null,
      valueLost: batch.costMissing ? 0 : roundMoney(quantity * batch.costPerUnit),
      costMissing: batch.costMissing,
    };
  }

  if (input.reason === "MISSING") {
    throw new StockRuleError("Missing stock is a quantity loss, not a cost write-down");
  }
  if (batch.costMissing) {
    throw new StockRuleError("Set this batch's cost first, then write it down");
  }
  const quantity = roundQuantity(batch.quantityLeft);
  if (!(quantity > QUANTITY_EPSILON)) {
    throw new StockRuleError("This batch has no stock left to write down");
  }
  const raw = parseNumber(input.newCostPerUnit);
  if (raw === null) throw new StockRuleError("New cost per unit is required");
  if (raw < 0) throw new StockRuleError("New cost per unit cannot be negative");
  const newCostPerUnit = roundUnitCost(raw);
  if (!(newCostPerUnit < batch.costPerUnit)) {
    throw new StockRuleError(
      `New cost per unit must be lower than the batch's cost (${batch.costPerUnit})`,
    );
  }
  return {
    kind: "COST_WRITE_DOWN",
    ...base,
    quantity,
    costPerUnit: batch.costPerUnit,
    newCostPerUnit,
    valueLost: roundMoney(quantity * (batch.costPerUnit - newCostPerUnit)),
    costMissing: false,
  };
}

/**
 * A loss from a cost-missing batch, once that batch's cost is set: its value
 * lost at the real cost (see stock.service `setMissingBatchCost`).
 */
export function recostLoss(quantity: number, costPerUnit: number): number {
  return roundMoney(quantity * costPerUnit);
}
