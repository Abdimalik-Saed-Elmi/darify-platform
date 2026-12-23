/**
 * THE INVITATION BY WHICH A NEW LOGIN SETS ITS OWN PASSWORD (phase 6, the owner, 15 November 2026).
 *
 * R10-F16, decided on its default: *"an invitation by which the admin sets their own password"*
 * instead of what happens today — platform staff type the password and it is **e-mailed in plain
 * text** (`CompanyController.ts`). Two people and an e-mail provider's log knew an administrator's
 * password before the administrator did.
 *
 * WHY THIS IS A COLLECTION AND NOT THE OTP THE SYSTEM ALREADY HAS. `src/services/otpService.ts`
 * keeps its codes in a module-level array, so every code is lost when the process restarts and is
 * invisible to a second process. That is fine for "change my password while I am sitting here"; an
 * invitation has to survive until somebody opens their e-mail, which may be tomorrow. So the
 * invitation is a row.
 *
 * WHAT IS STORED, AND WHAT IS NOT. The row holds a **SHA-256 hash** of the token. The token itself
 * exists in the e-mail and in the link the person clicks, and nowhere else: a reader of the database
 * cannot accept an invitation. A token is 32 random bytes from `crypto.randomBytes`.
 *
 * THE FOUR RULES
 *  1. One open invitation per login: issuing a new one closes every earlier open one, so a
 *     forwarded old e-mail cannot be used after a re-invitation.
 *  2. It expires. `INVITATION_TTL_HOURS` hours, from issue.
 *  3. It is used once. Accepting stamps `acceptedAt`; a second accept is refused, by the row.
 *  4. The reason a token is refused is never told apart: NOT_FOUND, EXPIRED and ALREADY_ACCEPTED are
 *     three different outcomes here, and the route answers all three with the same sentence. This
 *     file reports the truth; the route is what decides what a stranger is told.
 */
import crypto from "crypto";
import bcrypt from "bcryptjs";
import type { Prisma } from "@prisma/client";
import { nullOrUnset } from "@/utils/mongo-filters";
import { nextSession } from "@/lib/token-blacklist";

type Db = Prisma.TransactionClient;

/** Three days: long enough for a weekend, short enough that a forwarded e-mail goes stale. */
export const INVITATION_TTL_HOURS = 72;

/** bcrypt rounds, the same as every other password write in this codebase. */
const BCRYPT_ROUNDS = 10;

export const hashInvitationToken = (token: string): string =>
  crypto.createHash("sha256").update(token, "utf8").digest("hex");

export type InvitationRefusal = "NOT_FOUND" | "EXPIRED" | "ALREADY_ACCEPTED";

export class InvitationRuleError extends Error {
  constructor(
    readonly code: InvitationRefusal | "USER_NOT_FOUND",
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = "InvitationRuleError";
  }
}

export interface IssuedInvitation {
  /** The secret. It is returned once, to be put in the e-mail, and is never readable again. */
  token: string;
  invitationId: string;
  expiresAt: Date;
}

/**
 * "Not accepted yet", on either database.
 *
 * `acceptedAt` is optional and is not written when the row is created, so on MongoDB the document
 * has it **missing, not null** - and `{ acceptedAt: null }` does not match a missing field there. On
 * PostgreSQL the column is NULL and `isSet` does not exist. `nullOrUnset` gives each its arm.
 * A function, so the arm is chosen for the client the process was built with.
 */
const stillOpen = () => nullOrUnset("acceptedAt", "UserInvitation");

/**
 * Issue one. Closes every earlier open invitation for the same login (rule 1) by expiring it, so
 * the history stays — a closed invitation is still a record that somebody was invited.
 */
export async function issueInvitation(
  db: Db,
  input: { userId: string; companyId?: string | null; email: string; createdById?: string | null; now?: Date },
): Promise<IssuedInvitation> {
  const now = input.now ?? new Date();
  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(now.getTime() + INVITATION_TTL_HOURS * 60 * 60 * 1000);

  await db.userInvitation.updateMany({
    where: { userId: input.userId, ...stillOpen(), expiresAt: { gt: now } },
    data: { expiresAt: now },
  });

  const row = await db.userInvitation.create({
    data: {
      userId: input.userId,
      companyId: input.companyId ?? null,
      email: input.email.trim().toLowerCase(),
      tokenHash: hashInvitationToken(token),
      expiresAt,
      createdById: input.createdById ?? null,
    },
    select: { id: true },
  });

  return { token, invitationId: row.id, expiresAt };
}

export interface InvitationFacts {
  id: string;
  userId: string;
  companyId: string | null;
  email: string;
  expiresAt: Date;
}

/**
 * Read one by its token. Throws `InvitationRuleError` with the true reason; the route decides what
 * the stranger holding the token is told.
 */
export async function readInvitation(db: Db, token: string, now: Date = new Date()): Promise<InvitationFacts> {
  const row = await db.userInvitation.findFirst({
    where: { tokenHash: hashInvitationToken(String(token ?? "")) },
    select: { id: true, userId: true, companyId: true, email: true, expiresAt: true, acceptedAt: true },
  });
  if (!row) throw new InvitationRuleError("NOT_FOUND", "This invitation does not exist.", 404);
  if (row.acceptedAt) throw new InvitationRuleError("ALREADY_ACCEPTED", "This invitation has already been used.", 410);
  if (row.expiresAt.getTime() <= now.getTime()) throw new InvitationRuleError("EXPIRED", "This invitation has expired.", 410);
  return { id: row.id, userId: row.userId, companyId: row.companyId, email: row.email, expiresAt: row.expiresAt };
}

/**
 * Accept it: the password is written and the invitation is stamped **in one transaction**, so there
 * is no state in which the password changed and the invitation is still open. The caller has already
 * checked the password against the rules (`src/lib/password-rules.ts`).
 */
export async function acceptInvitation(
  db: { $transaction: <T>(fn: (tx: Db) => Promise<T>) => Promise<T> },
  input: { token: string; newPassword: string; now?: Date },
): Promise<{ userId: string; companyId: string | null; email: string }> {
  const now = input.now ?? new Date();
  const passwordHash = await bcrypt.hash(input.newPassword, BCRYPT_ROUNDS);

  return db.$transaction(async (tx) => {
    const invitation = await readInvitation(tx, input.token, now);
    const user = await tx.user.findFirst({ where: { id: invitation.userId }, select: { id: true, companyId: true, email: true } });
    if (!user) throw new InvitationRuleError("USER_NOT_FOUND", "The login this invitation was for no longer exists.", 404);

    // The stamp is a compare-and-set on acceptedAt: two clicks of the same link race here, and the
    // second one changes no row, so it is refused rather than writing the password twice.
    const stamped = await tx.userInvitation.updateMany({
      where: { id: invitation.id, ...stillOpen() },
      data: { acceptedAt: now },
    });
    if (stamped.count !== 1) throw new InvitationRuleError("ALREADY_ACCEPTED", "This invitation has already been used.", 410);

    // The password and the end of every earlier session are one write.
    await tx.user.update({ where: { id: user.id }, data: { password: passwordHash, sessionVersion: await nextSession(tx, user.id), failedSignIns: 0, signInLockedUntil: null } });
    return { userId: user.id, companyId: user.companyId ?? null, email: user.email };
  });
}

/**
 * A password nobody is ever told, for a login created by onboarding. It satisfies every rule in
 * `password-rules.ts` so the row is never a weak password waiting to be guessed, and the only way
 * in is the invitation.
 */
export function unguessablePassword(): string {
  const body = crypto.randomBytes(24).toString("base64url");
  return `Aa1!${body}`;
}
