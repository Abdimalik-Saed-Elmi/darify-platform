/**
 * THE PERSON, AS THE COMPANY'S DIRECTORY SEES IT (issue #106, P2-08: POST /persons and the Persons reads on NestJS).
 *
 * A Person is a real human or organisation known to one Company, recorded once within that Company
 * (CONTEXT.md; ADR-003, ADR-022). A User is only a login, linked from the Person (Person.userId), and the
 * directory says only WHETHER a Person has one (hasLogin), never which.
 *
 * This file is the domain layer of src/business/core/person: it imports nothing - no NestJS, no Prisma, no
 * Express, nothing HTTP (ADR-057's dependency rule, src/architecture/layer-rule.ts). The rules here were
 * person-directory.service.ts's (brief 15 B; round 10 R10-B slice 1); that file now takes them from here, so
 * a job, an import or the building owner field obeys the very same rule the route does - written once.
 */

export type PersonKind = "INDIVIDUAL" | "ORGANISATION";

export type PersonDirectoryCode = "NOT_COMPANY_ADMIN" | "PERSON_NOT_FOUND" | "PERSON_NEEDS_NAME" | "PERSON_NEEDS_CONTACT" | "COMPANY_READ_ONLY";

/** A refusal by rule, with the HTTP status a caller that speaks HTTP answers it with. */
export class PersonDirectoryRuleError extends Error {
  constructor(
    readonly code: PersonDirectoryCode,
    message: string,
    readonly statusCode = 400,
    readonly reason?: string,
  ) {
    super(message);
    this.name = "PersonDirectoryRuleError";
  }
}

/** Who is asking. The route is ADMIN-only; the services check again (jobs and imports bypass routes). */
export type DirectoryActor = { userId: string; role: string; companyId?: string | null };

/** THE PERMISSION, stated once: only the Company's administrator (role ADMIN, the same Company). */
export function assertCompanyAdmin(actor: DirectoryActor, companyId: string): void {
  if (actor.role !== "ADMIN" || !actor.companyId || actor.companyId !== companyId) {
    throw new PersonDirectoryRuleError("NOT_COMPANY_ADMIN", "Only the company's administrator can do this.", 403);
  }
}

/** A Person as the directory answers it. Key order is the wire's (ADR-018): the select's order, then hasLogin. */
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

/** A likely duplicate, as warnings.possibleDuplicates names it. */
export type PossibleDuplicate = { id: string; name: string | null; phone: string | null; nationalId: string | null; passportNumber: string | null };

/** The identity details a recorded Person may carry (ADR-026's "moves to Person", the ones the form sends). */
export type RecordedIdentityInput = {
  name?: string | null;
  title?: string | null;
  gender?: string | null;
  email?: string | null;
  phone?: string | null;
  idType?: string | null;
  nationalId?: string | null;
  passportNumber?: string | null;
  nationality?: string | null;
};
export type RecordedIdentity = { [K in keyof Required<RecordedIdentityInput>]: string | null };

export const PERSON_SEARCH_LIMIT = 20;
export const PERSON_SEARCH_LIMIT_MAX = 50;

/** How many a search answers: the limit asked for, else 20, within 1 to 50. */
export function searchTake(limit: number | undefined): number {
  return Math.min(Math.max(limit ?? PERSON_SEARCH_LIMIT, 1), PERSON_SEARCH_LIMIT_MAX);
}

const blankToNull = (v: string | null | undefined): string | null => {
  const s = typeof v === "string" ? v.trim() : "";
  return s ? s : null;
};

/**
 * The identity as recorded, and the two rules it must meet:
 * - R10-B11 default (a): the least a Person needs is a name plus at least one of phone or email;
 * - every detail is trimmed, and a blank one is no detail at all.
 */
export function recordedIdentity(input: RecordedIdentityInput): RecordedIdentity {
  const identity: RecordedIdentity = {
    name: blankToNull(input.name),
    title: blankToNull(input.title),
    gender: blankToNull(input.gender),
    email: blankToNull(input.email),
    phone: blankToNull(input.phone),
    idType: blankToNull(input.idType),
    nationalId: blankToNull(input.nationalId),
    passportNumber: blankToNull(input.passportNumber),
    nationality: blankToNull(input.nationality),
  };
  if (!identity.name) throw new PersonDirectoryRuleError("PERSON_NEEDS_NAME", "A person needs a name.");
  if (!identity.phone && !identity.email) {
    throw new PersonDirectoryRuleError("PERSON_NEEDS_CONTACT", "A person needs a phone number or an email address, so that they can be reached.");
  }
  return identity;
}

/** Only the details actually given are written: a null is left out, never stored as an explicit null. */
export function givenDetails(identity: RecordedIdentity): Partial<Record<keyof RecordedIdentity, string>> {
  return Object.fromEntries(Object.entries(identity).filter(([, v]) => v !== null)) as Partial<Record<keyof RecordedIdentity, string>>;
}

/** The refusal for an id that is not a pickable Person of the Company, in the service's words. */
export const personNotFound = (): PersonDirectoryRuleError => new PersonDirectoryRuleError("PERSON_NOT_FOUND", "No person with that id in this company.", 404);
