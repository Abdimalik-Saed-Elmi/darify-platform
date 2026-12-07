import {
  PersonDirectoryRuleError,
  assertCompanyAdmin,
  givenDetails,
  personNotFound,
  recordedIdentity,
  type DirectoryActor,
  type PersonKind,
  type PersonRow,
  type PossibleDuplicate,
  type RecordedIdentity,
  type RecordedIdentityInput,
} from "../domain/person";

/**
 * RECORD A PERSON - the application service behind POST /persons (issue #106, P2-08).
 *
 * Extracted from the Express handler recordPersonHandler (person-directory.controller.ts, deleted with its
 * registration in the same PR) and the service it called, with their order kept: the Person is created, read
 * back, its likely duplicates found, THEN the audit row is written - with no transaction, so a failing audit
 * write leaves the Person and fails the call, which the write comparator pins (partial-failure-audit-write).
 *
 * THE RULES ARE CHECKED HERE AS WELL AS IN THE ROUTE. The HTTP route keeps its guard chain (authenticate,
 * writable Company, ADMIN) byte for byte; a job, an import or a webhook that calls this service passes none of
 * it, so the service asks again:
 *   - permission: the actor is this Company's administrator (domain assertCompanyAdmin, the ONE statement of
 *     the rule - person-directory.service.ts and the read services take it from the same place);
 *   - the Company is writable (the route's requireWritableCompany), through a port, because whether a
 *     Company is read-only is platform's to answer and core reads only kernel;
 *   - a name, and a phone or an email (R10-B11 (a)); a likely duplicate is a warning, never a refusal.
 * Ownership is never written here: a Person is identity; who owns what is Phase 3's (plan Q5).
 *
 * Ports, not imports: this file reaches no Prisma client, no audit writer and no platform code. Their
 * implementations live in ../infrastructure and are bound in ../person.module.ts.
 */

/** Who is asking, and the request facts the audit row records. */
export type PersonActor = DirectoryActor & { name?: string; email?: string };
export type PersonAuditContext = { companyId: string; actor: PersonActor; ipAddress?: string; userAgent?: string };

export interface PersonDirectory {
  /** Records the Person with no login, writing only the details given. Returns its id. */
  insert(input: { companyId: string; kind: PersonKind; details: Partial<Record<keyof RecordedIdentity, string>> }): Promise<string>;
  /** A live Person of the Company that is not the Company's own Person, or null. */
  findPickable(companyId: string, personId: string): Promise<PersonRow | null>;
  /** The Company's live Persons with the same phone, ID or passport number, by id, at most ten. */
  likelyDuplicates(companyId: string, identity: RecordedIdentity, exceptId: string): Promise<PossibleDuplicate[]>;
}
export interface PersonAuditTrail {
  personRecorded(person: PersonRow, possibleDuplicates: PossibleDuplicate[], ctx: PersonAuditContext): Promise<void>;
}
export interface PersonCompanyWritability {
  /** null when the Company may write; otherwise why it is read-only (COMPANY_DISABLED, MEMBERSHIP_EXPIRED, ...). */
  readOnlyReason(companyId: string): Promise<string | null>;
}

export const PERSON_DIRECTORY = Symbol("PERSON_DIRECTORY");
export const PERSON_AUDIT_TRAIL = Symbol("PERSON_AUDIT_TRAIL");
export const PERSON_COMPANY_WRITABILITY = Symbol("PERSON_COMPANY_WRITABILITY");
export const RECORD_PERSON = Symbol("RECORD_PERSON");

export type RecordPersonInput = {
  actor: PersonActor;
  companyId: string;
  kind?: PersonKind;
  identity: RecordedIdentityInput;
  ipAddress?: string;
  userAgent?: string;
};
export type RecordedPerson = { person: PersonRow; possibleDuplicates: PossibleDuplicate[] };

export class RecordPerson {
  constructor(
    private readonly persons: PersonDirectory,
    private readonly audit: PersonAuditTrail,
    private readonly companies: PersonCompanyWritability,
  ) {}

  async execute(input: RecordPersonInput): Promise<RecordedPerson> {
    assertCompanyAdmin(input.actor, input.companyId);
    const readOnly = await this.companies.readOnlyReason(input.companyId);
    if (readOnly) throw new PersonDirectoryRuleError("COMPANY_READ_ONLY", "Your company account is in read-only mode.", 403, readOnly);
    const identity = recordedIdentity(input.identity);
    const personId = await this.persons.insert({ companyId: input.companyId, kind: input.kind ?? "INDIVIDUAL", details: givenDetails(identity) });
    const person = await this.persons.findPickable(input.companyId, personId);
    if (!person) throw personNotFound();
    const possibleDuplicates = await this.persons.likelyDuplicates(input.companyId, identity, personId);
    await this.audit.personRecorded(person, possibleDuplicates, { companyId: input.companyId, actor: input.actor, ipAddress: input.ipAddress, userAgent: input.userAgent });
    return { person, possibleDuplicates };
  }
}
