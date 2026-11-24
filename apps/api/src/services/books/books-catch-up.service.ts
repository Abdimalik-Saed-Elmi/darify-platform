import type { Prisma } from "@prisma/client";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import logger from "@/utils/logger";
import { POSTING_FAILURE_OPERATION, raisePostingFailure } from "./posting-failure.service";
import { COMPANY_BOOK, ensureChartOfAccounts, getBooksStartDate, postJournalEntry, type JournalSource } from "./books.service";
import { JOURNAL_SOURCE, planCashAndBankOpeningJournal, planTransferJournal, type JournalLineInput } from "./posting-plans";
import {
  assertCatchUpKindsCovered,
  CATCH_UP_SEQUENCE,
  catchUpProviders,
  providerSequences,
  type CatchUpKind,
  type CatchUpRun,
} from "./ports/catch-up-port";

export { CATCH_UP_KINDS, CATCH_UP_LABELS, type CatchUpKind } from "./ports/catch-up-port";

/**
 * Catch-up: records dated on or after the Books Start Date that were saved
 * before the books were switched on (the start date was set later, in the
 * past). They are too new for the Opening Balances and never got their own
 * Journal Entry, so the Chart of Accounts would miss them.
 *
 * Each one is posted from the saved record only — its Journal Entry, dated the
 * event. Nothing else is touched: its cash, Owner Ledger and stock moved when
 * it was recorded. A source that has ever had an entry (even a reversed one)
 * is left alone, so running this again never double-posts. Records that were
 * cancelled, voided or deleted before the books started moved nothing in the
 * end and are skipped.
 *
 * Runs after the Books Start Date is set, and again on demand.
 *
 * Module records reach this scan through the catch-up port (P2-1): each
 * module lists its own waiting records. The books scan only their own records
 * here (Transfers, Cash & Bank Opening Balances).
 *
 * WHY THIS FILE DOES NOT CALL `assertBooksOpenFor` (the owner, 16 November 2026, 23:25).
 *
 * Thirteen files post a Journal Entry without that check, and eight of them are holes - a person can
 * post into a period the books have closed, because `writeEntry` itself does not check the lock
 * either. This file is one of the five that are NOT holes, and the exemption is written here because
 * it was nowhere in writing before tonight: anybody closing the other eight would otherwise add a
 * check here that refuses the very entry the lock is measured from.
 *
 * THE REASON HERE: catch-up posts records dated **on or after** the Books Start Date that were saved
 * before the books were switched on. Every entry it writes is inside the open period by definition,
 * so the check would always pass - and it runs *during* a start-date change, while the boundary is
 * being moved, where a check read against the old date or the new one would be wrong either way.
 */

type Db = Prisma.TransactionClient;

/** One record waiting for its Journal Entry. */
type Pending = {
  kind: CatchUpKind;
  source: JournalSource;
  date: Date;
  memo: string;
  /** Built inside the posting transaction (some read entries posted just before). */
  lines: (tx: Db) => Promise<JournalLineInput[] | null>;
  createdById?: string | null;
  /** Where its block sat in the scan (`CATCH_UP_SEQUENCE`), then its place in that block: the tie-break on equal dates. */
  seq: number;
  idx: number;
};

/** The kinds this file scans itself: the books' own records. The rest come through the port. */
const INLINE_KINDS: readonly CatchUpKind[] = ["TRANSFER", "CASH_AND_BANK_OPENING"];

export type CatchUpResult = {
  booksStartDate: Date | null;
  /** Records found per kind (dry run) or posted per kind. */
  counts: Partial<Record<CatchUpKind, number>>;
  total: number;
  /** Records that could not be posted, with why. */
  failed: { kind: CatchUpKind; id: string; error: string }[];
  /** Things the catch-up does not post that an admin should look at. */
  warnings: string[];
};

const onOrAfter = (date: Date | null | undefined, start: Date) => !!date && date.getTime() >= start.getTime();

/** Reason prefix on entries reversed because the System Start Date moved later. */
export const START_DATE_CHANGE_REASON = "System Start Date changed";

/**
 * Every source that is settled in the books, as "<type>:<id>": its latest entry
 * is active, or was reversed for a business reason (cancelled, edited…). A
 * source whose latest entry was reversed only because the System Start Date
 * moved later is waiting again — it posts if the date moves back.
 */
async function postedSources(db: Db, companyId: string): Promise<Set<string>> {
  const rows = await db.journalEntry.findMany({
    where: { companyId },
    select: { sourceType: true, sourceId: true, reversedAt: true, reversalOfId: true, reason: true, createdAt: true },
  });
  const latest = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    if (!r.sourceId || r.reversalOfId) continue;
    const key = `${r.sourceType}:${r.sourceId}`;
    const seen = latest.get(key);
    if (!seen || seen.createdAt.getTime() <= r.createdAt.getTime()) latest.set(key, r);
  }
  const settled = new Set<string>();
  for (const [key, r] of latest) {
    if (!r.reversedAt || !(r.reason ?? "").startsWith(START_DATE_CHANGE_REASON)) settled.add(key);
  }
  return settled;
}

