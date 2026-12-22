import { usePostgres } from "./db-provider";

/*
 * THE LOCK AFTER WRONG PASSWORDS (the owner, 21 December 2026): 5 wrong passwords lock a login for 15 minutes; a
 * correct sign-in clears the count. Wrong codes from the authenticator app (a code, a recovery code, the code that
 * confirms an app) count the same way: src/areas/platform/authenticator-app/.
 *
 * The count is in the login's own row (user.failed_sign_ins, user.sign_in_locked_until), so a restart forgets nothing.
 *
 * A TRY IS SPENT BEFORE THE PASSWORD IS COMPARED, in one statement that both checks the lock and adds one. So wrong tries
 * that arrive together cannot compare more passwords than the count allows: of twenty at once, five are compared and the
 * fifth sets the lock; the others are refused unread. A try that turns out right is given back (`giveBack`) when the
 * sign-in does not finish there (a code is still to come, the login is switched off), and cleared when it does
 * (failedSignIns 0 and signInLockedUntil null, written with the sign-in's own lastLogin; every write that sets a
 * password, and an unlock, writes the same two keys). Raw statements on both databases: the count is not a
 * change to the login, so updatedAt stays as it was.
 *
 * A TRY GIVEN BACK LIFTS ONLY THE LOCK IT SET ITSELF. `spendTry` says whether its own statement set the lock; when it
 * did not, a lock set since by another try (a wrong password at the same moment) stays as it is. So a right password
 * cannot clear the lock that wrong tries set while it was being compared.
 *
 * Every sign-in that names no login spends a try on an id no row has: the same statements, the same answer, and about
 * the same time, so the answer does not tell which addresses exist.
 */
export const SIGN_IN_TRIES = 5;
export const SIGN_IN_LOCK_MINUTES = 15;
/** What a refused sign-in says, whatever the reason: the address, the password or the lock. */
export const SIGN_IN_REFUSED = `Invalid email or password. After ${SIGN_IN_TRIES} wrong tries a login is locked for ${SIGN_IN_LOCK_MINUTES} minutes.`;

/** An id no login has: a sign-in that names nobody spends its try on it. */
export const NOBODY = "000000000000000000000000";

type Raw = {
  $queryRawUnsafe?: <T = unknown>(query: string, ...values: unknown[]) => Promise<T>;
  $executeRawUnsafe?: (query: string, ...values: unknown[]) => Promise<number>;
  $runCommandRaw?: (command: Record<string, unknown>) => Promise<unknown>;
};

/** A moment passed as text, as the column holds it: UTC without a zone (Prisma's DateTime on PostgreSQL). */
const UTC = (param: string) => `(${param}::timestamptz AT TIME ZONE 'UTC')`;
const mongoId = (id: string) => ({ $oid: /^[0-9a-f]+$/i.test(id) && id.length === NOBODY.length ? id : NOBODY });

/** A try spent: `lockedUntil` is the lock its own statement set (it was the try that reached SIGN_IN_TRIES), else null. */
export type SpentTry = { lockedUntil: Date | null };

/**
 * Spends one try of the login, unless it is locked. The try spent: the password may be compared. False: it is locked (or
 * there is no such login), and nothing is compared. The try that reaches SIGN_IN_TRIES sets the lock in the same
 * statement, and says so.
 */
export async function spendTry(db: unknown, userId: string): Promise<SpentTry | false> {
  const now = new Date();
  const until = new Date(now.getTime() + SIGN_IN_LOCK_MINUTES * 60_000);
  const raw = db as Raw;
  if (usePostgres) {
    // A lock that has run out starts the count again at this try.
    const next = `CASE WHEN "sign_in_locked_until" IS NOT NULL THEN 1 ELSE "failed_sign_ins" + 1 END`;
    const rows = await raw.$queryRawUnsafe!<Array<{ locked: boolean }>>(
      `UPDATE "user" SET "failed_sign_ins" = ${next},
         "sign_in_locked_until" = CASE WHEN ${next} >= ${SIGN_IN_TRIES} THEN ${UTC("$3")} ELSE NULL END
       WHERE "id" = $1 AND ("sign_in_locked_until" IS NULL OR "sign_in_locked_until" <= ${UTC("$2")})
       RETURNING ("sign_in_locked_until" IS NOT NULL) AS "locked"`,
      userId,
      now.toISOString(),
      until.toISOString(),
    );
    return rows.length === 1 ? { lockedUntil: rows[0].locked ? until : null } : false;
  }
  const lockedBefore = { $ne: [{ $ifNull: ["$signInLockedUntil", null] }, null] };
  const out = (await raw.$runCommandRaw!({
    findAndModify: "User",
    query: { _id: mongoId(userId), $or: [{ signInLockedUntil: null }, { signInLockedUntil: { $lte: { $date: now.toISOString() } } }] },
    update: [
      { $set: { failedSignIns: { $cond: [lockedBefore, 1, { $add: [{ $ifNull: ["$failedSignIns", 0] }, 1] }] } } },
      { $set: { signInLockedUntil: { $cond: [{ $gte: ["$failedSignIns", SIGN_IN_TRIES] }, { $toDate: until.getTime() }, null] } } },
    ],
    new: true,
    fields: { signInLockedUntil: 1 },
  })) as { value?: { signInLockedUntil?: unknown } | null };
  if (!out?.value) return false;
  return { lockedUntil: out.value.signInLockedUntil ? until : null };
}

/**
 * Gives back a try spent on a right password, when that sign-in does not finish there. The lock is lifted only when it is
 * the one this try set; a lock another try set since stays.
 */
export async function giveBack(db: unknown, userId: string, spent: SpentTry): Promise<void> {
  const raw = db as Raw;
  const own = spent.lockedUntil;
  if (usePostgres) {
    const lock = own ? `, "sign_in_locked_until" = CASE WHEN "sign_in_locked_until" = ${UTC("$2")} THEN NULL ELSE "sign_in_locked_until" END` : "";
    await raw.$executeRawUnsafe!(
      `UPDATE "user" SET "failed_sign_ins" = "failed_sign_ins" - 1${lock} WHERE "id" = $1 AND "failed_sign_ins" > 0`,
      ...(own ? [userId, own.toISOString()] : [userId]),
    );
    return;
  }
  await raw.$runCommandRaw!({
    update: "User",
    updates: [
      {
        q: { _id: mongoId(userId), failedSignIns: { $gt: 0 } },
        u: [
          {
            $set: {
              failedSignIns: { $subtract: ["$failedSignIns", 1] },
              signInLockedUntil: own
                ? { $cond: [{ $eq: [{ $ifNull: ["$signInLockedUntil", null] }, { $toDate: own.getTime() }] }, null, { $ifNull: ["$signInLockedUntil", null] }] }
                : { $ifNull: ["$signInLockedUntil", null] },
            },
          },
        ],
      },
    ],
  });
}

/** Whether the login is locked now (read without spending a try). */
export function isLocked(user: { signInLockedUntil?: Date | null }): boolean {
  return !!user.signInLockedUntil && user.signInLockedUntil.getTime() > Date.now();
}
