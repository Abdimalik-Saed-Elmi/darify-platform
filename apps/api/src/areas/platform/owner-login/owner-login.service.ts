import { Prisma } from "@prisma/client";
import { findPersonIdByLogin, readLoginLinks, setPersonLogin } from "@/areas/core/person.service";

/**
 * "Give this Person an owner login" (brief 15 B; round 10 R10-B slice 1, step 3). Platform: a login
 * is platform's record (ADR-019), and platform may call core's Person service directly (kernel split).
 *
 * It creates a PROPERTY_OWNER login for an EXISTING Person and links it to that Person through the
 * existing core writer (setPersonLogin), never creating a second Person. That is what makes the
 * handover's BUYER_HAS_NO_OWNER_LOGIN refusal (ownership.service.ts, R6-I-2) curable for a buyer who
 * has an email: the gate reads Person.userId, which now names a live owner login in the Company.
 *
 * What it keeps as it is (round 10 B.md, "what it does not do"):
 * - Ownership.ownerId stays a required login, owner money stays keyed on it, and the gate stays.
 * - One login per Person today. R10-B2's default (a) allows several logins per Person, but the link is
 *   still the single Person.userId, so a Person that already holds a LIVE login (an owner or a tenant
 *   login) is refused rather than relinked: relinking would silently detach the other login. A login
 *   already deleted is replaced (the deleted row is kept; the audit entry names it).
 * - The login's name and phone are copied from the Person once, so the existing owner-edit sync
 *   (ensureOwnerPerson) finds them equal. User.email is the sign-in email the admin types; it is never
 *   written to Person.email, nor read from it (ADR-026).
 * - R10-B13 default (a): an owner login takes no staff seat (as OwnerController.createOwner today).
 *
 * The rules are checked here, not only in the route (jobs, imports and other callers bypass routes):
 * the caller must be the Company's administrator, and every read is scoped by `companyId`.
 * Call it inside a transaction: the Person read, the login create and the link are one unit. A second
 * give racing on the same Person writes the same Person document and Mongo aborts one of the two.
 */

type Db = Prisma.TransactionClient;

export type OwnerLoginCode =
  | "NOT_COMPANY_ADMIN"
  | "PERSON_NOT_FOUND"
  | "PERSON_IS_COMPANY"
  | "PERSON_NEEDS_NAME"
  | "PERSON_HAS_LOGIN"
  | "EMAIL_TAKEN"
  | "OWNER_LOGIN_OF_EXISTING_PERSON";

export class OwnerLoginRuleError extends Error {
  constructor(
    readonly code: OwnerLoginCode,
    message: string,
    readonly statusCode = 400,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "OwnerLoginRuleError";
  }
}

export type OwnerLoginActor = { userId: string; role: string; companyId?: string | null };

function assertCompanyAdmin(actor: OwnerLoginActor, companyId: string): void {
  if (actor.role !== "ADMIN" || !actor.companyId || actor.companyId !== companyId) {
    throw new OwnerLoginRuleError("NOT_COMPANY_ADMIN", "Only the company's administrator can give an owner login.", 403);
  }
}

export type GiveOwnerLoginInput = {
  companyId: string;
  personId: string;
  /** The sign-in email (User.email). Unique across the platform. */
  email: string;
  /** Already hashed by the caller, as OwnerController.createOwner does. */
  passwordHash: string;
  actor: OwnerLoginActor;
};

export const ownerLoginSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  phone: true,
  isActive: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

export async function giveOwnerLogin(db: Db, input: GiveOwnerLoginInput) {
  assertCompanyAdmin(input.actor, input.companyId);
  const person = await db.person.findFirst({
    where: { id: input.personId, companyId: input.companyId, isDeleted: false },
    select: { id: true, name: true, phone: true, isCompanySelf: true },
  });
  if (!person) throw new OwnerLoginRuleError("PERSON_NOT_FOUND", "No person with that id in this company.", 404);
  if (person.isCompanySelf) throw new OwnerLoginRuleError("PERSON_IS_COMPANY", "The company's own record cannot be given an owner login.");
  const name = person.name?.trim();
  if (!name) throw new OwnerLoginRuleError("PERSON_NEEDS_NAME", "Record the person's name before giving them an owner login.");

  const links = await readLoginLinks(db, input.companyId, [person.id]);
  const heldId = links.get(person.id) ?? null;
  // A login already deleted (on the company users screen, which leaves the Person as it was) is not
  // a login any more: the handover gate refuses it too. It is replaced, as clearLoginFromPersons
  // would detach it; the deleted login row itself is kept. A live login of any role is refused.
  const held = heldId ? await db.user.findUnique({ where: { id: heldId }, select: { id: true, isDeleted: true, role: true } }) : null;
  if (held && !held.isDeleted) {
    throw new OwnerLoginRuleError("PERSON_HAS_LOGIN", `${name} already has a login, so a second one cannot be given yet.`, 409, { role: held.role });
  }

  const email = input.email.trim();
  const taken = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (taken) throw new OwnerLoginRuleError("EMAIL_TAKEN", "Email already registered");

  let user: Prisma.UserGetPayload<{ select: typeof ownerLoginSelect }>;
  try {
    user = await db.user.create({
      data: {
        name,
        email,
        password: input.passwordHash,
        role: "PROPERTY_OWNER",
        phone: person.phone ?? null,
        isActive: true,
        companyId: input.companyId,
      },
      select: ownerLoginSelect,
    });
  } catch (e) {
    // Another request registered the email between the check and the create (User.email @unique).
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new OwnerLoginRuleError("EMAIL_TAKEN", "Email already registered");
    throw e;
  }
  await setPersonLogin(db, person.id, user.id);
  return { user, personId: person.id, personName: name, replacedDeletedLoginId: held ? held.id : null };
}

/**
 * The warning in brief 15 B: deleting an owner login soft-deletes its Person (ensureOwnerPerson, via
 * OwnerController.deleteOwner). A login given by giveOwnerLogin belongs to a Person recorded BEFORE it
 * (a buyer, a title-chain party), so that deletion would erase a Person other records use. This slice
 * must not open that path, so such a login cannot be deleted until R10-B4 is answered.
 *
 * "Recorded before the login" is the fact itself: every other owner login's Person is created after
 * its login (ensureOwnerPerson on create, BACKFILL_OWNER_USER after the logins existed), so for them
 * this returns null and deleteOwner behaves exactly as before. The existing path for a Person that
 * became shared later (a seller in a sale, an owner-occupier's profile) is unchanged: a known defect
 * reported for R10-B4, not fixed here.
 */
export async function ownerLoginDeletionRefusal(db: Db, input: { companyId: string; userId: string }): Promise<OwnerLoginRuleError | null> {
  const login = await db.user.findFirst({ where: { id: input.userId, companyId: input.companyId }, select: { id: true, createdAt: true } });
  if (!login) return null;
  const personId = await findPersonIdByLogin(db, login.id);
  if (!personId) return null;
  const person = await db.person.findFirst({ where: { id: personId, companyId: input.companyId }, select: { id: true, name: true, createdAt: true } });
  if (!person || person.createdAt.getTime() >= login.createdAt.getTime()) return null;
  const who = person.name?.trim() || "this person";
  return new OwnerLoginRuleError(
    "OWNER_LOGIN_OF_EXISTING_PERSON",
    `This owner login was given to ${who}, who was recorded before it. Deleting the login would also delete ${who}'s record, which a sale or a title chain may still use, so it cannot be deleted yet.`,
    409,
    { personId: person.id },
  );
}
