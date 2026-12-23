import type { Prisma } from "@prisma/client";
import type { PersonIdentity } from "@/business/core/person.service";
import {
  assertCompanyAdmin,
  givenDetails,
  personNotFound,
  recordedIdentity,
  searchTake,
  type DirectoryActor,
  type PersonKind,
  type PersonRow,
} from "@/business/core/person/domain/person";
import { insertRecordedPerson, queryLikelyDuplicates, queryPersons, queryPickablePerson } from "@/business/core/person/infrastructure/person-directory.queries";

/**
 * The Company's Persons, searched and recorded directly (brief 15 B; round 10 R10-B slice 1, step 2;
 * answers R9-2 as (a): the offer form can name a buyer who is new to the Company).
 *
 * Issue #106: the HTTP routes are served by NestJS (src/business/core/person). This file stays as the
 * DB-PARAMETERISED entry - a job, an import or a test calls it with the client or transaction it holds - and
 * it holds no rule and no query of its own: the rules are the person module's domain
 * (src/business/core/person/domain/person.ts) and the queries its infrastructure (person-directory.queries.ts),
 * the same ones the NestJS services run. So nothing is written twice.
 *
 * - permission: only the Company's administrator (role ADMIN, same Company);
 * - R10-B11 default (a): the least a Person needs is a name plus at least one of phone or email;
 * - R10-B10 default (a): a likely duplicate (same phone, or same ID or passport number, in the Company)
 *   is reported back as a warning and never blocks.
 * A Person recorded here has no login (R10-B slice 1: "a Person can stand on its own").
 */

type Db = Prisma.TransactionClient;

export { PersonDirectoryRuleError, assertCompanyAdmin, PERSON_SEARCH_LIMIT } from "@/business/core/person/domain/person";
export type { DirectoryActor, PersonDirectoryCode, PersonRow } from "@/business/core/person/domain/person";

/** Search by name, phone, or ID or passport number (case-insensitive, contains). No text: the first by name. */
export async function searchPersons(
  db: Db,
  input: { companyId: string; actor: DirectoryActor; q?: string | null; kind?: PersonKind | null; limit?: number },
): Promise<PersonRow[]> {
  assertCompanyAdmin(input.actor, input.companyId);
  return queryPersons(db, { companyId: input.companyId, q: input.q?.trim() ?? "", kind: input.kind, take: searchTake(input.limit) });
}

export async function readPerson(db: Db, input: { companyId: string; actor: DirectoryActor; personId: string }): Promise<PersonRow> {
  assertCompanyAdmin(input.actor, input.companyId);
  const row = await queryPickablePerson(db, input.companyId, input.personId);
  if (!row) throw personNotFound();
  return row;
}

export type RecordPersonInput = {
  companyId: string;
  actor: DirectoryActor;
  kind?: PersonKind;
  identity: Pick<PersonIdentity, "name" | "title" | "gender" | "email" | "phone" | "idType" | "nationalId" | "passportNumber" | "nationality">;
};

/** Records an individual or an organisation Person with no login. Nothing else is written. */
export async function recordPerson(db: Db, input: RecordPersonInput) {
  assertCompanyAdmin(input.actor, input.companyId);
  const identity = recordedIdentity(input.identity);
  const personId = await insertRecordedPerson(db, { companyId: input.companyId, kind: input.kind ?? "INDIVIDUAL", details: givenDetails(identity) });
  const person = await readPerson(db, { companyId: input.companyId, actor: input.actor, personId });
  return { person, possibleDuplicates: await queryLikelyDuplicates(db, input.companyId, identity, personId) };
}
