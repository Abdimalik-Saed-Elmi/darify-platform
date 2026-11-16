import { companyTimeZone } from "@/areas/platform/company-time-zone";
import type { JournalEntry, Prisma } from "@prisma/client";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { businessDay, COMPANY_BOOK, getBooksStartDate, reverseJournalEntryById } from "./books.service";
import { runBooksCatchUp, START_DATE_CHANGE_REASON, type CatchUpResult } from "./books-catch-up.service";
import { booksStartInstant, JournalRuleError, planBooksStartDate } from "./journal-rules";
import { reopenOpeningBalances } from "./opening-balances.service";
import { findActiveOpeningEntry } from "./opening-catch-up.service";
import { moveAccountOpenings } from "./account-opening.service";
import { JOURNAL_SOURCE } from "./posting-plans";

/**
 * Changing the System Start Date after the books have started (admin, with a
 * reason). Nothing is deleted:
 * - confirmed Opening Balances are re-opened (their entry reversed), so they
 *   are worked out again for the new date;
 * - moved later: every automatic entry dated before the new date is reversed
 *   on its own date (those records become balances brought forward);
 * - moved earlier: the records between the two dates are posted (catch-up).
 * Manual Journals before a later date block the change: an admin reverses
 * them first, so nothing is counted twice.
 *
 * WHY THIS FILE DOES NOT CALL `assertBooksOpenFor` (the owner, 16 November 2026, 23:25).
 *
 * Thirteen files post a Journal Entry without that check, and eight of them are holes - a person can
 * post into a period the books have closed, because `writeEntry` itself does not check the lock
 * either. This file is one of the five that are NOT holes, and the exemption is written here because
 * it was nowhere in writing before tonight: anybody closing the other eight would otherwise add a
 * check here that refuses the very entry the lock is measured from.
 *
 * THE REASON HERE, and it is the strongest of the five: this file **is** the start-date change. It
 * reverses automatic entries dated before the new date, on their own dates, across the old boundary.
 * A lock check would refuse every one of those reversals by definition - it would make the start date
 * unchangeable, which is the opposite of what this file exists to do. Its own safeguards are elsewhere
 * and deliberate: an admin reason is required, and a Manual Journal before a later date blocks the
 * change rather than being silently reversed.
 */

type Db = Prisma.TransactionClient;
type Run = <T>(work: (tx: Db) => Promise<T>) => Promise<T>;

const isActive = (e: { reversedAt?: Date | null; reversalOfId?: string | null }) => !e.reversedAt && !e.reversalOfId;
// Opening entries are not "records before the start": the opening entry is re-opened, account openings move to the new date.
const OPENING_SOURCES: string[] = [JOURNAL_SOURCE.OPENING_BALANCES, JOURNAL_SOURCE.OPENING_CATCH_UP, JOURNAL_SOURCE.ACCOUNT_OPENING];

/** Automatic entries a new, later start date would reverse, and Manual Journals in the way. */
async function entriesBefore(db: Db, companyId: string, start: Date) {
  // ----- brief 9 AS (A1 C-1, A2 E-4) -----
  // The Company's own Book only (ADR-009): a Company setting never reverses an association's entries.
  const rows = (await db.journalEntry.findMany({ where: { companyId, date: { lt: start }, ...COMPANY_BOOK } })).filter(
    (e) => isActive(e) && !OPENING_SOURCES.includes(e.sourceType),
  );
  // ----- end brief 9 AS -----
  return {
    automatic: rows.filter((e) => !e.isManual),
    manual: rows.filter((e) => e.isManual),
  };
}

// ----- brief 9 AS (A1 C-1, A2 E-4) -----
/**
 * Active entries of any association's Book dated before `start`. A later Company date would put
 * them before the Books Start Date that gates every posting (levies are posted `strict`), and books
 * has no per-association start date yet (R6-C-3), so such a move is refused by name. They are never
 * reversed: an association's history is its own Book's (ADR-009), and a reversal here was permanent
 * (books catch-up has no levy path).
 */
async function associationEntriesBefore(db: Db, companyId: string, start: Date): Promise<number> {
  const rows = await db.journalEntry.findMany({
    where: { companyId, date: { lt: start }, bookRef: { startsWith: "assoc:" } },
    select: { id: true, reversedAt: true, reversalOfId: true },
  });
  return rows.filter(isActive).length;
}
// ----- end brief 9 AS -----

export type StartChangePreview = {
  from: Date | null;
  to: Date;
  direction: "LATER" | "EARLIER" | "SAME";
  /** Entries reversed (their records become balances brought forward). */
  toReverse: number;
  /** Manual Journals dated before the new date: reverse them first. */
  blockingManualJournals: { id: string; number: number | null; memo: string; date: Date }[];
  openingBalancesConfirmed: boolean;
};

