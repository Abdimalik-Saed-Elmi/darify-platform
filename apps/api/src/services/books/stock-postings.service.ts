import type { Prisma, StockBatch } from "@prisma/client";
import { findActiveJournalEntry, getBooksStartDate, postJournalEntry, reverseJournalEntry, type JournalSource } from "./books.service";
import { JOURNAL_SOURCE, type JournalLineInput } from "./posting-plans";
import { catchUpBatchCostAfterOpening } from "./opening-catch-up.service";
import {
  planOpeningStockJournal,
  planShopAccountPaymentJournal,
  planShopSaleJournal,
  planStockAdjustmentJournal,
  planStockInJournal,
  planSupplyUsageJournal,
} from "./stock-posting-plans";

/**
 * Stock and Shop into the books (ticket 14). Each function runs inside the
 * caller's stock / Cash & Bank transaction, right after the event is written,
 * so the event and its Journal Entry commit together or not at all. Each reads
 * the saved record and posts from it, so the same code re-posts an event when
 * a cost-missing batch it drew from gets its cost (`repostAfterBatchCostSet`).
 *
 * Nothing posts before the Books Start Date is set or for an event dated
 * before it (that stock and money belong to the Opening Balances). The stock
 * and Shop services refuse money and stock movements dated before it once
 * it is set, except an item's Opening Stock.
 */

type Db = Prisma.TransactionClient;

const STOCK_DRAW_SOURCE_FOR_BOOKS = {
  SUPPLY_USAGE: "SUPPLY_USAGE",
  SHOP_SALE_LINE: "SHOP_SALE_LINE",
  STOCK_ADJUSTMENT: "STOCK_ADJUSTMENT",
} as const;

// ------------------------------------------------------------ plan from record

export function batchPosting(batch: StockBatch): { source: JournalSource; memo: string; lines: JournalLineInput[] | null } {
  if (batch.source === "STOCK_IN") {
    return {
      source: { type: JOURNAL_SOURCE.STOCK_IN, id: batch.id },
      memo: batch.itemKind === "SUPPLY" ? "Stock In (Supply)" : "Stock In (Shop Product)",
      lines: planStockInJournal({
        kind: batch.itemKind,
        totalCost: batch.totalCost,
        paidFromAccountId: batch.paidFromAccountId,
      }),
    };
  }
  return {
    source: { type: JOURNAL_SOURCE.STOCK_OPENING, id: batch.id },
    memo: batch.itemKind === "SUPPLY" ? "Opening Stock (Supply)" : "Opening Stock (Shop Product)",
    lines: planOpeningStockJournal({
      kind: batch.itemKind,
      quantityReceived: batch.quantityReceived,
      costPerUnit: batch.costPerUnit,
      costMissing: batch.costMissing,
    }),
  };
}

export async function usagePosting(db: Db, companyId: string, usageId: string) {
  const usage = await db.inventoryUsage.findFirst({ where: { id: usageId, companyId } });
  if (!usage) return null;
  let buildingId: string | null = null;
  if (usage.unitId) {
    buildingId = (await db.unit.findFirst({ where: { id: usage.unitId }, select: { buildingId: true } }))?.buildingId ?? null;
  } else if (usage.maintenanceRequestId) {
    buildingId =
      (await db.maintenanceRequest.findFirst({ where: { id: usage.maintenanceRequestId }, select: { buildingId: true } }))
        ?.buildingId ?? null;
  }
  return {
    date: usage.usedAt,
    source: { type: JOURNAL_SOURCE.SUPPLY_USAGE, id: usage.id } as JournalSource,
    memo: usage.chargedToOwner ? "Supply usage (charged to Owner)" : "Supply usage",
    createdById: usage.recordedById ?? null,
    lines: planSupplyUsageJournal({
      totalCost: usage.totalCost,
      maintenanceRequestId: usage.maintenanceRequestId,
      chargedToOwner: usage.chargedToOwner,
      ownerId: usage.ownerId,
      unitId: usage.unitId,
      buildingId,
    }),
  };
}