/** What is waiting, oldest first; Invoices before the Payments on them. */
async function findPending(db: Db, companyId: string, start: Date): Promise<{ pending: Pending[]; warnings: string[] }> {
  assertCatchUpKindsCovered(INLINE_KINDS);
  const posted = await postedSources(db, companyId);
  const waiting = (type: string, id: string) => !posted.has(`${type}:${id}`);
  const pending: Pending[] = [];
  const warnings: string[] = [];
  // Each block keeps the place it had in the scan before the inversion (see CATCH_UP_SEQUENCE).
  let idx = 0;
  const add = (p: Omit<Pending, "idx">) => {
    if (onOrAfter(p.date, start) && p.source.id && waiting(p.source.type, p.source.id)) pending.push({ ...p, idx: idx++ });
  };

  // ------------------------------------------------------- Transfers
  for (const t of await db.bankDeposit.findMany({ where: { companyId, isDeleted: false } })) {
    if (!t.fromAccountId || t.fromAccountId === t.toAccountId) continue;
    add({
      kind: "TRANSFER",
      seq: CATCH_UP_SEQUENCE.TRANSFERS,
      source: { type: JOURNAL_SOURCE.TRANSFER, id: t.id },
      date: t.depositedAt,
      memo: `Transfer${t.referenceNumber ? ` ${t.referenceNumber}` : ""}`,
      lines: async () => planTransferJournal(t),
    });
  }

  // ------------------------------------------- Cash & Bank Opening Balances
  for (const a of await db.account.findMany({ where: { companyId, isDeleted: false, ...COMPANY_BOOK } })) {
    if (a.openingBalance == null || !a.openingDate) continue;
    add({
      kind: "CASH_AND_BANK_OPENING",
      seq: CATCH_UP_SEQUENCE.CASH_AND_BANK_OPENINGS,
      source: { type: JOURNAL_SOURCE.CASH_AND_BANK_OPENING, id: a.id },
      date: a.openingDate,
      memo: `Opening Balance: ${a.name}`,
      lines: async () => planCashAndBankOpeningJournal({ accountId: a.id, amount: a.openingBalance ?? 0 }),
    });
  }

  // ------------------------------------- The modules' own records (catch-up port)
  // Each module lists what it wants posted; lines planned from the record now
  // (so one that moves no money, a $0 cost, is never counted as waiting) or
  // built in the posting transaction. A candidate may name its own block
  // (pm's kinds spanned several); otherwise it sits in the provider's.
  for (const provider of catchUpProviders()) {
    idx = 0;
    for (const c of await provider.listWaiting(db, companyId, start, (message) => warnings.push(message))) {
      if (!provider.kinds.includes(c.kind)) {
        throw new Error(`Books catch-up: the ${provider.area} provider listed a ${c.kind} record, which it did not register for`);
      }
      const { lines, sequence, ...rest } = c;
      const seq = sequence ?? provider.sequence;
      if (!providerSequences(provider).includes(seq)) {
        throw new Error(`Books catch-up: the ${provider.area} provider listed a record in block ${seq}, which it did not declare`);
      }
      if (lines === null) continue;
      add({ ...rest, seq, lines: typeof lines === "function" ? lines : async () => lines });
    }
  }

  // Invoices first (a Payment reads where its Invoice put the rent), then by date;
  // equal dates keep the scan order the books had before the inversion.
  const order = (k: CatchUpKind) => (k === "INVOICE" ? 0 : 1);
  pending.sort((a, b) => order(a.kind) - order(b.kind) || a.date.getTime() - b.date.getTime() || a.seq - b.seq || a.idx - b.idx);
  return { pending, warnings };
}

function countByKind(items: { kind: CatchUpKind }[]) {
  const counts: Partial<Record<CatchUpKind, number>> = {};
  for (const i of items) counts[i.kind] = (counts[i.kind] ?? 0) + 1;
  return counts;
}

/** What the catch-up would post now — or with `startOverride` as the start date (read-only). */
export async function previewBooksCatchUp(db: Db, companyId: string, startOverride?: Date): Promise<CatchUpResult> {
  const start = startOverride ?? (await getBooksStartDate(db, companyId));
  if (!start) return { booksStartDate: null, counts: {}, total: 0, failed: [], warnings: [] };
  const { pending, warnings } = await findPending(db, companyId, start);
  return { booksStartDate: start, counts: countByKind(pending), total: pending.length, failed: [], warnings };
}

/**
 * Post every record waiting since the Books Start Date, each in its own
 * transaction, so one bad record never blocks the rest (it is reported).
 */
