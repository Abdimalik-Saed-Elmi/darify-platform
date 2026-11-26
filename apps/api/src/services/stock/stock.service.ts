import type { Prisma, StockAdjustment, StockBatch, StockItemKind } from "@prisma/client";
import { ObjectId } from "mongodb";
import {
  postCashAndBank,
  withCashAndBankTransaction,
  type TransactionRunner,
} from "@/services/financial/cash-and-bank-posting.service";
import { CASH_AND_BANK_REFERENCE } from "@/services/financial/cash-and-bank-rules";
import { assertBooksOpenFor } from "@/services/books/books.service";
import { nullOrUnsetArms } from "@/utils/mongo-filters";
import {
  postStockAdjustmentBooks,
  postStockBatchBooks,
  repostAfterBatchCostSet,
} from "./stock-postings.service";
import {
  allocateDraw,
  orderOldestFirst,
  planLegacyOpeningBatch,
  planSetBatchCost,
  quantityOnHandOf,
  roundMoney,
  roundQuantity,
  roundUnitCost,
  StockRuleError,
  stockValueOf,
  type BatchPlan,
  type DrawPlan,
  type StockInPlan,
} from "./stock-rules";
import {
  planStockAdjustment,
  recostLoss,
  type StockAdjustmentInput,
} from "./stock-adjustment-rules";

/**
 * The one path that changes stock, for Supplies and Shop Products alike
 * (ADR-0003). Stock is held as Stock Batches; an item's quantityOnHand is a
 * cached Σ quantityLeft of its batches and only changes here, in the same
 * transaction as the batch rows:
 *
 *   withStockTransaction(async (tx) => {
 *     const usageId = newStockRecordId();
 *     const draw = await drawStock(tx, { companyId, kind: "SUPPLY", itemId, quantity,
 *       source: { type: STOCK_DRAW_SOURCE.SUPPLY_USAGE, id: usageId }, drawnAt });
 *     await tx.inventoryUsage.create({ data: { id: usageId, ... } });
 *   });
 *
 * - Every operation writes the item document, so two operations on one item
 *   at once conflict and one is re-run: stock is never drawn twice.
 * - An item created before Stock Batches is opened lazily (one opening batch,
 *   cost missing) the first time stock is touched; see `ensureStockOpened`.
 * - The cost of every draw is the real cost of the batch it came from.
 */

export type StockItemRef = {
  companyId: string;
  kind: StockItemKind;
  /** InventoryItem.id (SUPPLY) or SaleProduct.id (SHOP_PRODUCT). */
  itemId: string;
};

/** `StockBatchDraw.sourceType`: what took the stock. Stored on rows — never rename one. */
export const STOCK_DRAW_SOURCE = {
  SUPPLY_USAGE: "SUPPLY_USAGE",
  SHOP_SALE_LINE: "SHOP_SALE_LINE",
  STOCK_ADJUSTMENT: "STOCK_ADJUSTMENT",
  /** Stock put back by a voided Shop sale: negative-quantity draws, sourceId = the sale line id. */
  SHOP_SALE_VOID: "SHOP_SALE_VOID",
} as const;
export type StockDrawSourceType = (typeof STOCK_DRAW_SOURCE)[keyof typeof STOCK_DRAW_SOURCE];

/** An id for a record created after the draws that point at it (pass it as `data.id`). */
export function newStockRecordId(): string {
  return new ObjectId().toHexString();
}

/**
 * Run stock work (and any Cash & Bank posting with it) in one transaction,
 * re-run on a MongoDB write conflict. Same runner as Cash & Bank, so a Stock In
 * paid now can move stock and money together.
 */
export function withStockTransaction<T>(
  work: (tx: Prisma.TransactionClient) => Promise<T>,
  options: { client?: TransactionRunner; maxAttempts?: number } = {},
): Promise<T> {
  return withCashAndBankTransaction(work, options);
}

// ---------------------------------------------------------------- items

type StockItem = {
  id: string;
  quantityOnHand: number;
  createdAt: Date;
  stockOpenedAt: Date | null;
};

const itemSelect = { id: true, quantityOnHand: true, createdAt: true, stockOpenedAt: true } as const;

