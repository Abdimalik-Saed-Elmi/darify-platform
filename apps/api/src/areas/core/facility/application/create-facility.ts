import { FacilityRuleError, facilityDescription, facilityName, type FacilityRecord, type NewFacility } from "../domain/facility";

/**
 * CREATE A FACILITY - the application service behind POST /facilities (issue #103).
 *
 * Extracted from the Express handler createCompanyFacility (FacilityCompanyController.ts, deleted with
 * its registration in the same PR), with its order kept: the row is created, THEN the audit row is
 * written, with no transaction - a failing audit write leaves the row and fails the call, which the
 * write comparator pins (scenario partial-failure-audit-write).
 *
 * THE RULES ARE CHECKED HERE AS WELL AS IN THE ROUTE. The HTTP route keeps its guard chain
 * (authenticate, writable Company, role, manager scope), byte for byte; a job, an import or a webhook
 * that calls this service passes none of it, so the service asks again:
 *   - permission: the actor belongs to this Company and is its ADMIN, or one of its MANAGERs with at
 *     least one Building in scope (the route's requireManagerScope);
 *   - the Company is writable (the route's requireWritableCompany), through a port, because whether a
 *     Company is read-only is platform's to answer and core reads only kernel;
 *   - the name: present after trimming, at most 200 characters (#117).
 * On the HTTP path the guards and the request schema have already refused all of these, so the
 * service's own refusals never decide an HTTP answer there.
 *
 * Ports, not imports: this file reaches no Prisma client, no audit writer and no platform code. Their
 * implementations live in ../infrastructure and are bound in ../facility.module.ts.
 */

/** Who is asking, and the request facts the audit row records. */
export type FacilityActor = {
  userId: string;
  role: string;
  companyId: string | null;
  /** A manager's Buildings in scope (the route's requireManagerScope); absent for anyone else. */
  managerBuildingIds?: string[];
  name?: string;
  email?: string;
};
export type AuditContext = { companyId: string; actor: FacilityActor; ipAddress?: string; userAgent?: string };

export interface FacilityRepository {
  /** Creates the row. A name already used in the Company throws FacilityRuleError DUPLICATE_NAME (409). */
  create(input: NewFacility): Promise<FacilityRecord>;
  /**
   * Creates the rows in ONE transaction, in order (#104): all or none. A name already used in the Company,
   * or used twice in the batch, throws FacilityRuleError DUPLICATE_NAME (409) and nothing is written.
   */
  createMany(inputs: NewFacility[]): Promise<FacilityRecord[]>;
}
export interface FacilityAuditTrail {
  facilityCreated(facility: FacilityRecord, ctx: AuditContext): Promise<void>;
  /** ONE audit row for a whole batch (#104), as the Express handler wrote it. */
  facilitiesBulkCreated(facilities: FacilityRecord[], ctx: AuditContext): Promise<void>;
}
export interface CompanyWritability {
  /** null when the Company may write; otherwise why it is read-only (COMPANY_DISABLED, MEMBERSHIP_EXPIRED, ...). */
  readOnlyReason(companyId: string): Promise<string | null>;
}

export const FACILITY_REPOSITORY = Symbol("FACILITY_REPOSITORY");
export const FACILITY_AUDIT_TRAIL = Symbol("FACILITY_AUDIT_TRAIL");
export const COMPANY_WRITABILITY = Symbol("COMPANY_WRITABILITY");
export const CREATE_FACILITY = Symbol("CREATE_FACILITY");
export const BULK_CREATE_FACILITIES = Symbol("BULK_CREATE_FACILITIES");

const CREATORS = new Set(["ADMIN", "MANAGER"]);

export function assertMayCreateFacility(actor: FacilityActor, companyId: string): void {
  const sameCompany = Boolean(actor.companyId) && actor.companyId === companyId;
  const inScope = actor.role !== "MANAGER" || (actor.managerBuildingIds?.length ?? 0) > 0;
  if (!sameCompany || !CREATORS.has(actor.role) || !inScope) {
    throw new FacilityRuleError("NOT_PERMITTED", "Only the company's administrator, or a manager with a building, can create a facility.", 403);
  }
}

export type CreateFacilityInput = {
  actor: FacilityActor;
  companyId: string;
  name: string;
  description?: string | null;
  ipAddress?: string;
  userAgent?: string;
};

export class CreateFacility {
  constructor(
    private readonly facilities: FacilityRepository,
    private readonly audit: FacilityAuditTrail,
    private readonly companies: CompanyWritability,
  ) {}

  async execute(input: CreateFacilityInput): Promise<FacilityRecord> {
    assertMayCreateFacility(input.actor, input.companyId);
    const readOnly = await this.companies.readOnlyReason(input.companyId);
    if (readOnly) throw new FacilityRuleError("COMPANY_READ_ONLY", "Your company account is in read-only mode.", 403, readOnly);
    const facility = await this.facilities.create({
      companyId: input.companyId,
      name: facilityName(input.name),
      description: facilityDescription(input.description),
    });
    await this.audit.facilityCreated(facility, { companyId: input.companyId, actor: input.actor, ipAddress: input.ipAddress, userAgent: input.userAgent });
    return facility;
  }
}
