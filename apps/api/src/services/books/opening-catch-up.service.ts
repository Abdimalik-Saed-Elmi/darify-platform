import type { Prisma } from "@prisma/client";
import { findActiveJournalEntry, getBooksStartDate, postJournalEntry } from "./books.service";
import { batchValueAtStart } from "./opening-balances-rules";
import { JOURNAL_SOURCE, type JournalLineInput } from "./posting-plans";

/**
 * The opening entry's source, and catch-ups for things from before the Books
 * Start Date that only get a value after the Opening Balances were confirmed:
 * a cost-missing Stock Batch costed later, or a Cash & Bank Account's Opening
 * Balance set later with an earlier opening date. Each posts once, dated the
 * Books Start Date, against Opening Balances — so the opening entry never has
 * to be re-done for them. Before confirmation nothing posts: the pre-fill
 * already counts them.
 *
 * WHY THIS FILE DOES NOT CALL `assertBooksOpenFor` (the owner, 16 November 2026, 23:25).
 *
 * Thirteen files post a Journal Entry without that check, and eight of them are holes - a person can
 * post into a period the books have closed, because `writeEntry` itself does not check the lock
 * either. This file is one of the five that are NOT holes, and the exemption is written here because
 * it was nowhere in writing before tonight: anybody closing the other eight would otherwise add a
 * check here that refuses the very entry the lock is measured from.
 *
 * THE REASON HERE: every entry here is **dated the Books Start Date** ("Each posts once, dated the
 * Books Start Date, against Opening Balances"), for things from before it that only get a value after
 * the Opening Balances were confirmed. On the boundary, so exempt for the same reason as the Opening
 * Balances themselves.
 */

type Db = Prisma.TransactionClient;

export const openingBalancesSource = (companyId: string) => ({
  type: JOURNAL_SOURCE.OPENING_BALANCES,
  id: companyId,
});

/** The confirmed (active) opening Journal Entry, if any. */
export function findActiveOpeningEntry(db: Db, companyId: string) {
  return findActiveJournalEntry(db, companyId, openingBalancesSource(companyId));
}

async function postOpeningCatchUp(
  db: Db,
  input: { companyId: string; id: string; memo: string; lines: JournalLineInput[]; createdById?: string | null },
): Promise<boolean> {
  const start = await getBooksStartDate(db, input.companyId);
  if (!start) return false;
  if (!(await findActiveOpeningEntry(db, input.companyId))) return false;
  const result = await postJournalEntry(db, {
    companyId: input.companyId,
    date: start,
    source: { type: JOURNAL_SOURCE.OPENING_CATCH_UP, id: input.id },
    memo: input.memo,
    lines: input.lines,
    createdById: input.createdById,
  });
  return result.status === "POSTED";
}

/** A costed Stock Batch as the stock area describes it to the books, with a way to count what was drawn from it before the start. */
export type CostedBatchForBooks = {
  id: string;
  itemKind: "SUPPLY" | "SHOP_PRODUCT";
  receivedAt: Date;
  quantityReceived: number;
  costPerUnit: number;
  /** Σ quantity drawn before the Books Start Date (the stock area reads its own draws). */
  drawnBeforeStart: (start: Date) => Promise<number>;
};

/**
 * A Stock Batch from before the Books Start Date just got its cost: add what
 * was left of it at the start × the cost to Stock, against Opening Balances.
 * (Its later draws are re-posted at cost by the stock area's
 * `repostAfterBatchCostSet`.)
 */
export async function catchUpBatchCostAfterOpening(db: Db, companyId: string, batch: CostedBatchForBooks): Promise<boolean> {
  const start = await getBooksStartDate(db, companyId);
  if (!start || batch.receivedAt.getTime() >= start.getTime()) return false;
  if (!(batch.costPerUnit > 0)) return false;
  const value = batchValueAtStart({
    quantityReceived: batch.quantityReceived,
    drawnBeforeStart: await batch.drawnBeforeStart(start),
    costPerUnit: batch.costPerUnit,
  });
  if (value <= 0) return false;
  return postOpeningCatchUp(db, {
    companyId,
    id: `batch:${batch.id}`,
    memo: `Opening Stock costed after the Opening Balances (${batch.itemKind === "SUPPLY" ? "Supply" : "Shop Product"})`,
    lines: [
      { accountKey: batch.itemKind === "SUPPLY" ? "STOCK_SUPPLIES" : "STOCK_SHOP", debit: value },
      { accountKey: "OPENING_BALANCES", credit: value },
    ],
  });
}

/** A Cash & Bank Account's Opening Balance dated before the start, set after the Opening Balances were confirmed. */
export async function catchUpCashOpeningAfterOpening(
  db: Db,
  input: { companyId: string; accountId: string; accountName: string; lines: JournalLineInput[]; createdById?: string | null },
): Promise<boolean> {
  return postOpeningCatchUp(db, {
    companyId: input.companyId,
    id: `cash:${input.accountId}`,
    memo: `Opening Balance set after the Opening Balances: ${input.accountName}`,
    lines: input.lines,
    createdById: input.createdById,
  });
}