async function findItem(tx: Prisma.TransactionClient, ref: StockItemRef): Promise<StockItem> {
  const where = { id: ref.itemId, companyId: ref.companyId, isDeleted: false };
  const item =
    ref.kind === "SUPPLY"
      ? await tx.inventoryItem.findFirst({ where, select: itemSelect })
      : await tx.saleProduct.findFirst({ where, select: itemSelect });
  if (!item) {
    throw new StockRuleError(ref.kind === "SUPPLY" ? "Supply not found" : "Shop Product not found");
  }
  return item;
}

async function updateItem(
  tx: Prisma.TransactionClient,
  ref: StockItemRef,
  data: { quantityDelta?: number; stockOpenedAt?: Date },
): Promise<StockItem> {
  const update = {
    quantityOnHand: { increment: data.quantityDelta ?? 0 },
    ...(data.stockOpenedAt ? { stockOpenedAt: data.stockOpenedAt } : {}),
  };
  const write = (data: typeof update | { quantityOnHand: number }) =>
    ref.kind === "SUPPLY"
      ? tx.inventoryItem.update({ where: { id: ref.itemId }, data, select: itemSelect })
      : tx.saleProduct.update({ where: { id: ref.itemId }, data, select: itemSelect });
  const item = await write(update);
  // Float increments drift (0.3 - 0.1 - 0.2); keep the cached sum clean.
  const clean = roundQuantity(item.quantityOnHand);
  return clean === item.quantityOnHand ? item : write({ quantityOnHand: clean });
}

/** The names of stocked items of one kind (Supplies or Shop Products), by id. Deleted items included: their stock is still stock. */
export async function stockItemNames(
  db: Prisma.TransactionClient,
  companyId: string,
  kind: StockItemKind,
  itemIds: string[],
): Promise<{ id: string; name: string }[]> {
  if (!itemIds.length) return [];
  return kind === "SUPPLY"
    ? db.inventoryItem.findMany({ where: { companyId, id: { in: itemIds } }, select: { id: true, name: true } })
    : db.saleProduct.findMany({ where: { companyId, id: { in: itemIds } }, select: { id: true, name: true } });
}

/**
 * The ids of the items of one kind that still hold stock and were never opened (items from before
 * Stock Batches). Was the Stock valuation report's own read (R9-27): the report file is stock code
 * now, and the read of a Shop Product stays in this file with the others.
 */
export async function unopenedStockItemIds(
  db: Prisma.TransactionClient,
  companyId: string,
  kind: StockItemKind,
): Promise<string[]> {
  // An unset field is not "null" in MongoDB: match both.
  const where = {
    companyId,
    isDeleted: false,
    quantityOnHand: { gt: 0 },
    OR: nullOrUnsetArms("stockOpenedAt", ["InventoryItem", "SaleProduct"]),
  };
  const rows =
    kind === "SUPPLY"
      ? await db.inventoryItem.findMany({ where, select: { id: true } })
      : await db.saleProduct.findMany({ where, select: { id: true } });
  return rows.map((r) => r.id);
}

/**
 * Name, unit and category of stocked items of one kind, by id, for the Stock valuation report.
 * Deleted items included: their stock is still stock. Was the report's own read (R9-27).
 */
export async function stockItemLabels(
  db: Prisma.TransactionClient,
  companyId: string,
  kind: StockItemKind,
  itemIds: string[],
): Promise<{ id: string; name: string; unitName: string | null; categoryName: string | null }[]> {
  if (!itemIds.length) return [];
  if (kind === "SUPPLY") {
    const supplies = await db.inventoryItem.findMany({
      where: { companyId, id: { in: itemIds } },
      select: {
        id: true,
        name: true,
        baseUnit: { select: { name: true } },
        category: { select: { name: true } },
      },
    });
    return supplies.map((s) => ({
      id: s.id,
      name: s.name,
      unitName: s.baseUnit?.name ?? null,
      categoryName: s.category?.name ?? null,
    }));
  }
  const products = await db.saleProduct.findMany({
    where: { companyId, id: { in: itemIds } },
    select: {
      id: true,
      name: true,
      unitOfMeasure: true,
      baseUnit: { select: { name: true } },
      category: { select: { name: true } },
    },
  });
  return products.map((p) => ({
    id: p.id,
    name: p.name,
    unitName: p.baseUnit?.name ?? p.unitOfMeasure ?? null,
    categoryName: p.category?.name ?? null,
  }));
}

const batchWhere = (ref: StockItemRef) => ({
  companyId: ref.companyId,
  itemKind: ref.kind,
  itemId: ref.itemId,
});

