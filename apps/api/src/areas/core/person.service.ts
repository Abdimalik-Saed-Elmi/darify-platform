import { createHash } from "crypto";
import type { PersonKind, PersonOrigin, Prisma } from "@prisma/client";
import { ConflictError, ValidationError } from "@/utils/errors";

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

/**
 * Brief 15 B (round 10 R10-B, slice 1): THE reader of the login-to-Person link as it stands today
 * (Person.userId), for the Persons endpoint and "give this Person an owner login". Every new read
 * of the link goes through here, so the R6-J-1 reversal (User.personId) has one place to repoint.
 * Scoped to the Company: an id of another Company, or of no Person, is absent from the map.
 * A Person with no login maps to null.
 */
export async function readLoginLinks(db: Db, companyId: string, personIds: readonly string[]): Promise<Map<string, string | null>> {
  if (!personIds.length) return new Map();
  const rows = await db.person.findMany({ where: { id: { in: [...personIds] }, companyId }, select: { id: true, userId: true } });
  return new Map(rows.map((r) => [r.id, r.userId ?? null]));
}

/** Clears the login from every Person that holds it (ADR-024: a login with several profiles stays unlinked). */
export async function clearLoginFromPersons(db: Db, userId: string): Promise<void> {
  await db.person.updateMany({ where: { userId }, data: { userId: null } });
}

export async function findCompanySelfPersonId(db: Db, companyId: string): Promise<string | null> {
  const row = await db.person.findFirst({ where: { companyId, isCompanySelf: true }, select: { id: true } });
  return row?.id ?? null;
}

// ----- brief 16 P3-A: the Company's own Person -----
/**
 * The id the Company's own Person is CREATED with: a fixed function of the Company's id, shaped as an
 * ObjectId. This is what makes "one per Company" a database guarantee with no new index and no schema
 * change: every collection already has a unique index on `_id`, so two requests that both find no
 * Person and both insert meet on the same `_id`, and the second insert is refused. It is not the
 * Company's own id (a Person and a Company never share an id), and it is never used to FIND the
 * Person: an older one written by the backfill (origin BACKFILL_COMPANY) has an ordinary id and is
 * found by its flag.
 */
export function companySelfPersonId(companyId: string): string {
  return createHash("sha256").update(`core.person:company-self:${companyId}`).digest("hex").slice(0, 24);
}

/**
 * The live Person that is the Company itself. Ordered by id only so that every caller reads the SAME
 * row if old data ever holds two; the order says nothing about age (the fixed id above is a hash, not
 * a time-stamped ObjectId).
 */
async function readCompanySelfPerson(db: Db, companyId: string): Promise<string | null> {
  const row = await db.person.findFirst({ where: { companyId, isCompanySelf: true, isDeleted: false }, orderBy: { id: "asc" }, select: { id: true } });
  return row?.id ?? null;
}

const isDuplicateKey = (err: unknown): boolean => !!err && typeof err === "object" && (err as { code?: unknown }).code === "P2002";

/**
 * Ledger review F8: the Company's own Person exists but is marked deleted. A second one is never made
 * (it would meet the same fixed id), and it is not silently restored: somebody deleted it. Answered in
 * plain words (409) rather than as a raw duplicate key.
 */
export class CompanySelfPersonDeleted extends ConflictError {
  readonly code = "COMPANY_PERSON_DELETED";
  constructor() {
    super("The company's own record has been deleted, so the company cannot be named here. Contact support to restore it.");
    this.name = "CompanySelfPersonDeleted";
  }
}

async function assertCompanySelfNotDeleted(db: Db, companyId: string): Promise<void> {
  const gone = await db.person.findFirst({ where: { id: companySelfPersonId(companyId), companyId, isDeleted: true }, select: { id: true } });
  if (gone) throw new CompanySelfPersonDeleted();
}

/**
 * The Company's own Person (isCompanySelf, an ORGANISATION), recorded the first time it is needed:
 * the Company as a title-chain owner and as the seller of the Units it owns (Brief 16, the Dayax
 * story). Returns its id. Core does not read platform's Company, so the caller hands the name in; it
 * is used only when the Person is created, and an existing Person is never renamed from here.
 *
 * Safe when called twice at once: see `companySelfPersonId`. The loser of the race reads the winner's
 * row. Inside a transaction MongoDB may answer the second insert with a write conflict instead of a
 * duplicate key; that aborts the caller's transaction and nothing is written twice. Callers that hold
 * a transaction therefore call this once BEFORE opening it (the HTTP controllers do), so that inside
 * it this is a read.
 *
 * It stays out of the Persons list (person-directory.service.ts `pickable`) and cannot be given an
 * owner login (owner-login.service.ts PERSON_IS_COMPANY).
 */
export async function ensureCompanySelfPerson(db: Db, input: { companyId: string; name: string }): Promise<string> {
  const existing = await readCompanySelfPerson(db, input.companyId);
  if (existing) return existing;
  await assertCompanySelfNotDeleted(db, input.companyId);
  const name = input.name?.trim();
  if (!name) throw new ValidationError("The company has no name, so its own record cannot be made");
  try {
    const created = await db.person.create({
      data: {
        id: companySelfPersonId(input.companyId),
        companyId: input.companyId,
        kind: "ORGANISATION",
        origin: "RECORDED",
        isCompanySelf: true,
        name,
        emailNeedsReview: false,
        isDeleted: false,
      },
      select: { id: true },
    });
    return created.id;
  } catch (err) {
    if (!isDuplicateKey(err)) throw err;
    const winner = await readCompanySelfPerson(db, input.companyId);
    if (winner) return winner;
    await assertCompanySelfNotDeleted(db, input.companyId);
    throw err;
  }
}

/** Is this the id of the Company's own live Person? False for any other Person, or another Company's. */
export async function isCompanySelfPerson(db: Db, companyId: string, personId: string | null | undefined): Promise<boolean> {
  if (!personId) return false;
  const row = await db.person.findFirst({ where: { id: personId, companyId, isCompanySelf: true, isDeleted: false }, select: { id: true } });
  return !!row;
}
// ----- end brief 16 P3-A -----

/**
 * The Person of an owner login (role PROPERTY_OWNER), created if it does not exist yet.
 * Core may read platform's User (ADR-019). On creation the login email is copied as it is and
 * flagged for review (ADR-022/ADR-038 fallback); afterwards Person.email is never touched from
 * User.email (ADR-026). Name and phone are identity details and follow the owner's edits.
 * Returns null for a User that is not an owner or has no Company (a Person needs one, ADR-022).
 *
 * Brief 16 (round 10 R10-B4 (a); the owner's rule): "A Person is never deleted by a login deletion."
 * The login's deleted flag is therefore NOT carried to a Person that exists: that Person may be a
 * buyer, a seller, a title-chain party or a tenant profile's Person, and the other lines read it with
 * `isDeleted: false`. Only a Person created here for a login that is already deleted is born deleted
 * (ADR-030: it is that login's alone). A Person is deleted on its own, never from here.
 */
export async function ensureOwnerPerson(db: Db, userId: string): Promise<string | null> {
  const u = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, companyId: true, role: true, name: true, email: true, phone: true, isDeleted: true },
  });
  if (!u || u.role !== "PROPERTY_OWNER" || !u.companyId) return null;
  const existing = await db.person.findFirst({ where: { userId }, select: { id: true, name: true, phone: true } });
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
  if (existing.name !== u.name || existing.phone !== u.phone) {
    await db.person.update({
      where: { id: existing.id },
      data: { name: u.name, phone: u.phone },
      select: { id: true },
    });
  }
  return existing.id;
}
