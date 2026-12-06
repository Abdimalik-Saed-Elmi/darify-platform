import { FacilityRuleError, facilityDescription, facilityName, type FacilityRecord, type NewFacility } from "../domain/facility";
import { assertMayCreateFacility, type CompanyWritability, type FacilityActor, type FacilityAuditTrail, type FacilityRepository } from "./create-facility";

export const BULK_CREATE_FACILITIES = Symbol("BULK_CREATE_FACILITIES");

/**
 * BULK-CREATE FACILITIES - the application service behind POST /facilities/bulk (issue #104).
 *
 * Extracted from the Express handler createCompanyFacilitiesBulk (FacilityCompanyController.ts, deleted
 * with its registration in the same PR), with its order kept: every row is created in ONE transaction
 * (all or none), THEN one audit row records the batch, outside it - a failing audit write leaves the rows
 * and fails the call, which the write comparator pins (scenario partial-failure-audit-write).
 *
 * THE RULES ARE CHECKED HERE AS WELL AS IN THE ROUTE, as CreateFacility checks them (#103): the same
 * permission (the Company's ADMIN, or one of its MANAGERs with a Building in scope) and the Company's
 * writability through the same port; then the batch: 1 to 50 items (the request schema's bounds), every
 * name present after trimming and at most 200 characters (#117), so one bad name refuses the batch before
 * anything is written. On the HTTP path the guards and the request schema have refused all of these
 * first, so the service's own refusals never decide an HTTP answer there.
 */

/** The request schema's bound (facilityBulkCreateSchema: items .min(1).max(50)), stated once more here. */
export const FACILITY_BULK_MAX = 50;

export type BulkCreateFacilitiesInput = {
  actor: FacilityActor;
  companyId: string;
  items: Array<{ name: string; description?: string | null }>;
  ipAddress?: string;
  userAgent?: string;
};

export class BulkCreateFacilities {
  constructor(
    private readonly facilities: FacilityRepository,
    private readonly audit: FacilityAuditTrail,
    private readonly companies: CompanyWritability,
  ) {}

  async execute(input: BulkCreateFacilitiesInput): Promise<FacilityRecord[]> {
    assertMayCreateFacility(input.actor, input.companyId);
    const readOnly = await this.companies.readOnlyReason(input.companyId);
    if (readOnly) throw new FacilityRuleError("COMPANY_READ_ONLY", "Your company account is in read-only mode.", 403, readOnly);
    if (input.items.length < 1 || input.items.length > FACILITY_BULK_MAX) {
      throw new FacilityRuleError("BATCH_SIZE", `A batch holds between 1 and ${FACILITY_BULK_MAX} facilities.`);
    }
    const rows: NewFacility[] = input.items.map((item) => ({
      companyId: input.companyId,
      name: facilityName(item.name),
      description: facilityDescription(item.description),
    }));
    const created = await this.facilities.createMany(rows);
    await this.audit.facilitiesBulkCreated(created, { companyId: input.companyId, actor: input.actor, ipAddress: input.ipAddress, userAgent: input.userAgent });
    return created;
  }
}