// ---------------------------------------------------------------- writes

type BatchExtras = {
  expiresAt?: Date | null;
  reference?: string | null;
  notes?: string | null;
  recordedById?: string | null;
};

/** What a paid Stock In adds to its batch (see `stockIn`). */
type StockInExtras = {
  id?: string;
  supplierId?: string | null;
  paidFromAccountId?: string | null;
  cashAndBankTransactionId?: string | null;
  totalCost?: number | null;
  enteredQuantity?: number | null;
  enteredInBuyingUnit?: boolean | null;
  enteredCostPerUnit?: number | null;
};

async function createBatch(
  tx: Prisma.TransactionClient,
  ref: StockItemRef,
  source: "OPENING" | "STOCK_IN",
  plan: BatchPlan,
  extras: BatchExtras & StockInExtras = {},
): Promise<StockBatch> {
  const paid: StockInExtras =
    source === "STOCK_IN"
      ? {
          ...(extras.id ? { id: extras.id } : {}),
          supplierId: extras.supplierId ?? null,
          paidFromAccountId: extras.paidFromAccountId ?? null,
          cashAndBankTransactionId: extras.cashAndBankTransactionId ?? null,
          totalCost: extras.totalCost ?? null,
          enteredQuantity: extras.enteredQuantity ?? null,
          enteredInBuyingUnit: extras.enteredInBuyingUnit ?? null,
          enteredCostPerUnit: extras.enteredCostPerUnit ?? null,
        }
      : {};
  return tx.stockBatch.create({
    data: {
      ...paid,
      ...batchWhere(ref),
      source,
      receivedAt: plan.receivedAt,
      quantityReceived: plan.quantity,
      quantityLeft: plan.quantity,
      costPerUnit: plan.costPerUnit,
      costMissing: plan.costMissing,
      expiresAt: extras.expiresAt ?? null,
      reference: extras.reference ?? null,
      notes: extras.notes ?? null,
      recordedById: extras.recordedById ?? null,
    },
  });
}

/**
 * A new item's Opening Stock (from `planOpeningBatch`): its first Stock Batch.
 * Create the item with quantityOnHand 0, then call this in the same transaction.
 */
export async function openStock(
  tx: Prisma.TransactionClient,
  input: StockItemRef & { plan: BatchPlan } & BatchExtras,
): Promise<StockBatch> {
  const item = await findItem(tx, input);
  if (item.stockOpenedAt) throw new StockRuleError("This item's Opening Stock is already set");
  if (roundQuantity(item.quantityOnHand) !== 0) {
    throw new StockRuleError("Create the item with no stock, then open it");
  }
  const batch = await createBatch(tx, input, "OPENING", input.plan, input);
  await updateItem(tx, input, {
    quantityDelta: input.plan.quantity,
    stockOpenedAt: input.plan.receivedAt,
  });
  // Dr Stock / Cr Opening Balances when dated on/after the Books Start Date.
  await postStockBatchBooks(tx, { companyId: input.companyId, batch });
  return batch;
}

/**
 * An item created before Stock Batches gets one opening batch at its current
 * quantity: at a Shop Product's stored unit cost if it has one, otherwise
 * flagged cost missing. Idempotent; called by every stock write, and
 * by reads that show batches. Two concurrent calls conflict on the item write,
 * so only one batch is ever made.
 */
export async function ensureStockOpened(
  tx: Prisma.TransactionClient,
  ref: StockItemRef,
): Promise<void> {
  const item = await findItem(tx, ref);
  if (item.stockOpenedAt) return;
  // A Shop Product may have a stored unit cost: its opening batch is then costed.
  const unitCost =
    ref.kind === "SHOP_PRODUCT"
      ? (
          await tx.saleProduct.findFirst({
            where: { id: ref.itemId, companyId: ref.companyId },
            select: { unitCost: true },
          })
        )?.unitCost ?? null
      : null;
  const plan = planLegacyOpeningBatch({ ...item, unitCost });
  if (plan) {
    const batch = await createBatch(tx, ref, "OPENING", plan, { notes: "Opening stock (existing item)" });
    // Dated when the item was created: normally before the Books Start Date (Opening Balances).
    await postStockBatchBooks(tx, { companyId: ref.companyId, batch });
  }
  await updateItem(tx, ref, { stockOpenedAt: plan?.receivedAt ?? item.createdAt });
}

