import type { PersonKind, Prisma } from "@prisma/client";
import { createPerson, readLoginLinks, type PersonIdentity } from "@/areas/core/person.service";

/**
 * The Company's Persons, searched and recorded directly (brief 15 B; round 10 R10-B slice 1, step 2;
 * answers R9-2 as (a): the offer form can name a buyer who is new to the Company).
 *
 * Core: imports nothing from a module or from platform, and reads no login (the link is read through
 * person.service's readLoginLinks, the one reader). Every read and write is scoped by an explicit
 * `companyId` in the `where` (ADR-022: a Person belongs to one Company; there is no automatic
 * tenancy scoping, round 10 B.md §5).
 *
 * The rules live here, not only in the route, so an import or a job obeys them too:
 * - permission: only the Company's administrator (role ADMIN, same Company);
 * - R10-B11 default (a): the least a Person needs is a name plus at least one of phone or email;
 * - R10-B10 default (a): a likely duplicate (same phone, or same ID or passport number, in the Company)
 *   is reported back as a warning and never blocks.
 * A Person recorded here has no login (R10-B slice 1: "a Person can stand on its own").
 */

type Db = Prisma.TransactionClient;

export type PersonDirectoryCode = "NOT_COMPANY_ADMIN" | "PERSON_NOT_FOUND" | "PERSON_NEEDS_NAME" | "PERSON_NEEDS_CONTACT";

export class PersonDirectoryRuleError extends Error {
  constructor(
    readonly code: PersonDirectoryCode,
    message: string,
    readonly statusCode = 400,
  ) {
    super(message);
    this.name = "PersonDirectoryRuleError";
  }
}

/** Who is asking. The route is ADMIN-only; the service checks again (jobs and imports bypass routes). */
export type DirectoryActor = { userId: string; role: string; companyId?: string | null };

export function assertCompanyAdmin(actor: DirectoryActor, companyId: string): void {
  if (actor.role !== "ADMIN" || !actor.companyId || actor.companyId !== companyId) {
    throw new PersonDirectoryRuleError("NOT_COMPANY_ADMIN", "Only the company's administrator can do this.", 403);
  }
}

export type PersonRow = {
  id: string;
  kind: PersonKind;
  name: string | null;
  phone: string | null;
  email: string | null;
  idType: string | null;
  nationalId: string | null;
  passportNumber: string | null;
  /** Whether the Person holds a login today (Person.userId). The login itself is not exposed. */
  hasLogin: boolean;
};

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

export const PERSON_SEARCH_LIMIT = 20;

/** Search by name, phone, or ID or passport number (case-insensitive, contains). No text: the first by name. */
export async function searchPersons(
  db: Db,
  input: { companyId: string; actor: DirectoryActor; q?: string | null; kind?: PersonKind | null; limit?: number },
): Promise<PersonRow[]> {
  assertCompanyAdmin(input.actor, input.companyId);
  const q = input.q?.trim() ?? "";
  const contains = (field: "name" | "phone" | "nationalId" | "passportNumber" | "email") => ({ [field]: { contains: q, mode: "insensitive" as const } });
  const where: Prisma.PersonWhereInput = {
    ...pickable(input.companyId),
    ...(input.kind ? { kind: input.kind } : {}),
    ...(q ? { OR: [contains("name"), contains("phone"), contains("nationalId"), contains("passportNumber"), contains("email")] } : {}),
  };
  const take = Math.min(Math.max(input.limit ?? PERSON_SEARCH_LIMIT, 1), 50);
  const rows = await db.person.findMany({ where, select: personRowSelect, orderBy: [{ name: "asc" }, { id: "asc" }], take });
  return withLoginFlags(db, input.companyId, rows);
}

export async function readPerson(db: Db, input: { companyId: string; actor: DirectoryActor; personId: string }): Promise<PersonRow> {
  assertCompanyAdmin(input.actor, input.companyId);
  const row = await db.person.findFirst({ where: { id: input.personId, ...pickable(input.companyId) }, select: personRowSelect });
  if (!row) throw new PersonDirectoryRuleError("PERSON_NOT_FOUND", "No person with that id in this company.", 404);
  return (await withLoginFlags(db, input.companyId, [row]))[0];
}

export type RecordPersonInput = {
  companyId: string;
  actor: DirectoryActor;
  kind?: PersonKind;
  identity: Pick<PersonIdentity, "name" | "title" | "gender" | "email" | "phone" | "idType" | "nationalId" | "passportNumber" | "nationality">;
};

const blankToNull = (v: string | null | undefined) => {
  const s = typeof v === "string" ? v.trim() : "";
  return s ? s : null;
};

/** Likely duplicates in the Company (R10-B10 (a)): the same phone, or the same ID or passport number. */
async function likelyDuplicates(db: Db, companyId: string, identity: RecordPersonInput["identity"], exceptId: string) {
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

/** Records an individual or an organisation Person with no login. Nothing else is written. */
export async function recordPerson(db: Db, input: RecordPersonInput) {
  assertCompanyAdmin(input.actor, input.companyId);
  const identity = {
    name: blankToNull(input.identity.name),
    title: blankToNull(input.identity.title),
    gender: blankToNull(input.identity.gender),
    email: blankToNull(input.identity.email),
    phone: blankToNull(input.identity.phone),
    idType: blankToNull(input.identity.idType),
    nationalId: blankToNull(input.identity.nationalId),
    passportNumber: blankToNull(input.identity.passportNumber),
    nationality: blankToNull(input.identity.nationality),
  };
  if (!identity.name) throw new PersonDirectoryRuleError("PERSON_NEEDS_NAME", "A person needs a name.");
  if (!identity.phone && !identity.email) {
    throw new PersonDirectoryRuleError("PERSON_NEEDS_CONTACT", "A person needs a phone number or an email address, so that they can be reached.");
  }
  // Only the details actually given are written (the identity helper drops undefined keys).
  const given = Object.fromEntries(Object.entries(identity).filter(([, v]) => v !== null)) as PersonIdentity;
  const personId = await createPerson(db, { companyId: input.companyId, kind: input.kind ?? "INDIVIDUAL", origin: "RECORDED", identity: given });
  const person = await readPerson(db, { companyId: input.companyId, actor: input.actor, personId });
  return { person, possibleDuplicates: await likelyDuplicates(db, input.companyId, identity, personId) };
}
