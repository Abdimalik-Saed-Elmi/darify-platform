import type { Prisma } from "@prisma/client";
import { createPerson, readLoginLinks, type PersonIdentity } from "@/business/core/person.service";
import type { PersonKind, PersonRow, PossibleDuplicate, RecordedIdentity } from "../domain/person";

/**
 * THE COMPANY'S PERSONS, AS QUERIES (issue #106) - the Prisma half of what person-directory.service.ts did,
 * moved here unchanged so there is ONE copy of each query: the NestJS repository (prisma-person.repository.ts)
 * runs them on the process's client, and person-directory.service.ts - the db-parameterised entry a job, an
 * import or a test calls inside its own transaction - runs them on the client it is handed.
 *
 * Every read and write is scoped by an explicit `companyId` in the `where` (ADR-022: a Person belongs to one
 * Company; there is no automatic tenancy scoping). The login link is read through person.service's
 * readLoginLinks, the one reader of it.
 */
type Db = Prisma.TransactionClient;

const personRowSelect = {
  id: true,
  kind: true,
  name: true,
  phone: true,
  email: true,
  idType: true,
  nationalId: true,
  passportNumber: true,
} satisfies Prisma.PersonSelect;

type PersonRecord = Prisma.PersonGetPayload<{ select: typeof personRowSelect }>;

async function withLoginFlags(db: Db, companyId: string, rows: PersonRecord[]): Promise<PersonRow[]> {
  const links = await readLoginLinks(db, companyId, rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, hasLogin: !!links.get(r.id) }));
}

/** The live Persons a Company admin may pick: not deleted, and not the Company's own Person. */
const pickable = (companyId: string): Prisma.PersonWhereInput => ({ companyId, isDeleted: false, isCompanySelf: false });

/** Search by name, phone, ID or passport number, or email (case-insensitive, contains). No text: the first by name. */
export async function queryPersons(db: Db, input: { companyId: string; q: string; kind?: PersonKind | null; take: number }): Promise<PersonRow[]> {
  const text = { contains: input.q, mode: "insensitive" as const };
  const where: Prisma.PersonWhereInput = {
    ...pickable(input.companyId),
    ...(input.kind ? { kind: input.kind } : {}),
    ...(input.q ? { OR: [{ name: text }, { phone: text }, { nationalId: text }, { passportNumber: text }, { email: text }] } : {}),
  };
  const rows = await db.person.findMany({ where, select: personRowSelect, orderBy: [{ name: "asc" }, { id: "asc" }], take: input.take });
  return withLoginFlags(db, input.companyId, rows);
}

/** One pickable Person of the Company, or null. */
export async function queryPickablePerson(db: Db, companyId: string, personId: string): Promise<PersonRow | null> {
  const row = await db.person.findFirst({ where: { id: personId, ...pickable(companyId) }, select: personRowSelect });
  if (!row) return null;
  return (await withLoginFlags(db, companyId, [row]))[0];
}

/** Records the Person with no login, writing only the details given. Returns its id. */
export async function insertRecordedPerson(db: Db, input: { companyId: string; kind: PersonKind; details: Partial<Record<keyof RecordedIdentity, string>> }): Promise<string> {
  return createPerson(db, { companyId: input.companyId, kind: input.kind, origin: "RECORDED", identity: input.details as PersonIdentity });
}

/** Likely duplicates in the Company (R10-B10 (a)): the same phone, or the same ID or passport number. */
export async function queryLikelyDuplicates(db: Db, companyId: string, identity: RecordedIdentity, exceptId: string): Promise<PossibleDuplicate[]> {
  const or: Prisma.PersonWhereInput[] = [];
  if (identity.phone) or.push({ phone: identity.phone });
  if (identity.nationalId) or.push({ nationalId: identity.nationalId });
  if (identity.passportNumber) or.push({ passportNumber: identity.passportNumber });
  if (!or.length) return [];
  return db.person.findMany({
    where: { ...pickable(companyId), id: { not: exceptId }, OR: or },
    select: { id: true, name: true, phone: true, nationalId: true, passportNumber: true },
    orderBy: { id: "asc" },
    take: 10,
  });
}
