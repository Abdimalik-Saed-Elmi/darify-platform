import bcrypt from "bcryptjs";
import type { Prisma } from "@prisma/client";
import { UserRole } from "@prisma/client";
import prisma from "@/lib/prisma";
import { ConflictError } from "@/utils/errors";
import { unguessablePassword } from "@/areas/platform/onboarding/user-invitation.service";
import { syncOwnerPerson } from "@/areas/pm/person-links";

/**
 * CREATING AN OWNER, IN ONE PLACE (item Z, ticket 06).
 *
 * `createOwner` did the whole job inline - parse, check the email, hash, create, sync the Person -
 * which is the shape every import in this system has gone wrong by: the spreadsheet grows its own
 * copy beside the form and the two drift. The buildings, units, unit types and tenants sheets each
 * pushed their form's rules into a service first for the same reason, and this is the fifth.
 *
 * THE PASSWORD IS THE CALLER'S TO SUPPLY, and that is the whole point of the seam. The form passes
 * the one an administrator typed. The import passes `unguessablePassword()` - "a password nobody is
 * ever told, for a login created by onboarding ... the only way in is the invitation" (phase 6,
 * `user-invitation.service.ts`) - because a password cell in a spreadsheet is a password in
 * somebody's Downloads folder and in the e-mail they sent the file in. An import therefore CANNOT
 * carry one: there is no column for it, and nothing here would read one.
 *
 * WHY pm AND NOT platform, when the record is a User and User is platform's
 * (`src/architecture/area-register.ts`). Because the owner screens already are: the whole of
 * `src/controller/admin/owner/**` is mapped to pm (`src/architecture/code-area-map.ts`), and pm may
 * read platform. Moving them is a bigger question than this ticket.
 */

export interface OwnerCreateFields {
  name: string;
  email: string;
  phone: string | null;
}

/** The form's body, as the record wants it. One mapping, for the form and the sheet. */
export function ownerFieldsFromCreateBody(body: { name: string; email: string; phone?: string | null }): OwnerCreateFields {
  return {
    name: body.name.trim(),
    email: body.email.trim(),
    phone: body.phone?.trim() ? body.phone.trim() : null,
  };
}

export class OwnerEmailTakenError extends ConflictError {
  constructor(readonly email: string) {
    super("Email already registered");
    this.name = "OwnerEmailTakenError";
  }
}

/**
 * Is this e-mail already a login ANYWHERE? `User.email` is unique across the whole platform, not
 * within a Company, so this question cannot be company-scoped and the answer cannot be made
 * company-scoped either. The form has always asked it this way ("Email already registered"); what
 * callers must not do is repeat back WHOSE it is.
 */
export async function ownerEmailsTaken(emails: readonly string[]): Promise<Map<string, { companyId: string | null; role: string }>> {
  if (!emails.length) return new Map();
  /*
   * ASKED CASE-INSENSITIVELY, which is not what `{ email: { in: [...] } }` does. A test of the
   * owners sheet caught it: a row typed `AMINA@example.test` against a stored `amina@example.test`
   * found nothing, so the row was planned as a new owner and would have reached the unique index -
   * which IS case-sensitive, so it would not even have failed. It would have created a second,
   * confusable login for the same person.
   *
   * One clause per address rather than a lowercased `in`, because the stored side may be in any
   * case too and only the database can compare both. Bounded by the sheet's row cap.
   */
  const rows = await prisma.user.findMany({
    where: { OR: emails.map((email) => ({ email: { equals: email, mode: "insensitive" as const } })) },
    select: { email: true, companyId: true, role: true },
  });
  return new Map(rows.map((r) => [r.email.trim().toLowerCase(), { companyId: r.companyId, role: r.role }]));
}

export async function ownerEmailExists(email: string): Promise<boolean> {
  return (await ownerEmailsTaken([email.trim()])).size > 0;
}

/**
 * Creates the owner login and its core Person.
 *
 * `password` is the PLAINTEXT and is hashed here, so no caller is left deciding the cost factor.
 * A caller importing many owners should hash outside its transaction - see `owner.import.ts`, where
 * one hash costs about a sixth of a second and the sheet's row cap exists because of it.
 */
export async function createOwnerRecord(
  companyId: string,
  fields: OwnerCreateFields,
  options: { password: string; passwordIsHashed?: boolean; select?: Prisma.UserSelect; tx?: Prisma.TransactionClient },
): Promise<{ id: string } & Record<string, unknown>> {
  const db = options.tx ?? prisma;
  const password = options.passwordIsHashed ? options.password : await bcrypt.hash(options.password, 10);

  const user = await db.user.create({
    data: {
      name: fields.name,
      email: fields.email,
      password,
      role: UserRole.PROPERTY_OWNER,
      phone: fields.phone,
      isActive: true,
      companyId,
    },
    ...(options.select ? { select: options.select } : { select: { id: true } }),
  });

  // Phase 0 step 5: every owner login has a Person (ADR-003); its email is copied once, flagged (ADR-038).
  await syncOwnerPerson(db, (user as { id: string }).id);
  return user as { id: string } & Record<string, unknown>;
}

/** A password nobody is ever told, for an owner created by a spreadsheet. Re-exported so the sheet names it once. */
export { unguessablePassword };