export async function previewStartDateChange(db: Db, companyId: string, date: unknown, now = new Date()): Promise<StartChangePreview> {
  // Brief 15 A: the stored date is a label; the moment the books open is the Company's midnight on it.
  const timeZone = await companyTimeZone(db, companyId);
  const to = booksStartInstant(planBooksStartDate({ date: typeof date === "string" ? date : "", now, hasEntries: false, timeZone }), timeZone);
  const from = await getBooksStartDate(db, companyId);
  const direction = !from || to.getTime() === from.getTime() ? (from ? "SAME" : "EARLIER") : to > from ? "LATER" : "EARLIER";
  const { automatic, manual } = direction === "LATER" ? await entriesBefore(db, companyId, to) : { automatic: [], manual: [] };
  return {
    from,
    to,
    direction,
    toReverse: automatic.length,
    blockingManualJournals: manual.map((m) => ({ id: m.id, number: m.number ?? null, memo: m.memo, date: m.date })),
    openingBalancesConfirmed: !!(await findActiveOpeningEntry(db, companyId)),
  };
}

export async function changeBooksStartDate(
  companyId: string,
  input: { date?: unknown; reason?: unknown },
  options: { db: Db; run?: Run; createdById?: string | null; now?: Date; maxMs?: number },
): Promise<{ from: Date | null; to: Date; reversed: number; posted: CatchUpResult }> {
  const { db } = options;
  const run: Run = options.run ?? ((work) => withCashAndBankTransaction(work));
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (!reason) throw new JournalRuleError("Give a reason for changing the System Start Date");
  const preview = await previewStartDateChange(db, companyId, input.date, options.now);
  const tz = await companyTimeZone(db, companyId);
  if (!preview.from) throw new JournalRuleError("The System Start Date is not set yet");
  if (preview.direction === "SAME") throw new JournalRuleError("That is already the System Start Date");
  if (preview.blockingManualJournals.length) {
    const list = preview.blockingManualJournals
      .slice(0, 3)
      .map((m) => (m.number ? `MJ-${String(m.number).padStart(4, "0")}` : m.memo))
      .join(", ");
    throw new JournalRuleError(
      `${preview.blockingManualJournals.length} Manual Journal(s) are dated before ${businessDay(preview.to, tz)} (${list}). Reverse them first, then change the date.`,
    );
  }
  // ----- brief 9 AS (A1 C-1, A2 E-4) -----
  // Not on the preview: its response is a frozen PM response (ADR-018); the refusal names the count.
  const blockingAssociationEntries = preview.direction === "LATER" ? await associationEntriesBefore(db, companyId, preview.to) : 0;
  if (blockingAssociationEntries) {
    throw new JournalRuleError(
      `${blockingAssociationEntries} association Journal Entr${blockingAssociationEntries === 1 ? "y is" : "ies are"} dated before ${businessDay(preview.to, tz)}. ` +
        "An association's Book has no start date of its own yet, so the Company's Books Start Date cannot move past its entries.",
    );
  }
  // ----- end brief 9 AS -----
  const why = `${START_DATE_CHANGE_REASON}: ${reason}`;

  // 1. The balances brought forward are worked out again for the new date.
  if (preview.openingBalancesConfirmed) {
    await run((tx) => reopenOpeningBalances(tx, companyId, { reason: why }, { createdById: options.createdById }));
  }

  // 2. Moved later: what is now before the start leaves the books, on its own date.
  let reversed = 0;
  if (preview.direction === "LATER") {
    const { automatic } = await entriesBefore(db, companyId, preview.to);
    for (const entry of automatic as JournalEntry[]) {
      await run((tx) =>
        reverseJournalEntryById(tx, { companyId, entryId: entry.id, date: entry.date, reason: why, createdById: options.createdById }),
      );
      reversed += 1;
    }
  }

  // 3. The new date, then everything from it on that is not in the books yet.
  await run(async (tx) => {
    const settings = await tx.booksSettings.findFirstOrThrow({ where: { companyId } });
    // Stored as the date label (R10-G3(a)); preview.to is the moment that label opens the books.
    const label = planBooksStartDate({ date: typeof input.date === "string" ? input.date : "", now: options.now ?? new Date(), hasEntries: false, timeZone: tz });
    await tx.booksSettings.update({ where: { id: settings.id }, data: { booksStartDate: label } });
    await moveAccountOpenings(tx, companyId, preview.to, options.createdById);
  });
  const posted = await runBooksCatchUp(companyId, { db, run: options.run, createdById: options.createdById, maxMs: options.maxMs });
  return { from: preview.from, to: preview.to, reversed, posted };
}
