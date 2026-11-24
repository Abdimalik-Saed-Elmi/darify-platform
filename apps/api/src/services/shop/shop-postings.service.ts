import type { Prisma } from "@prisma/client";
import { reverseJournalEntry, type JournalSource } from "@/services/books/books.service";
import { JOURNAL_SOURCE } from "@/services/books/posting-plans";
import { planShopAccountPaymentJournal, planShopSaleJournal } from "@/services/books/stock-posting-plans";
import { post, repostAtEventDate, type Posting } from "@/services/stock/stock-postings.service";

/**
 * Shop sales and Shop Account payments into the books (ticket 14; moved from
 * the books' `stock-postings.service` by P2-1 slice 1, so the books read no
 * Shop record). Each function runs inside the caller's transaction, right
 * after the event is written, so the event and its Journal Entry commit
 * together or not at all. A sale posts from its saved record, so the same
 * code re-posts it when a cost-missing batch it drew from gets its cost.
 */

type Db = Prisma.TransactionClient;

/** The Journal Entry a sale posts, planned from the saved record. Null when not found; `lines` null when voided. */
export async function salePosting(db: Db, companyId: string, saleId: string): Promise<Posting | null> {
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

/**
 * Re-post the sales behind these sale lines at cost, each at its own date (a
 * batch they drew from was costed). Voided sales are left alone: their
 * Reversal and the stock put back cancel out.
 */
export async function repostShopSalesAfterBatchCost(db: Db, companyId: string, lineIds: string[], reason: string): Promise<void> {
  if (!lineIds.length) return;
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
