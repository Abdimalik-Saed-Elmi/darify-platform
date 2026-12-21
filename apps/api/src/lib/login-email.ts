/**
 * A login's address is taken by another live login: the unique index on User.email refused a write (Prisma's P2002).
 * Two requests can both find an address free and both write it; the database lets one through and refuses the other,
 * and the refused one answers what the check before it would have answered: 400 "Email already registered".
 *
 * Only a refusal that names the address counts. PostgreSQL names the index (`user_email_live_key`, partial: live
 * logins only) or its columns; MongoDB names the index (`User_email_key`). Any other unique refusal is not this one.
 */
export const EMAIL_ALREADY_REGISTERED = "Email already registered";

export function isLoginEmailTaken(e: unknown): boolean {
  if (typeof e !== "object" || e === null || (e as { code?: unknown }).code !== "P2002") return false;
  const target = (e as { meta?: { target?: unknown } }).meta?.target;
  const named = Array.isArray(target) ? target.map(String).join(",") : String(target ?? "");
  return /email/i.test(named) || /email/i.test(String((e as { message?: unknown }).message ?? ""));
}
