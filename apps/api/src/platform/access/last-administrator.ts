import type { Response } from "express";
import type { Prisma } from "@prisma/client";
import { usePostgres } from "@/lib/db-provider";

/*
 * A COMPANY KEEPS ONE ACTIVE ADMINISTRATOR WHO HAS SIGNED IN. The last one who has is not switched off, deleted or given
 * another role: the request is refused 409 and writes nothing. With none left, nobody in the Company could make another.
 * While none of its administrators has signed in (a new Company), the last active one is kept in the same way. Switching
 * off or deleting the whole Company is not this rule's: while a Company is switched off, platform staff switch off and
 * delete its last administrator too, because a Company is deleted only when its logins are (deleteCompany in
 * controller/global/company/CompanyController.ts).
 *
 * ACTIVE is what the sign-in check means by it (middlewares/auth.ts): the role ADMIN, `isActive` true, `isDeleted`
 * false. A lock after wrong passwords (src/lib/sign-in-lock.ts) runs out by itself and does not change it. SIGNED IN is
 * `lastLogin`, which every finished sign-in writes (AuthController.ts); where that write failed (it is logged) the login
 * is taken for one who has not signed in, until its next sign-in.
 *
 * A COMPANY WITH NO ACTIVE ADMINISTRATOR IS NOT SWITCHED ON (mustHaveAnAdministrator, below); one who has never signed in
 * is enough.
 */
export const LAST_ADMINISTRATOR = {
  code: "LAST_ADMINISTRATOR",
  error: "This is the Company's last active administrator. Another administrator must sign in first, then try again.",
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
type LoginRow = { id: string; active: boolean; signedIn: boolean };

/**
 * Refuses (throws LastAdministratorRefused) when the change would leave the login's Company with no active administrator who
 * has signed in, or, where none has, with no active administrator.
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
  const active = logins.filter((l) => l.active);
  const working = active.filter((l) => l.signedIn);
  const kept = working.length > 0 ? working : active;
  if (kept.length === 1 && kept[0].id === userId) throw new LastAdministratorRefused();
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

const ADMINISTRATOR = `u.role = 'ADMIN' AND u.is_active AND NOT u.is_deleted AND u.company_id IS NOT NULL`;
const ACTIVE = { role: "ADMIN", isActive: true, isDeleted: false } as const;

/** The login, and its Company's active administrators; `active` says which of them are one. */
async function lockedLogins(tx: Prisma.TransactionClient, userId: string): Promise<LoginRow[]> {
  return (tx as unknown as RawReader).$queryRawUnsafe<LoginRow[]>(
    `SELECT u.id, (${ADMINISTRATOR}) AS active, u.last_login IS NOT NULL AS "signedIn" FROM "user" u
     WHERE u.id = $1 OR (${ADMINISTRATOR} AND u.company_id = (SELECT t.company_id FROM "user" t WHERE t.id = $1))
     ORDER BY u.id FOR NO KEY UPDATE OF u`,
    userId,
  );
}

async function readLogins(tx: Prisma.TransactionClient, userId: string): Promise<LoginRow[]> {
  const login = await tx.user.findFirst({ where: { id: userId, ...ACTIVE }, select: { companyId: true } });
  if (!login?.companyId) return [];
  const all = await tx.user.findMany({ where: { ...ACTIVE, companyId: login.companyId }, select: { id: true, lastLogin: true } });
  return all.map(({ id, lastLogin }) => ({ id, active: true, signedIn: lastLogin !== null }));
}

export const COMPANY_HAS_NO_ADMINISTRATOR = {
  code: "COMPANY_HAS_NO_ADMINISTRATOR",
  error: "This Company has no active administrator, so it cannot be switched on.",
} as const;

export class CompanyHasNoAdministrator extends Error {
  constructor() {
    super(COMPANY_HAS_NO_ADMINISTRATOR.error);
    this.name = "CompanyHasNoAdministrator";
  }
}

/** Answers the refusal; false when the error is another one. */
export function answeredNoAdministrator(error: unknown, res: Response): boolean {
  if (!(error instanceof CompanyHasNoAdministrator)) return false;
  res.status(409).json({ success: false, ...COMPANY_HAS_NO_ADMINISTRATOR });
  return true;
}

/**
 * Refuses (throws CompanyHasNoAdministrator) to switch on a Company that has no active administrator; one that is on already
 * is not checked. Call it first in the transaction that switches the Company on, with that transaction's client.
 *
 * The Company's row is locked first, as keepAnAdministrator takes it for platform staff, and the administrators are read
 * after: a delete of the last one at that moment is either done, and seen here, or waits and finds the Company on. NO KEY
 * UPDATE, so rows that name the Company do not wait.
 */
export async function mustHaveAnAdministrator(tx: Prisma.TransactionClient, companyId: string): Promise<void> {
  const isActive = usePostgres
    ? (await (tx as unknown as RawReader).$queryRawUnsafe<Array<{ is_active: boolean }>>(`SELECT c.is_active FROM "company" c WHERE c.id = $1 FOR NO KEY UPDATE OF c`, companyId))[0]?.is_active
    : (await tx.company.findUnique({ where: { id: companyId }, select: { isActive: true } }))?.isActive;
  if (isActive === false && !(await tx.user.findFirst({ where: { ...ACTIVE, companyId }, select: { id: true } }))) throw new CompanyHasNoAdministrator();
}
