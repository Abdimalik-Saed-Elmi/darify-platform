import type { Prisma, StockBatch } from "@prisma/client";
import {
  findActiveJournalEntry,
  getBooksStartDate,
  postJournalEntry,
  reverseJournalEntry,
  type JournalSource,
} from "@/services/books/books.service";
import { catchUpBatchCostAfterOpening } from "@/services/books/opening-catch-up.service";
import { JOURNAL_SOURCE, type JournalLineInput } from "@/services/books/posting-plans";
import {
  planOpeningStockJournal,
  planStockAdjustmentJournal,
  planStockInJournal,
} from "@/services/books/stock-posting-plans";

/**
 * Stock into the books (ticket 14; moved from the books into the stock area
 * by P2-1 slice 1, so the books read no stock record). Each function runs
 * inside the caller's stock / Cash & Bank transaction, right after the event
 * is written, so the event and its Journal Entry commit together or not at
 * all. Each reads the saved record and posts from it, so the same code
 * re-posts an event when a cost-missing batch it drew from gets its cost
 * (`repostAfterBatchCostSet`).
 *
 * Supply usages post from `supply-usage.service.ts` (they read the
 * Maintenance Request) and Shop sales and payments from
 * `shop/shop-postings.service.ts`; both plug their re-post into this file
 * through `registerDrawRepost`, keyed by the draw's source type.
 *
 * Nothing posts before the Books Start Date is set or for an event dated
 * before it (that stock and money belong to the Opening Balances). The stock
 * and Shop services refuse money and stock movements dated before it once
 * it is set, except an item's Opening Stock.
 */

type Db = Prisma.TransactionClient;

const STOCK_DRAW_SOURCE_FOR_BOOKS = {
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

/** A planned Journal Entry for one stock or Shop event. */
export type Posting = {
  date: Date;
  source: JournalSource;
  memo: string;
  createdById?: string | null;
  lines: JournalLineInput[] | null;
};

/** Post a planned event (nothing when it moves no money). */
export async function post(db: Db, companyId: string, posting: Posting | null) {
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
export async function repostAtEventDate(db: Db, companyId: string, posting: Posting | null, reason: string) {
  if (!posting) return;
  const active = await findActiveJournalEntry(db, companyId, posting.source);
  if (active) {
    await reverseJournalEntry(db, { companyId, source: posting.source, date: active.date, reason });
  }
  await post(db, companyId, posting);
}

/** Re-posts, at cost, the events behind draws of one source type (ids = the draws' sourceIds, de-duplicated). */
export type DrawRepost = (db: Db, companyId: string, sourceIds: string[], reason: string) => Promise<void>;

const drawReposts = new Map<string, DrawRepost>();

/**
 * The owner of a draw source type (Supply usages, Shop sale lines) registers
 * how its events are re-posted once a batch they drew from is costed. Stock
 * adjustments are handled here.
 */
export function registerDrawRepost(sourceType: string, repost: DrawRepost): void {
  drawReposts.set(sourceType, repost);
}

/** Tests only: forget every re-poster. */
export function resetDrawRepostsForTests(): void {
  drawReposts.clear();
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
  await catchUpBatchCostAfterOpening(db, companyId, {
    id: batch.id,
    itemKind: batch.itemKind,
    receivedAt: batch.receivedAt,
    quantityReceived: batch.quantityReceived,
    costPerUnit: batch.costPerUnit,
    drawnBeforeStart: async (start) => {
      const draws = await db.stockBatchDraw.findMany({
        where: { companyId, batchId: batch.id, drawnAt: { lt: start } },
        select: { quantity: true },
      });
      return draws.reduce((s, d) => s + d.quantity, 0);
    },
  });

  // The events that drew from it, by source type and in this order: Supply usages, Shop sale lines, stock
  // losses. Any other draw type (stock put back by a void) posts nothing of its own, as before.
  const idsOf = (type: string) => [...new Set(input.draws.filter((d) => d.sourceType === type).map((d) => d.sourceId))];
  for (const sourceType of REPOSTED_DRAW_SOURCES) {
    const ids = idsOf(sourceType);
    if (!ids.length) continue;
    const repost = drawReposts.get(sourceType);
    if (!repost) {
      throw new Error(`Stock: no re-post registered for ${sourceType} draws. Register the module ports (src/routes/books-module-ports.ts).`);
    }
    await repost(db, companyId, ids, reason);
  }
  for (const adjustmentId of idsOf(STOCK_DRAW_SOURCE_FOR_BOOKS.STOCK_ADJUSTMENT)) {
    await repostAtEventDate(db, companyId, await adjustmentPosting(db, companyId, adjustmentId), reason);
  }
}

/** Draw source types whose owner re-posts them (registered), in re-post order. */
const REPOSTED_DRAW_SOURCES = ["SUPPLY_USAGE", "SHOP_SALE_LINE"] as const;
