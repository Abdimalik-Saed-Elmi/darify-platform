import type { Prisma } from "@prisma/client";
import {
  clearLoginFromPersons,
  createPerson,
  ensureOwnerPerson,
  findPersonIdByLogin,
  setPersonLogin,
  updatePersonIdentity,
} from "@/business/core/person.service";
import { normaliseEmail } from "@/business/pm/person-backfill-rules";
import { usePostgres } from "@/lib/db-provider";

/**
 * Property Management's side of the Person link (Phase 0 step 5; ADR-003, ADR-024, ADR-026).
 * Every pm writer of a Tenant profile's identity calls `syncTenantPerson` after its write, so the
 * Person stays the identity record while readers still read the Tenant's old fields (ADR-026 order:
 * copy, repoint, prove, drop in step 13). pm may read core; core never reads a Tenant.
 */

type Db = Prisma.TransactionClient;

const tenantIdentitySelect = {
  id: true,
  companyId: true,
  userId: true,
  personId: true,
  isDeleted: true,
  displayName: true,
  title: true,
  gender: true,
  contactEmail: true,
  contactPhone: true,
  idType: true,
  nationalId: true,
  passportNumber: true,
  nationality: true,
  dateOfBirth: true,
  photoUrl: true,
} as const;

async function setTenantPersonId(db: Db, tenantId: string, personId: string) {
  // Raw, so the link does not bump Tenant.updatedAt (it is not a business change).
  if (usePostgres) {
    // #190: the same single-column write on PostgreSQL. Prisma's @updatedAt is set by the client, so a
    // raw UPDATE leaves updated_at alone exactly as MongoDB's raw $set does.
    await (db as unknown as { $executeRaw: (q: TemplateStringsArray, ...v: unknown[]) => Promise<number> })
      .$executeRaw`UPDATE "tenant" SET "person_id" = ${personId} WHERE "id" = ${tenantId}`;
    return;
  }
  await db.$runCommandRaw({
    update: "Tenant",
    updates: [{ q: { _id: { $oid: tenantId } }, u: { $set: { personId: { $oid: personId } } } }],
  });
}

async function isOwnerLoginEmail(db: Db, email: string | null): Promise<boolean> {
  const e = normaliseEmail(email);
  if (!e) return false;
  const n = await db.user.count({ where: { role: "PROPERTY_OWNER", email: { equals: e, mode: "insensitive" } } });
  return n > 0;
}

async function isOwnerPerson(db: Db, personId: string): Promise<boolean> {
  const p = await db.person.findUnique({ where: { id: personId }, select: { userId: true } });
  if (!p?.userId) return false;
  const u = await db.user.findUnique({ where: { id: p.userId }, select: { role: true } });
  return u?.role === "PROPERTY_OWNER";
}

/** Creates or refreshes the Person of a Tenant profile after any pm write to the profile. */
export async function syncTenantPerson(db: Db, tenantId: string): Promise<string | null> {
  const t = await db.tenant.findUnique({ where: { id: tenantId }, select: tenantIdentitySelect });
  if (!t) return null;
  const identity = {
    name: t.displayName,
    title: t.title,
    gender: t.gender,
    email: t.contactEmail,
    phone: t.contactPhone,
    idType: t.idType,
    nationalId: t.nationalId,
    passportNumber: t.passportNumber,
    nationality: t.nationality,
    dateOfBirth: t.dateOfBirth,
    photoUrl: t.photoUrl,
  };
  let personId = t.personId;
  if (!personId) {
    personId = await createPerson(db, {
      companyId: t.companyId,
      origin: "RECORDED",
      identity,
      emailNeedsReview: await isOwnerLoginEmail(db, t.contactEmail),
      isDeleted: t.isDeleted,
    });
    await setTenantPersonId(db, t.id, personId);
  } else if (t.isDeleted) {
    // Brief 16 (ledger review F3 and RR1; R10-B4 (a): "a Person is deleted on its own"): a deleted
    // profile writes NOTHING to a Person that exists: not the deleted flag, and not its identity
    // details, whose blanks would erase the ID number the double-sale and title checks match on. That
    // Person may be a buyer, a seller, a title-chain party, an association owner, an Owner or another
    // profile's Person; pm cannot read those lines to ask. Only a Person CREATED above for a deleted
    // profile is born deleted (ADR-030). The login link below is still kept in step.
  } else if (await isOwnerPerson(db, personId)) {
    // An owner-occupier profile shares its Owner's Person (ADR-024). The Owner's Person is not
    // deleted with the profile, and its email is not overwritten from the profile.
    const { email: _email, ...rest } = identity;
    await updatePersonIdentity(db, personId, rest);
  } else {
    await updatePersonIdentity(db, personId, identity);
    await db.person.update({ where: { id: personId }, data: { isDeleted: false }, select: { id: true } });
  }
  if (t.userId) await relinkTenantLogin(db, t.userId);
  return personId;
}

/**
 * ADR-024 for a login at runtime: a login with exactly one tenant profile belongs to that profile's
 * Person; a login with several (deleted ones included, ADR-030) belongs to none. An owner's login is
 * held by the owner's Person and is left alone.
 */
export async function relinkTenantLogin(db: Db, userId: string): Promise<void> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (!user || user.role === "PROPERTY_OWNER") return;
  const profiles = await db.tenant.findMany({ where: { userId }, select: { id: true, personId: true } });
  const current = await findPersonIdByLogin(db, userId);
  if (profiles.length === 1 && profiles[0].personId) {
    if (current === profiles[0].personId) return;
    if (current) await clearLoginFromPersons(db, userId);
    await setPersonLogin(db, profiles[0].personId, userId);
  } else if (current) {
    await clearLoginFromPersons(db, userId);
  }
}

/**
 * The owner-occupier flow (`ensureTenantProfileForOwner`) created or found a profile for this
 * Owner. A profile the flow itself created meets ADR-024's four conditions by construction (system
 * flow, same Company, the Owner's own email, the label; no domain is marked fabricated yet), so it
 * shares the Owner's Person. A profile the flow merely found by email gets its own Person.
 */
export async function linkOwnerOccupierProfile(db: Db, tenantId: string, ownerUserId: string): Promise<void> {
  const t = await db.tenant.findUnique({ where: { id: tenantId }, select: { personId: true, notes: true, userId: true } });
  if (!t || t.personId) {
    if (t) await syncTenantPerson(db, tenantId);
    return;
  }
  const createdByFlow = !t.userId && (t.notes ?? "").includes("Owner-occupied profile for ");
  const ownerPersonId = createdByFlow ? await ensureOwnerPerson(db, ownerUserId) : null;
  if (ownerPersonId) await setTenantPersonId(db, tenantId, ownerPersonId);
  else await syncTenantPerson(db, tenantId);
}

/**
 * Owner writers (pm owner screens) call this after creating, editing or deleting an owner login.
 * After a delete it carries nothing to the Person (brief 16: the login's deleted flag is not synced).
 */
export async function syncOwnerPerson(db: Db, userId: string): Promise<void> {
  await ensureOwnerPerson(db, userId);
}