export async function runBooksCatchUp(
  companyId: string,
  options: {
    db: Db;
    run?: <T>(work: (tx: Db) => Promise<T>) => Promise<T>;
    createdById?: string | null;
    /** Stop after about this long (the rest stays waiting; call again). */
    maxMs?: number;
  },
): Promise<CatchUpResult & { remaining: number }> {
  // One catch-up per Company at a time (on this server): a second click waits
  // for the first instead of racing it into write conflicts.
  const running = RUNNING.get(companyId);
  if (running) await running.catch(() => undefined);
  const work = runCatchUp(companyId, options);
  RUNNING.set(companyId, work);
  try {
    return await work;
  } finally {
    if (RUNNING.get(companyId) === work) RUNNING.delete(companyId);
  }
}

const RUNNING = new Map<string, Promise<unknown>>();
const LAST_STARTED = new Map<string, number>();
const BACKGROUND = new Set<string>();

/** Is a catch-up posting for this Company right now (on this server)? */
export const isBooksCatchUpRunning = (companyId: string) => RUNNING.has(companyId) || BACKGROUND.has(companyId);

/**
 * Keep the books up to date without anyone pressing a button: when records
 * are waiting, post them in the background (in rounds, until none are left
 * or a round makes no progress). Returns at once; never throws.
 */
export function startBackgroundCatchUp(companyId: string, db: Db, options: { minIntervalMs?: number; run?: CatchUpRun } = {}): boolean {
  // One background job per Company for its whole run (re-post + catch-up rounds):
  // the page asks every few seconds, and must not start another.
  if (BACKGROUND.has(companyId) || RUNNING.has(companyId)) return true;
  const last = LAST_STARTED.get(companyId) ?? 0;
  if (options.minIntervalMs && Date.now() - last < options.minIntervalMs) return false;
  LAST_STARTED.set(companyId, Date.now());
  BACKGROUND.add(companyId);
  void (async () => {
    try {
      // A module's re-posting first (pm: Invoices carrying a Supplier's utility share are re-posted once,
      // and after a Provider's Supplier changes), through the catch-up port.
      for (const provider of catchUpProviders()) {
        const summary = await provider.beforeCatchUp?.(db, companyId, options.run);
        if (summary) logger.info(summary);
      }
      for (let round = 0; round < 50; round++) {
        const out = await runBooksCatchUp(companyId, { db, maxMs: 60_000, run: options.run });
        if (!out.remaining || !(out.total || out.failed.length)) break;
      }
    } catch (err) {
      logger.error(`Books catch-up (background) for ${companyId} stopped:`, err);
      await raisePostingFailure({
        companyId,
        operation: POSTING_FAILURE_OPERATION.CATCH_UP_BACKGROUND,
        sourceType: "BOOKS_CATCH_UP",
        sourceId: null,
        error: err,
        db,
      });
    } finally {
      BACKGROUND.delete(companyId);
    }
  })();
  return true;
}

async function runCatchUp(
  companyId: string,
  options: Parameters<typeof runBooksCatchUp>[1],
): Promise<CatchUpResult & { remaining: number }> {
  const { db } = options;
  const run = options.run ?? (<T>(work: (tx: Db) => Promise<T>) => withCashAndBankTransaction(work));
  const start = await getBooksStartDate(db, companyId);
  if (!start) return { booksStartDate: null, counts: {}, total: 0, failed: [], warnings: [], remaining: 0 };
  await ensureChartOfAccounts(db, companyId);
  const { pending, warnings } = await findPending(db, companyId, start);
  const done: Pending[] = [];
  const failed: CatchUpResult["failed"] = [];
  const startedAt = Date.now();
  let processed = 0;
  for (const item of pending) {
    if (options.maxMs && Date.now() - startedAt > options.maxMs) break;
    processed += 1;
    try {
      const posted = await run(async (tx) => {
        const lines = await item.lines(tx);
        if (!lines) return false; // moves no money
        const result = await postJournalEntry(tx, {
          companyId,
          date: item.date,
          source: item.source,
          memo: item.memo,
          lines,
          createdById: item.createdById ?? options.createdById ?? null,
        });
        return result.status === "POSTED";
      });
      if (posted) done.push(item);
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      logger.error(`Books catch-up: ${item.source.type} ${item.source.id} could not be posted: ${error}`);
      failed.push({ kind: item.kind, id: item.source.id ?? "", error });
      await raisePostingFailure({
        companyId,
        operation: POSTING_FAILURE_OPERATION.CATCH_UP,
        sourceType: item.source.type,
        sourceId: item.source.id ?? null,
        error: err,
        db,
      });
    }
  }
  return {
    booksStartDate: start,
    counts: countByKind(done),
    total: done.length,
    failed,
    warnings,
    remaining: pending.length - processed,
  };
}
