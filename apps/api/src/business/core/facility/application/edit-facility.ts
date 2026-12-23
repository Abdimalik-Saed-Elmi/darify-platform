import {
  FacilityRuleError,
  facilityDescription,
  facilityName,
  facilityNotFound,
  type FacilityPatch,
  type FacilityRecord,
} from "../domain/facility";
import type { AuditContext, CompanyWritability, FacilityActor } from "./create-facility";
import { assertMayUseFacilities } from "./facility-access";

export type { FacilityPatch } from "../domain/facility";

/**
 * EDIT AND DELETE A FACILITY - the application services behind PUT and DELETE /facilities/:facilityId
 * (issue #104), on both mounts.
 *
 * Extracted from the Express handlers updateCompanyFacility and deleteCompanyFacility
 * (FacilityCompanyController.ts, deleted with their registrations in the same PR), with their order kept:
 * the live row is looked up in the Company (404 when there is none), changed, THEN the audit row is
 * written with no transaction - a failing audit write leaves the change and fails the call, which the
 * write comparator pins (partial-failure-audit-write).
 *
 * NOTHING IS HARD-DELETED: delete sets isDeleted, as the Express handler did, and every read and edit
 * looks only at live rows.
 *
 * THE RULES ARE CHECKED HERE AS WELL AS IN THE ROUTE (as CreateFacility, #103): permission (the Company's
 * ADMIN, or one of its MANAGERs with a Building in scope), the Company's writability through the same port,
 * and on edit the request schema's own rules once more - at least one field, the name present after
 * trimming and at most 200 characters (#117), a blank description not written. On the HTTP path the guards
 * and the schema have refused all of these first, so these refusals never decide an HTTP answer there.
 */

export interface FacilityEditor {
  /** The Company's LIVE Facility with this id (isDeleted false), or null. */
  findLive(companyId: string, facilityId: string): Promise<FacilityRecord | null>;
  /** Writes exactly the patch's keys. A name already used in the Company throws DUPLICATE_NAME (409). */
  update(facilityId: string, patch: FacilityPatch): Promise<FacilityRecord>;
  /** Sets isDeleted. Nothing is removed. */
  softDelete(facilityId: string): Promise<void>;
}
export interface FacilityEditAuditTrail {
  facilityUpdated(before: FacilityRecord, after: FacilityRecord, facilityId: string, ctx: AuditContext): Promise<void>;
  facilityDeleted(before: FacilityRecord, facilityId: string, ctx: AuditContext): Promise<void>;
}

export const FACILITY_EDITOR = Symbol("FACILITY_EDITOR");
export const FACILITY_EDIT_AUDIT_TRAIL = Symbol("FACILITY_EDIT_AUDIT_TRAIL");
export const UPDATE_FACILITY = Symbol("UPDATE_FACILITY");
export const DELETE_FACILITY = Symbol("DELETE_FACILITY");

type Request = { actor: FacilityActor; companyId: string; facilityId: string; ipAddress?: string; userAgent?: string };
export type UpdateFacilityInput = Request & { patch: { name?: string; description?: string | null; isActive?: boolean } };
export type DeleteFacilityInput = Request;

async function assertWritable(companies: CompanyWritability, companyId: string): Promise<void> {
  const readOnly = await companies.readOnlyReason(companyId);
  if (readOnly) throw new FacilityRuleError("COMPANY_READ_ONLY", "Your company account is in read-only mode.", 403, readOnly);
}

/** The request schema's rules for an edit (facilityUpdateSchema), stated once more for callers without it. */
function patchOf(raw: UpdateFacilityInput["patch"]): FacilityPatch {
  if (!["name", "description", "isActive"].some((k) => k in raw)) throw new FacilityRuleError("EMPTY_PATCH", "At least one field is required");
  const patch: FacilityPatch = {};
  if (raw.name !== undefined) patch.name = facilityName(raw.name);
  const description = facilityDescription(raw.description);
  if (description !== null) patch.description = description;
  if (raw.isActive !== undefined) patch.isActive = raw.isActive;
  return patch;
}

export class UpdateFacility {
  constructor(
    private readonly facilities: FacilityEditor,
    private readonly audit: FacilityEditAuditTrail,
    private readonly companies: CompanyWritability,
  ) {}

  async execute(input: UpdateFacilityInput): Promise<FacilityRecord> {
    assertMayUseFacilities(input.actor, input.companyId, "edit");
    const patch = patchOf(input.patch);
    await assertWritable(this.companies, input.companyId);
    const before = await this.facilities.findLive(input.companyId, input.facilityId);
    if (!before) throw facilityNotFound();
    const after = await this.facilities.update(input.facilityId, patch);
    await this.audit.facilityUpdated(before, after, input.facilityId, { companyId: input.companyId, actor: input.actor, ipAddress: input.ipAddress, userAgent: input.userAgent });
    return after;
  }
}

export class DeleteFacility {
  constructor(
    private readonly facilities: FacilityEditor,
    private readonly audit: FacilityEditAuditTrail,
    private readonly companies: CompanyWritability,
  ) {}

  async execute(input: DeleteFacilityInput): Promise<void> {
    assertMayUseFacilities(input.actor, input.companyId, "delete");
    await assertWritable(this.companies, input.companyId);
    const before = await this.facilities.findLive(input.companyId, input.facilityId);
    if (!before) throw facilityNotFound();
    await this.facilities.softDelete(input.facilityId);
    await this.audit.facilityDeleted(before, input.facilityId, { companyId: input.companyId, actor: input.actor, ipAddress: input.ipAddress, userAgent: input.userAgent });
  }
}
