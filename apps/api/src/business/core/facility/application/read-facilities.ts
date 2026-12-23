import { FacilityRuleError, facilityNotFound, type FacilityRecord } from "../domain/facility";
import type { FacilityActor } from "./create-facility";
import { assertMayUseFacilities } from "./facility-access";

/**
 * READ A COMPANY'S FACILITIES - the application services behind GET /facilities and
 * GET /facilities/:facilityId (issue #104), on both mounts.
 *
 * Extracted from the Express handlers listCompanyFacilities and getCompanyFacilityById
 * (FacilityCompanyController.ts, deleted with their registrations in the same PR): the Company's live
 * rows only, a list ordered by name and paged (page 1 and 50 a page by default), searched in name and
 * description, case-insensitively.
 *
 * PERMISSION IS CHECKED HERE AS WELL AS IN THE ROUTE: an export, a scheduled report or a job reads through
 * these with no guard chain in front. A read needs the Company's ADMIN, or one of its MANAGERs with a
 * Building in scope - and NOT a writable Company: requireWritableCompany lets every GET through, so a
 * read-only Company still reads its facilities.
 */

export interface FacilityReader {
  list(query: { companyId: string; search?: string; skip: number; take: number }): Promise<FacilityRecord[]>;
  /** The Company's LIVE Facility with this id (isDeleted false), or null. */
  findLive(companyId: string, facilityId: string): Promise<FacilityRecord | null>;
}

export const FACILITY_READER = Symbol("FACILITY_READER");
export const LIST_FACILITIES = Symbol("LIST_FACILITIES");
export const GET_FACILITY = Symbol("GET_FACILITY");

/** The list query schema's bounds (facilityListQuerySchema), stated once more for callers without it. */
export const FACILITY_PAGE_DEFAULT = 50;
export const FACILITY_PAGE_MAX = 100;

export type ListFacilitiesInput = { actor: FacilityActor; companyId: string; search?: string; page?: number; limit?: number };

export class ListFacilities {
  constructor(private readonly facilities: FacilityReader) {}

  async execute(input: ListFacilitiesInput): Promise<FacilityRecord[]> {
    assertMayUseFacilities(input.actor, input.companyId, "read");
    const page = input.page ?? 1;
    const limit = input.limit ?? FACILITY_PAGE_DEFAULT;
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > FACILITY_PAGE_MAX) {
      throw new FacilityRuleError("BAD_PAGE", `page is a whole number from 1; limit a whole number from 1 to ${FACILITY_PAGE_MAX}.`);
    }
    return this.facilities.list({ companyId: input.companyId, search: input.search, skip: (page - 1) * limit, take: limit });
  }
}

export type GetFacilityInput = { actor: FacilityActor; companyId: string; facilityId: string };

export class GetFacility {
  constructor(private readonly facilities: FacilityReader) {}

  async execute(input: GetFacilityInput): Promise<FacilityRecord> {
    assertMayUseFacilities(input.actor, input.companyId, "read");
    const facility = await this.facilities.findLive(input.companyId, input.facilityId);
    if (!facility) throw facilityNotFound();
    return facility;
  }
}