/**
 * A new Stock Batch (quantity and cost already in base units), without moving
 * money. Staff-entered Stock In goes through `stockIn`, which also pays for it.
 */
export async function receiveStock(
  tx: Prisma.TransactionClient,
  input: StockItemRef & {
    quantity: number;
    costPerUnit: number;
    receivedAt: Date;
  } & BatchExtras &
    StockInExtras,
): Promise<{ batch: StockBatch; quantityOnHand: number }> {
  const quantity = roundQuantity(input.quantity);
  if (!(quantity > 0)) throw new StockRuleError("Quantity received must be greater than zero");
  if (!Number.isFinite(input.costPerUnit) || input.costPerUnit < 0) {
    throw new StockRuleError("Cost per unit must be zero or more");
  }
  await ensureStockOpened(tx, input);
  const batch = await createBatch(
    tx,
    input,
    "STOCK_IN",
    {
      quantity,
      costPerUnit: roundUnitCost(input.costPerUnit),
      receivedAt: input.receivedAt,
      costMissing: false,
    },
    input,
  );
  const item = await updateItem(tx, input, { quantityDelta: quantity });
  return { batch, quantityOnHand: roundQuantity(item.quantityOnHand) };
}

export type StockInResult = {
  batch: StockBatch;
  quantityOnHand: number;
  /** The AccountTransaction that paid for it; null for a $0 Stock In. */
  cashAndBankTransactionId: string | null;
};

/**
 * Stock In, paid now (from `planStockIn`): pays quantity × cost out of the
 * Cash & Bank Account and adds the Stock Batch, inside the caller's
 * transaction, so both land or neither does. Refuses to overdraw the account
 * or to pay from an inactive one. The batch records the Supplier, the account,
 * the AccountTransaction (referenceType STOCK_IN, referenceId = batch id) and
 * the quantity and cost as entered. Works for Supplies and Shop Products.
 *
 *   withStockTransaction((tx) => stockIn(tx, { ...ref, plan, itemName, recordedById }))
 */
export async function stockIn(
  tx: Prisma.TransactionClient,
  input: StockItemRef & {
    plan: StockInPlan;
    /** For the Cash & Bank statement line. */
    description?: string;
  } & BatchExtras,
): Promise<StockInResult> {
  const { plan } = input;
  if (plan.supplierId) {
    const supplier = await tx.supplier.findFirst({
      where: { id: plan.supplierId, companyId: input.companyId, isActive: true },
      select: { id: true },
    });
    if (!supplier) throw new StockRuleError("Supplier not found or inactive");
  }

  await assertBooksOpenFor(tx, input.companyId, plan.receivedAt, "This Stock In");
  const batchId = newStockRecordId();
  const [posted] = await postCashAndBank(tx, {
    companyId: input.companyId,
    entries: plan.totalCost > 0
      ? [{ accountId: plan.cashAndBankAccountId, type: "DEBIT", amount: plan.totalCost }]
      : [],
    referenceType: CASH_AND_BANK_REFERENCE.STOCK_IN,
    referenceId: batchId,
    description: input.description ?? "Stock In",
    requireFunds: true,
    requireActive: true,
  });
  if (!posted) {
    // $0 Stock In: nothing to pay, but the account must still be a real, active one.
    const account = await tx.account.findFirst({
      where: { id: plan.cashAndBankAccountId, companyId: input.companyId, isDeleted: false, isActive: true },
      select: { id: true },
    });
    if (!account) throw new StockRuleError("Cash & Bank Account not found or inactive");
  }

  const { batch, quantityOnHand } = await receiveStock(tx, {
    ...input,
    quantity: plan.quantity,
    costPerUnit: plan.costPerUnit,
    receivedAt: plan.receivedAt,
    expiresAt: plan.expiresAt,
    id: batchId,
    supplierId: plan.supplierId,
    paidFromAccountId: plan.cashAndBankAccountId,
    cashAndBankTransactionId: posted?.transactionId ?? null,
    totalCost: plan.totalCost,
    enteredQuantity: plan.entered.quantity,
    enteredInBuyingUnit: plan.entered.inBuyingUnit,
    enteredCostPerUnit: plan.entered.costPerUnit,
  });
  // Dr Stock (by kind) / Cr the Cash & Bank Account it was paid from.
  await postStockBatchBooks(tx, { companyId: input.companyId, batch });
  return { batch, quantityOnHand, cashAndBankTransactionId: posted?.transactionId ?? null };
}

