import type { PersonKind, PersonOrigin, Prisma } from "@prisma/client";

/**
 * Core Person service (Phase 0 step 5; ADR-003, ADR-022, ADR-026).
 *
 * A Person is identity, known to one Company. Modules hold roles that point at a Person
 * (Tenant.personId, Ownership.personId); a User is only a login and is linked from the Person
 * side (Person.userId), because platform reads nothing (ADR-019).
 *
 * This file is core: it imports nothing from a module and loads no module record. Callers pass
 * plain identity values in.
 *
 * Rule, stated so nobody "fixes" it later (ADR-026): Person.email is a contact address and
 * User.email is a sign-in identifier. They may differ and neither is ever synced to the other.
 */

type Db = Prisma.TransactionClient;

/** The identity details that live on Person (ADR-026 table, "Moves to Person"). */
export const PERSON_IDENTITY_FIELDS = [
  "name",
  "title",
  "gender",
  "email",
  "phone",
  "idType",
  "nationalId",
  "passportNumber",
  "nationality",
  "dateOfBirth",
  "photoUrl",
] as const;

export type PersonIdentity = {
  name?: string | null;
  title?: string | null;
  gender?: string | null;
  email?: string | null;
  phone?: string | null;
  idType?: string | null;
  nationalId?: string | null;
  passportNumber?: string | null;
  nationality?: string | null;
  dateOfBirth?: Date | null;
  photoUrl?: string | null;
};

export type CreatePersonInput = {
  companyId: string;
  kind?: PersonKind;
  origin: PersonOrigin;
  isCompanySelf?: boolean;
  identity: PersonIdentity;
  emailNeedsReview?: boolean;
  isDeleted?: boolean;
  userId?: string | null;
};

/** Only the keys the caller actually supplied, so an update never blanks a field by omission. */
export function pickIdentity(identity: PersonIdentity): PersonIdentity {
  const out: PersonIdentity = {};
  for (const key of PERSON_IDENTITY_FIELDS) {
    if (identity[key] !== undefined) (out as Record<string, unknown>)[key] = identity[key];
  }
  return out;
}

export async function createPerson(db: Db, input: CreatePersonInput): Promise<string> {
  const created = await db.person.create({
    data: {
      companyId: input.companyId,
      kind: input.kind ?? "INDIVIDUAL",
      origin: input.origin,
      isCompanySelf: input.isCompanySelf ?? false,
      ...pickIdentity(input.identity),
      emailNeedsReview: input.emailNeedsReview ?? false,
      isDeleted: input.isDeleted ?? false,
      ...(input.userId ? { userId: input.userId } : {}),
    },
    select: { id: true },
  });
  return created.id;
}

/** Writes the supplied identity details to the Person. Keys left undefined are untouched. */
export async function updatePersonIdentity(db: Db, personId: string, identity: PersonIdentity): Promise<void> {
  const data = pickIdentity(identity);
  if (Object.keys(data).length === 0) return;
  await db.person.update({ where: { id: personId }, data, select: { id: true } });
}

/** Carries a source row's soft-delete flag across (ADR-030). A Person is never hard-deleted by the app. */
export async function setPersonDeleted(db: Db, personId: string, isDeleted: boolean): Promise<void> {
  await db.person.update({ where: { id: personId }, data: { isDeleted }, select: { id: true } });
}

export async function setPersonLogin(db: Db, personId: string, userId: string | null): Promise<void> {
  await db.person.update({ where: { id: personId }, data: { userId }, select: { id: true } });
}

export async function findPersonIdByLogin(db: Db, userId: string): Promise<string | null> {
  const row = await db.person.findFirst({ where: { userId }, select: { id: true } });
  return row?.id ?? null;
}

/** Clears the login from every Person that holds it (ADR-024: a login with several profiles stays unlinked). */
export async function clearLoginFromPersons(db: Db, userId: string): Promise<void> {
  await db.person.updateMany({ where: { userId }, data: { userId: null } });
}

/**
 * ADR-024 for a login at runtime, given the Persons of every tenant profile that holds the login
 * (deleted profiles included, ADR-030; a profile with no Person yet is passed as null). A login with
 * exactly one profile belongs to that profile's Person; a login with several, or none, belongs to
 * none. An owner's login is held by the owner's Person and is left alone.
 *
 * Core cannot read a Tenant, so the caller reads the profiles and passes their Person ids: pm's
 * `relinkTenantLogin` and the platform port (`person-identity.port.ts`) both end here, so the rule
 * has one implementation.
 */
export async function relinkLoginToProfilePersons(db: Db, userId: string, profilePersonIds: readonly (string | null)[]): Promise<void> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (!user || user.role === "PROPERTY_OWNER") return;
  const current = await findPersonIdByLogin(db, userId);
  const only = profilePersonIds.length === 1 ? profilePersonIds[0] : null;
  if (only) {
    if (current === only) return;
    if (current) await clearLoginFromPersons(db, userId);
    await setPersonLogin(db, only, userId);
  } else if (current) {
    await clearLoginFromPersons(db, userId);
  }
}

export async function findCompanySelfPersonId(db: Db, companyId: string): Promise<string | null> {
  const row = await db.person.findFirst({ where: { companyId, isCompanySelf: true }, select: { id: true } });
  return row?.id ?? null;
}

/**
 * The Person of an owner login (role PROPERTY_OWNER), created if it does not exist yet.
 * Core may read platform's User (ADR-019). On creation the login email is copied as it is and
 * flagged for review (ADR-022/ADR-038 fallback); afterwards Person.email is never touched from
 * User.email (ADR-026). Name and phone are identity details and follow the owner's edits.
 * Returns null for a User that is not an owner or has no Company (a Person needs one, ADR-022).
 */
export async function ensureOwnerPerson(db: Db, userId: string): Promise<string | null> {
  const u = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, companyId: true, role: true, name: true, email: true, phone: true, isDeleted: true },
  });
  if (!u || u.role !== "PROPERTY_OWNER" || !u.companyId) return null;
  const existing = await db.person.findFirst({ where: { userId }, select: { id: true, name: true, phone: true, isDeleted: true } });
  if (!existing) {
    return createPerson(db, {
      companyId: u.companyId,
      origin: "RECORDED",
      identity: { name: u.name, email: u.email, phone: u.phone },
      emailNeedsReview: !!u.email,
      isDeleted: u.isDeleted,
      userId: u.id,
    });
  }
  if (existing.name !== u.name || existing.phone !== u.phone || existing.isDeleted !== u.isDeleted) {
    await db.person.update({
      where: { id: existing.id },
      data: { name: u.name, phone: u.phone, isDeleted: u.isDeleted },
      select: { id: true },
    });
  }
  return existing.id;
}
