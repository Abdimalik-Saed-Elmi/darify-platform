import { UnitTypeRuleError, unitTypeNotFound, type UnitTypeRecord } from "../domain/unit-type";
import { assertMayUseUnitTypes, type UnitTypeActor } from "./unit-type-access";
import type { UnitTypeRepository } from "./unit-type-ports";

/**
 * READ A COMPANY'S UNIT TYPES - the application services behind GET /unit-types and GET
 * /unit-types/:unitTypeId (issue #105), on both mounts.
 *
 * Extracted from the Express handlers listCompanyUnitTypes and getCompanyUnitTypeById
 * (UnitTypeCompanyController.ts, deleted with their registrations in the same PR): the Company's live rows only,
 * a list optionally of active or inactive rows, searched in the name case-insensitively, ordered by name and
 * paged (page 1 and 50 a page by default).
 *
 * PERMISSION IS CHECKED HERE AS WELL AS IN THE ROUTE: an export, a scheduled report or a job reads through these
 * with no guard chain in front. A read needs the Company's ADMIN, or one of its MANAGERs with a Building in scope
 * - and NOT a writable Company: requireWritableCompany lets every GET through.
 */

export const LIST_UNIT_TYPES = Symbol("LIST_UNIT_TYPES");
export const GET_UNIT_TYPE = Symbol("GET_UNIT_TYPE");

/** The list query schema's bounds (unitTypeListQuerySchema), stated once more for callers without it. */
export const UNIT_TYPE_PAGE_DEFAULT = 50;
export const UNIT_TYPE_PAGE_MAX = 100;

export type ListUnitTypesInput = { actor: UnitTypeActor; companyId: string; isActive?: boolean; search?: string; page?: number; limit?: number };

export class ListUnitTypes {
  constructor(private readonly unitTypes: UnitTypeRepository) {}

  async execute(input: ListUnitTypesInput): Promise<UnitTypeRecord[]> {
    assertMayUseUnitTypes(input.actor, input.companyId, "read");
    const page = input.page ?? 1;
    const limit = input.limit ?? UNIT_TYPE_PAGE_DEFAULT;
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > UNIT_TYPE_PAGE_MAX) {
      throw new UnitTypeRuleError("BAD_PAGE", `page is a whole number from 1; limit a whole number from 1 to ${UNIT_TYPE_PAGE_MAX}.`);
    }
    return this.unitTypes.list({ companyId: input.companyId, isActive: input.isActive, search: input.search, skip: (page - 1) * limit, take: limit });
  }
}

export type GetUnitTypeInput = { actor: UnitTypeActor; companyId: string; unitTypeId: string };

export class GetUnitType {
  constructor(private readonly unitTypes: UnitTypeRepository) {}

  async execute(input: GetUnitTypeInput): Promise<UnitTypeRecord> {
    assertMayUseUnitTypes(input.actor, input.companyId, "read");
    const unitType = await this.unitTypes.findLive(input.companyId, input.unitTypeId);
    if (!unitType) throw unitTypeNotFound();
    return unitType;
  }
}
