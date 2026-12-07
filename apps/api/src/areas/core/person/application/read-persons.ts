import { assertCompanyAdmin, personNotFound, searchTake, type DirectoryActor, type PersonKind, type PersonRow } from "../domain/person";

/**
 * READ THE COMPANY'S PERSONS - the application services behind GET /persons and GET /persons/:personId
 * (issue #106, P2-08), on the admin mount (the only one that has /persons).
 *
 * Extracted from the Express handlers searchPersonsHandler and getPersonHandler (person-directory.controller.ts,
 * deleted with their registrations in the same PR) and the service they called: the Company's live Persons that
 * are not its own Person, searched case-insensitively in name, phone, ID or passport number and email, ordered by
 * name then id, at most 20 unless asked (1 to 50); each says whether it holds a login, never which.
 *
 * PERMISSION IS CHECKED HERE AS WELL AS IN THE ROUTE: an export, a scheduled report or a job reads through these
 * with no guard chain in front. A read needs the Company's administrator (domain assertCompanyAdmin, the one
 * statement of the rule) - and NOT a writable Company: requireWritableCompany lets every GET through, so a
 * read-only Company still reads its Persons.
 */

export interface PersonReader {
  search(query: { companyId: string; q: string; kind?: PersonKind | null; take: number }): Promise<PersonRow[]>;
  /** A live Person of the Company that is not the Company's own Person, or null. */
  findPickable(companyId: string, personId: string): Promise<PersonRow | null>;
}

export const PERSON_READER = Symbol("PERSON_READER");
export const SEARCH_PERSONS = Symbol("SEARCH_PERSONS");
export const GET_PERSON = Symbol("GET_PERSON");

export type SearchPersonsInput = { actor: DirectoryActor; companyId: string; q?: string | null; kind?: PersonKind | null; limit?: number };

export class SearchPersons {
  constructor(private readonly persons: PersonReader) {}

  async execute(input: SearchPersonsInput): Promise<PersonRow[]> {
    assertCompanyAdmin(input.actor, input.companyId);
    return this.persons.search({ companyId: input.companyId, q: input.q?.trim() ?? "", kind: input.kind, take: searchTake(input.limit) });
  }
}

export type GetPersonInput = { actor: DirectoryActor; companyId: string; personId: string };

export class GetPerson {
  constructor(private readonly persons: PersonReader) {}

  async execute(input: GetPersonInput): Promise<PersonRow> {
    assertCompanyAdmin(input.actor, input.companyId);
    const person = await this.persons.findPickable(input.companyId, input.personId);
    if (!person) throw personNotFound();
    return person;
  }
}