/**
 * Take stock out for a use, sale line, or Stock Adjustment: oldest batch first,
 * or only `batchId`. Writes one StockBatchDraw per batch touched, pointing at
 * `source`. Throws StockRuleError if the stock is not there.
 */
export async function drawStock(
  tx: Prisma.TransactionClient,
  input: StockItemRef & {
    quantity: number;
    batchId?: string | null;
    source: { type: StockDrawSourceType; id: string };
    drawnAt: Date;
  },
): Promise<DrawPlan & { quantityOnHand: number }> {
  await ensureStockOpened(tx, input);
  const batches = await tx.stockBatch.findMany({
    where: { ...batchWhere(input), quantityLeft: { gt: 0 } },
  });
  const plan = allocateDraw(batches, input.quantity, { batchId: input.batchId });

  for (const a of plan.allocations) {
    const updated = await tx.stockBatch.update({
      where: { id: a.batchId },
      data: { quantityLeft: { decrement: a.quantity } },
    });
    if (updated.quantityLeft < -1e-6) throw new StockRuleError("Not enough stock in this batch");
    if (Math.abs(updated.quantityLeft) < 1e-6 && updated.quantityLeft !== 0) {
      await tx.stockBatch.update({ where: { id: a.batchId }, data: { quantityLeft: 0 } });
    }
  }
  await tx.stockBatchDraw.createMany({
    data: plan.allocations.map((a) => ({
      ...batchWhere(input),
      batchId: a.batchId,
      quantity: a.quantity,
      costPerUnit: a.costPerUnit,
      costMissing: a.costMissing,
      sourceType: input.source.type,
      sourceId: input.source.id,
      drawnAt: input.drawnAt,
    })),
  });

  const drawn = roundQuantity(plan.allocations.reduce((s, a) => s + a.quantity, 0));
  const item = await updateItem(tx, input, { quantityDelta: -drawn });
  return { ...plan, quantityOnHand: roundQuantity(item.quantityOnHand) };
}

export type ReturnedDraw = {
  batchId: string;
  quantity: number;
  costPerUnit: number;
  costMissing: boolean;
};

/**
 * Put back everything one record drew (e.g. a voided Shop sale line), into the
 * exact batches it came from, at the cost it left at. Each original draw gets
 * a matching negative-quantity StockBatchDraw pointing at `returnAs`, dated
 * `returnedAt`, so the Stock valuation for any date before the return still
 * shows the stock as gone, and from the return on shows it back. The batches'
 * quantityLeft and the item's quantityOnHand rise by the same amount, keeping
 * quantityOnHand = Σ quantityLeft. Refuses if nothing was drawn or if it was
 * already returned.
 */
export async function returnDrawnStock(
  tx: Prisma.TransactionClient,
  input: StockItemRef & {
    source: { type: StockDrawSourceType; id: string };
    returnAs: { type: StockDrawSourceType; id: string };
    returnedAt: Date;
  },
): Promise<{ returned: ReturnedDraw[]; quantityOnHand: number }> {
  const already = await tx.stockBatchDraw.count({
    where: { ...batchWhere(input), sourceType: input.returnAs.type, sourceId: input.returnAs.id },
  });
  if (already > 0) throw new StockRuleError("This stock has already been returned");
  const draws = await tx.stockBatchDraw.findMany({
    where: { ...batchWhere(input), sourceType: input.source.type, sourceId: input.source.id },
  });
  const returned: ReturnedDraw[] = draws
    .filter((d) => d.quantity > 0)
    .map((d) => ({
      batchId: d.batchId,
      quantity: d.quantity,
      costPerUnit: d.costPerUnit,
      costMissing: d.costMissing,
    }));
  if (returned.length === 0) throw new StockRuleError("No stock was taken for this record");

  for (const r of returned) {
    await tx.stockBatch.update({
      where: { id: r.batchId },
      data: { quantityLeft: { increment: r.quantity } },
    });
  }
  await tx.stockBatchDraw.createMany({
    data: returned.map((r) => ({
      ...batchWhere(input),
      batchId: r.batchId,
      quantity: -r.quantity,
      costPerUnit: r.costPerUnit,
      costMissing: r.costMissing,
      sourceType: input.returnAs.type,
      sourceId: input.returnAs.id,
      drawnAt: input.returnedAt,
    })),
  });

  const total = roundQuantity(returned.reduce((s, r) => s + r.quantity, 0));
  const item = await updateItem(tx, input, { quantityDelta: total });
  return { returned, quantityOnHand: roundQuantity(item.quantityOnHand) };
}