export async function salePosting(db: Db, companyId: string, saleId: string) {
  const sale = await db.posSale.findFirst({ where: { id: saleId, companyId } });
  if (!sale) return null;
  const lines = await db.posSaleLineItem.findMany({ where: { saleId, companyId }, select: { totalCost: true } });
  const voided = sale.status === "VOIDED" || sale.isDeleted;
  return {
    date: sale.soldAt,
    source: { type: JOURNAL_SOURCE.SHOP_SALE, id: sale.id } as JournalSource,
    memo: `Shop sale ${sale.saleNumber}`,
    createdById: sale.cashierId ?? null,
    lines: voided
      ? null
      : planShopSaleJournal({
          grandTotal: sale.grandTotal,
          amountPaid: sale.amountPaid,
          amountOwed: sale.amountOwed,
          paidIntoAccountId: sale.paidIntoAccountId,
          costOfSales: lines.reduce((s, l) => s + (l.totalCost ?? 0), 0),
          unitId: sale.unitId,
        }),
  };
}

export async function adjustmentPosting(db: Db, companyId: string, adjustmentId: string) {
  const adjustment = await db.stockAdjustment.findFirst({ where: { id: adjustmentId, companyId } });
  if (!adjustment) return null;
  return {
    date: adjustment.adjustedAt,
    source: { type: JOURNAL_SOURCE.STOCK_ADJUSTMENT, id: adjustment.id } as JournalSource,
    memo: adjustment.kind === "COST_WRITE_DOWN" ? "Stock cost written down" : `Stock lost (${adjustment.reason.toLowerCase()})`,
    createdById: adjustment.recordedById ?? null,
    lines: planStockAdjustmentJournal({ kind: adjustment.itemKind, valueLost: adjustment.valueLost }),
  };
}

type Posting = {
  date: Date;
  source: JournalSource;
  memo: string;
  createdById?: string | null;
  lines: JournalLineInput[] | null;
};

async function post(db: Db, companyId: string, posting: Posting | null) {
  if (!posting?.lines) return null;
  return postJournalEntry(db, {
    companyId,
    date: posting.date,
    source: posting.source,
    memo: posting.memo,
    lines: posting.lines,
    createdById: posting.createdById,
  });
}

// ---------------------------------------------------------------- events

/** A Stock In (paid now) or an Opening Stock batch, right after the batch is created. */
export async function postStockBatchBooks(db: Db, input: { companyId: string; batch: StockBatch; createdById?: string | null }) {
  const p = batchPosting(input.batch);
  return post(db, input.companyId, {
    ...p,
    date: input.batch.receivedAt,
    createdById: input.createdById ?? input.batch.recordedById ?? null,
  });
}

/** A Supply usage, right after the InventoryUsage is created. */
export async function postSupplyUsageBooks(db: Db, input: { companyId: string; usageId: string }) {
  return post(db, input.companyId, await usagePosting(db, input.companyId, input.usageId));
}

/** A Shop sale, right after the sale and its lines are created. */
export async function postShopSaleBooks(db: Db, input: { companyId: string; saleId: string }) {
  return post(db, input.companyId, await salePosting(db, input.companyId, input.saleId));
}

/** A void: the Reversal of the sale's entry (income, cost, stock and cash/receivable), dated the void. */
export async function reverseShopSaleBooks(
  db: Db,
  input: { companyId: string; saleId: string; date: Date; reason: string; createdById?: string | null },
) {
  return reverseJournalEntry(db, {
    companyId: input.companyId,
    source: { type: JOURNAL_SOURCE.SHOP_SALE, id: input.saleId },
    date: input.date,
    reason: input.reason,
    createdById: input.createdById,
  });
}

