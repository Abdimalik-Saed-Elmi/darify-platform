import type { Prisma } from "@prisma/client";
import { withAddedCompanyId } from "@/lib/added-company-id";

/**
 * The per-Company books re-post guard (the owner's ruling D, 14 November 2026):
 *
 *   "Two processes re-posting one company's supplier bills — build it. Correctness must not
 *    depend on the deployment running one process. 'Today we run one' is true until the day
 *    someone scales it, and on that day nobody re-reads this decision. A supplier balance that
 *    can be left wrong with no alarm is worth four hours whatever the topology is today."
 *
 * WHAT THIS ADDS, STATED HONESTLY (ledger review F2). It is NOT the only thing standing between
 * two processes and a wrong supplier balance, and this file said so wrongly in its first version.
 * Two mechanisms already made a double post impossible:
 *
 *   - `JournalEntry.postingKey` is `@unique` (schema.prisma). Two transactions first-posting the
 *     same source compute the same key, so one insert fails — and a duplicate key is NOT matched by
 *     `isRetryableWriteConflict`, so it is not retried: it is counted failed and alarmed.
 *   - `reverseEntry` ends by updating the original entry's own document, so two transactions
 *     reversing the same active entry conflict in MongoDB. A double reversal was already impossible.
 *
 * What was really exposed was not silence but NOISE AND WASTE: two runs walking the same Invoices
 * turned a benign race into hard duplicate-key failures, each of which raised the books' M4 alarm
 * and left the re-post due. This guard turns that into a clean conflict the runner retries, where
 * the retry sees the winner's entry and posts nothing. That is defence in depth (ADR-045's four
 * controls), and it is what the owner's ruling D asks for — correctness that does not rest on the
 * deployment running one process — but the claim to make for it is this one, not a silent hole.
 *
 * WHAT IT STILL DOES NOT DO (F3). It is not mutual exclusion over an Invoice's books. The same
 * reverse-and-re-post of the same entries also runs from `correctPaymentSplit` (payment-split) and
 * from `syncInvoiceBooksNow`, neither of which claims anything. Those are safe by the two
 * mechanisms above; if that is enough for them it was enough here too, and this guard is the
 * belt to their braces, not the only thing holding the trousers up.
 *
 * THE FIX IS THE DATABASE'S OWN GUARANTEE, not a lock. Every transaction of the re-post writes
 * this one document first. Two transactions that write the same document cannot both commit: the
 * loser gets a write conflict (P2034 / TransientTransactionError), its runner
 * (`withCashAndBankTransaction`) runs it again on a fresh snapshot, and there `syncJournalEntry`
 * sees the entry the winner committed, finds nothing differs, and posts nothing.
 *
 * Why not a lease with a timeout: a lease has to be released, and a process that dies holding one
 * leaves a Company unable to re-post until a human or an expiry clears it. A write conflict has no
 * holder and nothing to expire. That is the same reasoning as pm's `UnitLettingGuard` (brief 15 C),
 * though not quite the same shape (F10): that one carries a `companyId` beside its `_id` because it
 * is per Unit, and this one is per Company, so its `_id` IS the tenancy key.
 *
 * The document is created OUTSIDE the transaction on first use, so the write inside the
 * transaction is always an update of an existing document, which is what reliably conflicts.
 */

type Db = Prisma.TransactionClient;
/**
 * The plain client, never a transaction (ledger review F8). If the guard were created inside some
 * outer transaction, every `claimBooksRepost` would run in a different transaction that cannot see
 * it, and each would find no document — F7's error, on every Invoice, for ever. The type says so.
 */
type PlainClient = { booksRepostGuard: Db["booksRepostGuard"] };

/** A Prisma duplicate key (P2002), or the raw E11000 a driver error carries. */
const isDuplicateKey = (err: unknown): boolean => {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: unknown; message?: unknown };
  return e.code === "P2002" || (typeof e.message === "string" && /E11000|Unique constraint/i.test(e.message));
};

/**
 * Carries P2034 so `isRetryableWriteConflict` recognises it and the transaction runner retries.
 * Raised when more than one guard document answered to the Company's id, which a primary key makes
 * impossible in MongoDB and only the in-memory test client can produce.
 */
export class BooksRepostConflict extends Error {
  readonly code = "P2034";
  readonly statusCode = 409;
  constructor() {
    super("Another re-post of this company's books was running at the same moment (write conflict); it will run again");
    this.name = "BooksRepostConflict";
  }
}

/**
 * The guard document is not there at all (ledger review F7). That is a PERMANENT condition, not a
 * moment of contention: nothing inside the retry loop re-creates it, so dressing it as a write
 * conflict would burn five retries per Invoice and leave an operator reading "it will run again"
 * about something that never will. It carries no P2034, so the runner does not retry it and the
 * caller treats it as the failure it is.
 */
export class BooksRepostGuardMissing extends Error {
  readonly statusCode = 500;
  constructor(companyId: string) {
    super(`The re-post guard document for company ${companyId} is missing, so the supplier re-post cannot claim it. It is created on the next run; if it keeps happening, the books_repost_guards document was removed.`);
    this.name = "BooksRepostGuardMissing";
  }
}

/** Outside any transaction: make sure the Company's guard document exists. Idempotent. */
export async function ensureBooksRepostGuard(db: PlainClient, companyId: string): Promise<void> {
  const found = await db.booksRepostGuard.findFirst({ where: { id: companyId }, select: { id: true } });
  if (found) return;
  try {
    // ADR-054: on PostgreSQL the guard row restates its Company (its id IS the Company's id).
    await db.booksRepostGuard.create({ data: withAddedCompanyId({ id: companyId, version: 0 }, companyId) });
  } catch (err) {
    if (!isDuplicateKey(err)) throw err;
  }
}

/**
 * Inside the transaction, before anything else it writes: claim the Company's re-post guard, so a
 * second process re-posting the same Company conflicts with this transaction instead of
 * interleaving with it.
 */
export async function claimBooksRepost(tx: Db, companyId: string): Promise<void> {
  const bumped = await tx.booksRepostGuard.updateMany({ where: { id: companyId }, data: { version: { increment: 1 } } });
  if (bumped.count === 1) return;
  // F7: the two are different conditions and must not wear the same error.
  if (bumped.count === 0) throw new BooksRepostGuardMissing(companyId);
  throw new BooksRepostConflict();
}