/**
 * Set a cost-missing batch's cost (once). Draws already taken from it are
 * re-costed so repair costs and, later, the books use the real cost, along
 * with the Supply usages' and Shop sale lines' totalCost and the Stock
 * Adjustments' value lost.
 */
export async function setMissingBatchCost(
  tx: Prisma.TransactionClient,
  input: StockItemRef & { batchId: string; costPerUnit: unknown },
): Promise<StockBatch> {
  const batch = await tx.stockBatch.findFirst({
    where: { ...batchWhere(input), id: input.batchId },
  });
  if (!batch) throw new StockRuleError("Stock Batch not found");
  const costPerUnit = planSetBatchCost(batch, input.costPerUnit);
  const updated = await tx.stockBatch.update({
    where: { id: batch.id },
    data: { costPerUnit, costMissing: false },
  });
  const recosted = await tx.stockBatchDraw.findMany({
    where: { batchId: batch.id, costMissing: true },
    select: { sourceType: true, sourceId: true },
  });
  await tx.stockBatchDraw.updateMany({
    where: { batchId: batch.id, costMissing: true },
    data: { costPerUnit, costMissing: false },
  });

  // Keep the records' cached cost in step with their draws.
  const usageIds = [
    ...new Set(
      recosted.filter((d) => d.sourceType === STOCK_DRAW_SOURCE.SUPPLY_USAGE).map((d) => d.sourceId),
    ),
  ];
  for (const usageId of usageIds) {
    const draws = await tx.stockBatchDraw.findMany({
      where: { sourceType: STOCK_DRAW_SOURCE.SUPPLY_USAGE, sourceId: usageId },
      select: { quantity: true, costPerUnit: true, costMissing: true },
    });
    await tx.inventoryUsage.updateMany({
      where: { id: usageId, companyId: input.companyId },
      data: {
        totalCost: roundMoney(
          draws.reduce((s, d) => s + (d.costMissing ? 0 : roundMoney(d.quantity * d.costPerUnit)), 0),
        ),
        costMissing: draws.some((d) => d.costMissing),
      },
    });
  }
  const saleLineIds = [
    ...new Set(
      recosted.filter((d) => d.sourceType === STOCK_DRAW_SOURCE.SHOP_SALE_LINE).map((d) => d.sourceId),
    ),
  ];
  for (const lineId of saleLineIds) {
    const draws = await tx.stockBatchDraw.findMany({
      where: { sourceType: STOCK_DRAW_SOURCE.SHOP_SALE_LINE, sourceId: lineId },
      select: { quantity: true, costPerUnit: true, costMissing: true },
    });
    await tx.posSaleLineItem.updateMany({
      where: { id: lineId, companyId: input.companyId },
      data: {
        totalCost: roundMoney(
          draws.reduce((s, d) => s + (d.costMissing ? 0 : roundMoney(d.quantity * d.costPerUnit)), 0),
        ),
        costMissing: draws.some((d) => d.costMissing),
      },
    });
  }
  const losses = await tx.stockAdjustment.findMany({
    where: { batchId: batch.id, kind: "QUANTITY_LOSS", costMissing: true },
    select: { id: true, quantity: true },
  });
  for (const loss of losses) {
    await tx.stockAdjustment.update({
      where: { id: loss.id },
      data: { costPerUnit, valueLost: recostLoss(loss.quantity, costPerUnit), costMissing: false },
    });
  }
  // The books: re-post the batch's Opening Stock and every event that drew from it, at their own dates.
  await repostAfterBatchCostSet(tx, { companyId: input.companyId, batch: updated, draws: recosted });
  return updated;
}

export type StockAdjustmentResult = {
  adjustment: StockAdjustment;
  quantityOnHand: number;
};

