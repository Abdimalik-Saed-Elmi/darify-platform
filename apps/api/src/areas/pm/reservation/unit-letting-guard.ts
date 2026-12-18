/**
 * The per-Unit letting guard (brief 15 C; round 10 R10-R3 (a)). The owner's reason for the one-hold
 * index ("a rule enforced only in code loses to a race") also covers a reservation racing a lease.
 *
 * Why not an index, as R10-R2 is: a unique index is per collection and tests equal keys. "This
 * Reservation's held days do not overlap that Lease's days" spans two collections (pm_reservations
 * and Lease) and is a range comparison, so no unique or partial index can express it. MongoDB's other
 * native guarantee can: two transactions that write the same document cannot both commit (the loser
 * gets a WriteConflict, a TransientTransactionError). So every transaction that lets or holds a Unit
 * writes this one document, and each re-checks its rule inside the transaction after the write:
 *
 *   - reservation create          (re-checks: ACTIVE Leases overlapping the held days, HELD reservations)
 *   - Lease create                (re-checks: the active-Lease count, the hold)
 *   - Lease update that activates it or moves its start, end or move-out date (re-checks: the hold)
 *   - a Lease moved onto the Unit (change-unit, swap) (re-checks: the active count, the hold)
 *
 * Whichever commits second retries (withCashAndBankTransaction, or the Lease writers' own retry) on a
 * fresh snapshot, sees what the first committed, and is refused by the rule, not by the database.
 * It also closes the Lease's own active-count race on the same Unit (two Leases at once), which the
 * Lease writers had before; that is a fix, and it changes nothing a single writer sees.
 *
 * The document is `pm_unit_letting_guards` with `_id` equal to the Unit's id, so it needs no index
 * of its own and cannot be duplicated. It is created outside the transaction on first use (an
 * idempotent insert), so inside the transaction the write is always an update of an existing
 * document, which is what reliably conflicts. It carries no dates and no business data.
 */
import type { Prisma } from "@prisma/client";
import { throwIfTransactionIsLost } from "@/lib/lost-insert";

type Db = Prisma.TransactionClient;

/** A Prisma duplicate key (P2002), or the raw E11000 a driver error carries. */
const isDuplicateKey = (err: unknown): boolean => {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: unknown; message?: unknown };
  return e.code === "P2002" || (typeof e.message === "string" && /E11000|Unique constraint/i.test(e.message));
};

/**
 * The guard's write conflict, as the retry helpers recognise one (isRetryableWriteConflict reads
 * code P2034). Thrown only if the guard document vanished between its creation and the update.
 */
export class UnitLettingConflict extends Error {
  readonly code = "P2034";
  readonly statusCode = 409;
  constructor() {
    super("The unit was changed by someone else at the same moment (write conflict); reload it and try again");
    this.name = "UnitLettingConflict";
  }
}

/** Outside any transaction: make sure the Unit's guard document exists. Idempotent; a concurrent insert is fine. */
export async function ensureUnitLettingGuard(db: Db, companyId: string, unitId: string): Promise<void> {
  const found = await db.unitLettingGuard.findFirst({ where: { id: unitId, companyId }, select: { id: true } });
  if (found) return;
  try {
    await db.unitLettingGuard.create({ data: { id: unitId, companyId, version: 0 } });
  } catch (err) {
    if (!isDuplicateKey(err)) throw err;
    throwIfTransactionIsLost(db, err, "id");
  }
}

/**
 * Inside the transaction: write the Unit's guard document (version + 1), so a second transaction on
 * the same Unit conflicts with this one. Call it before the rule's in-transaction re-check.
 */
export async function claimUnitLetting(tx: Db, companyId: string, unitId: string): Promise<void> {
  const bumped = await tx.unitLettingGuard.updateMany({ where: { id: unitId, companyId }, data: { version: { increment: 1 } } });
  if (bumped.count !== 1) throw new UnitLettingConflict();
}