/** A Shop Account payment, right after it is created. */
export async function postShopAccountPaymentBooks(
  db: Db,
  input: {
    companyId: string;
    payment: { id: string; amount: number; paidAt: Date; paidIntoAccountId: string | null; unitId?: string | null; recordedById?: string | null };
  },
) {
  const { payment } = input;
  return post(db, input.companyId, {
    date: payment.paidAt,
    source: { type: JOURNAL_SOURCE.SHOP_ACCOUNT_PAYMENT, id: payment.id },
    memo: "Shop Account payment",
    createdById: payment.recordedById ?? null,
    lines: planShopAccountPaymentJournal(payment),
  });
}

/** A Stock Adjustment (loss or write-down), right after it is created. */
export async function postStockAdjustmentBooks(db: Db, input: { companyId: string; adjustmentId: string }) {
  return post(db, input.companyId, await adjustmentPosting(db, input.companyId, input.adjustmentId));
}

// ------------------------------------------------- cost set on a batch later

/**
 * Re-post one event at its own date: reverse its active entry (the Reversal
 * dated the same day as the original, so balances on every past date are
 * exact) and post it again from the record as it is now.
 */
async function repostAtEventDate(db: Db, companyId: string, posting: Posting | null, reason: string) {
  if (!posting) return;
  const active = await findActiveJournalEntry(db, companyId, posting.source);
  if (active) {
    await reverseJournalEntry(db, { companyId, source: posting.source, date: active.date, reason });
  }
  await post(db, companyId, posting);
}

/**
 * A cost-missing batch got its cost (`setMissingBatchCost`). Until then every
 * draw from it counted 0, in the books as in the Stock valuation. Now each
 * event touched is re-posted at its own date with its real cost:
 * - the batch's Opening Stock entry (Dr Stock / Cr Opening Balances, its full
 *   received value; nothing when it is dated before the Books Start Date);
 * - each Supply usage, Shop sale (not voided ones: their Reversal and the
 *   stock put back cancel out) and stock loss that drew from it.
 * So the stock accounts again equal the Stock valuation, and a later void's
 * Reversal still restores exactly what the sale posted.
 */
export async function repostAfterBatchCostSet(
  db: Db,
  input: { companyId: string; batch: StockBatch; draws: { sourceType: string; sourceId: string }[] },
): Promise<void> {
  const { companyId, batch } = input;
  if (!(batch.costPerUnit > 0)) return; // a $0 cost changes no amount
  if (!(await getBooksStartDate(db, companyId))) return; // nothing has posted yet
  const reason = "Stock Batch cost set";
  await repostAtEventDate(db, companyId, { ...batchPosting(batch), date: batch.receivedAt }, reason);
  // A batch from before the Books Start Date: its value at the start joins the
  // confirmed Opening Balances (no-op before they are confirmed).
  await catchUpBatchCostAfterOpening(db, companyId, batch);

  const idsOf = (type: string) => [...new Set(input.draws.filter((d) => d.sourceType === type).map((d) => d.sourceId))];
  for (const usageId of idsOf(STOCK_DRAW_SOURCE_FOR_BOOKS.SUPPLY_USAGE)) {
    await repostAtEventDate(db, companyId, await usagePosting(db, companyId, usageId), reason);
  }
  const lineIds = idsOf(STOCK_DRAW_SOURCE_FOR_BOOKS.SHOP_SALE_LINE);
  if (lineIds.length) {
    const lines = await db.posSaleLineItem.findMany({
      where: { id: { in: lineIds }, companyId },
      select: { saleId: true },
    });
    for (const saleId of [...new Set(lines.map((l) => l.saleId))]) {
      const posting = await salePosting(db, companyId, saleId);
      if (!posting?.lines) continue; // voided: nothing active to correct
      await repostAtEventDate(db, companyId, posting, reason);
    }
  }
  for (const adjustmentId of idsOf(STOCK_DRAW_SOURCE_FOR_BOOKS.STOCK_ADJUSTMENT)) {
    await repostAtEventDate(db, companyId, await adjustmentPosting(db, companyId, adjustmentId), reason);
  }
}
