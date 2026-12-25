import type { Response } from "express";
import type { Prisma } from "@prisma/client";
import { usePostgres } from "@/lib/db-provider";

/*
 * A COMPANY KEEPS ONE ACTIVE ADMINISTRATOR. A login that is its Company's last active
 * administrator is not switched off, deleted or given another role: the request is refused 409 and writes nothing. With
 * none left, nobody in the Company could make another. Switching off or deleting the whole Company is not this rule's:
 * while a Company is switched off, platform staff switch off and delete its last administrator too, because a Company is
 * deleted only when its logins are (deleteCompany in controller/global/company/CompanyController.ts).
 *
 * ACTIVE is what the sign-in check means by it (middlewares/auth.ts): the role ADMIN, `isActive` true, `isDeleted`
 * false. An administrator who was invited and has not signed in yet counts: a login is active from when it is made. A
 * lock after wrong passwords (src/lib/sign-in-lock.ts) runs out by itself and does not change it.
 */
export const LAST_ADMINISTRATOR = {
  code: "LAST_ADMINISTRATOR",
  error: "This is the Company's last active administrator. Make another login an administrator first, then try again.",
} as const;

export class LastAdministratorRefused extends Error {
  constructor() {
    super(LAST_ADMINISTRATOR.error);
    this.name = "LastAdministratorRefused";
  }
}

/** Answers the refusal; false when the error is another one, which the caller's catch goes on with. */
export function answeredLastAdministrator(error: unknown, res: Response): boolean {
  if (!(error instanceof LastAdministratorRefused)) return false;
  res.status(409).json({ success: false, ...LAST_ADMINISTRATOR });
  return true;
}

/** What a write is about to set on the login; a key left out stays as it is. */
export type LoginChange = { role?: string; isActive?: boolean; isDeleted?: boolean };
type LoginRow = { id: string; active: boolean };

/**
 * Refuses (throws LastAdministratorRefused) when the change would leave the login's Company with no active administrator.
 * Call it first in the transaction that writes the change, with that transaction's client.
 *
 * TWO REQUESTS AT ONCE. One statement locks the login's own row and those of its Company's active administrators until
 * the transaction ends, always in order of id, so two such requests wait for each other and never deadlock. The one that
 * waited reads the rows as the first left them (PostgreSQL re-reads a locked row's new version at READ COMMITTED), so of
 * two administrators each switching the other off, the second finds no other and is refused. Rows rather than one
 * advisory lock, because the lock then also holds off every other write of those logins, such as a role given to this one
 * in between. NO KEY UPDATE, so rows that name these logins (an audit entry, a payment they record) do not wait.
 * MongoDB has no row lock: the same reads, without it.
 *
 * `by` is "platform" on platform staff's own routes only: there a Company that is switched off is not held to the rule.
 * Its row is locked first (the order a Company's delete takes them in), so one switched on at that moment is seen on.
 */
export async function keepAnAdministrator(tx: Prisma.TransactionClient, userId: string, change: LoginChange, by: "company" | "platform" = "company"): Promise<void> {
  const leaves = change.isActive === false || change.isDeleted === true || (change.role !== undefined && change.role !== "ADMIN");
  if (!leaves) return;
  if (by === "platform" && (await companySwitchedOff(tx, userId))) return;
  const logins = usePostgres ? await lockedLogins(tx, userId) : await readLogins(tx, userId);
  if (logins.some((l) => l.id === userId && l.active) && !logins.some((l) => l.id !== userId && l.active)) throw new LastAdministratorRefused();
}

type RawReader = { $queryRawUnsafe<T>(sql: string, ...values: unknown[]): Promise<T> };

/** Whether the login's Company is switched off; on PostgreSQL it stays as read until the transaction ends. */
async function companySwitchedOff(tx: Prisma.TransactionClient, userId: string): Promise<boolean> {
  if (!usePostgres) return (await tx.user.findFirst({ where: { id: userId }, select: { company: { select: { isActive: true } } } }))?.company?.isActive === false;
  const [company] = await (tx as unknown as RawReader).$queryRawUnsafe<Array<{ is_active: boolean }>>(
    `SELECT c.is_active FROM "company" c WHERE c.id = (SELECT t.company_id FROM "user" t WHERE t.id = $1) FOR SHARE OF c`,
    userId,
  );
  return company?.is_active === false;
}

/** The login, and its Company's active administrators; `active` says which of them are one. */
async function lockedLogins(tx: Prisma.TransactionClient, userId: string): Promise<LoginRow[]> {
  const ADMINISTRATOR = `u.role = 'ADMIN' AND u.is_active AND NOT u.is_deleted AND u.company_id IS NOT NULL`;
  return (tx as unknown as RawReader).$queryRawUnsafe<LoginRow[]>(
    `SELECT u.id, (${ADMINISTRATOR}) AS active FROM "user" u
     WHERE u.id = $1 OR (${ADMINISTRATOR} AND u.company_id = (SELECT t.company_id FROM "user" t WHERE t.id = $1))
     ORDER BY u.id FOR NO KEY UPDATE OF u`,
    userId,
  );
}

async function readLogins(tx: Prisma.TransactionClient, userId: string): Promise<LoginRow[]> {
  const active = { role: "ADMIN", isActive: true, isDeleted: false } as const;
  const login = await tx.user.findFirst({ where: { id: userId, ...active }, select: { id: true, companyId: true } });
  if (!login?.companyId) return [];
  const other = await tx.user.findFirst({ where: { ...active, companyId: login.companyId, id: { not: userId } }, select: { id: true } });
  return [login, ...(other ? [other] : [])].map(({ id }) => ({ id, active: true }));
}