/**
 * A Stock Adjustment of one batch (Building Managers and admins; the caller
 * checks the role), validated by `planStockAdjustment` against the batch as
 * read in this transaction:
 *
 * - QUANTITY_LOSS draws the quantity from that batch (StockBatchDraw
 *   sourceType STOCK_ADJUSTMENT, sourceId = the adjustment id) at its cost.
 * - COST_WRITE_DOWN lowers the batch's cost per unit for what it still holds;
 *   later draws take the new cost, earlier ones keep theirs.
 *
 * Either way the StockAdjustment row records the value lost (for Stock
 * Losses in the books, ticket 14). Works for Supplies and Shop Products.
 *
 *   withStockTransaction((tx) => adjustStock(tx, { ...ref, batchId, adjustment, recordedById }))
 */
export async function adjustStock(
  tx: Prisma.TransactionClient,
  input: StockItemRef & {
    batchId: string;
    adjustment: Omit<StockAdjustmentInput, "now">;
    recordedById: string;
    now?: Date;
  },
): Promise<StockAdjustmentResult> {
  await ensureStockOpened(tx, input);
  const batch = await tx.stockBatch.findFirst({
    where: { ...batchWhere(input), id: input.batchId },
  });
  if (!batch) throw new StockRuleError("Stock Batch not found");
  const plan = planStockAdjustment({ ...input.adjustment, now: input.now ?? new Date() }, batch);
  await assertBooksOpenFor(tx, input.companyId, plan.adjustedAt, "This Stock Adjustment");

  const id = newStockRecordId();
  let quantityOnHand: number;
  if (plan.kind === "QUANTITY_LOSS") {
    const draw = await drawStock(tx, {
      ...input,
      quantity: plan.quantity,
      batchId: batch.id,
      source: { type: STOCK_DRAW_SOURCE.STOCK_ADJUSTMENT, id },
      drawnAt: plan.adjustedAt,
    });
    quantityOnHand = draw.quantityOnHand;
  } else {
    await tx.stockBatch.update({
      where: { id: batch.id },
      data: { costPerUnit: plan.newCostPerUnit! },
    });
    // Write the item too, so this conflicts with any draw running at the same time.
    const item = await updateItem(tx, input, {});
    quantityOnHand = roundQuantity(item.quantityOnHand);
  }

  const adjustment = await tx.stockAdjustment.create({
    data: {
      id,
      ...batchWhere(input),
      batchId: batch.id,
      kind: plan.kind,
      reason: plan.reason,
      note: plan.note,
      quantity: plan.quantity,
      costPerUnit: plan.costPerUnit,
      newCostPerUnit: plan.newCostPerUnit,
      valueLost: plan.valueLost,
      costMissing: plan.costMissing,
      adjustedAt: plan.adjustedAt,
      recordedById: input.recordedById,
    },
  });
  // Dr Stock Losses / Cr Stock (by kind), for the value lost.
  await postStockAdjustmentBooks(tx, { companyId: input.companyId, adjustmentId: adjustment.id });
  return { adjustment, quantityOnHand };
}

// ---------------------------------------------------------------- reads

/** Whether stock has come in (beyond the Opening Stock) or gone out through batches. */
export async function hasStockMovements(
  db: Prisma.TransactionClient,
  ref: StockItemRef,
): Promise<boolean> {
  const [stockIns, draws] = await Promise.all([
    db.stockBatch.count({ where: { ...batchWhere(ref), source: "STOCK_IN" } }),
    db.stockBatchDraw.count({ where: batchWhere(ref) }),
  ]);
  return stockIns + draws > 0;
}

/** An item's Stock Batches, oldest first (empty batches included). */
export async function listStockBatches(
  db: Prisma.TransactionClient,
  ref: StockItemRef,
): Promise<StockBatch[]> {
  const batches = await db.stockBatch.findMany({
    where: batchWhere(ref),
    orderBy: [{ receivedAt: "asc" }, { createdAt: "asc" }],
  });
  return orderOldestFirst(batches);
}

export type StockSummary = {
  batches: StockBatch[];
  /** Σ quantity left (equals the item's quantityOnHand). */
  quantityOnHand: number;
  /** Σ quantity left × batch cost, excluding cost-missing batches. */
  value: number;
  /** Quantity sitting in cost-missing batches. */
  costMissingQuantity: number;
};

export async function getStockSummary(
  db: Prisma.TransactionClient,
  ref: StockItemRef,
): Promise<StockSummary> {
  const batches = await listStockBatches(db, ref);
  return { batches, quantityOnHand: quantityOnHandOf(batches), ...stockValueOf(batches) };
}
