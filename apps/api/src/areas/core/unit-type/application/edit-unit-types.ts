import { unitTypeNotFound, unitTypePatch, type UnitTypePatch, type UnitTypeRecord } from "../domain/unit-type";
import { assertMayUseUnitTypes, assertWritable, type CompanyWritability, type UnitTypeActor } from "./unit-type-access";
import type { UnitTypeAuditTrail, UnitTypeRepository } from "./unit-type-ports";

/**
 * EDIT AND DELETE A UNIT TYPE - the application services behind PUT and DELETE /unit-types/:unitTypeId
 * (issue #105), on both mounts.
 *
 * Extracted from the Express handlers updateCompanyUnitType and deleteCompanyUnitType
 * (UnitTypeCompanyController.ts, deleted with their registrations in the same PR), with their order kept: the
 * live row is looked up in the Company (404 when there is none), changed, THEN the audit row is written with no
 * transaction - a failing audit write leaves the change and fails the call (partial-failure-audit-write).
 *
 * THE MONEY TERM. An edit of serviceChargeRate changes the Management Charge every Unit of the type without an
 * override resolves to from then on (services/service-charge-rate.service.ts); the value is written exactly as
 * given - null clears it - with no rounding (no money behaviour moves, #105).
 *
 * NOTHING IS HARD-DELETED: delete sets isDeleted true and isActive false, as the Express handler did. A deleted
 * type keeps its rate, and resolveServiceChargeRate still reads it for its Units (finding T4, reproduced and
 * not fixed here).
 *
 * THE RULES ARE CHECKED HERE AS WELL AS IN THE ROUTE: permission, the Company's writability through a port, and
 * on edit the update schema's own rules once more. On the HTTP path the guards and the schema refuse first.
 */

export const UPDATE_UNIT_TYPE = Symbol("UPDATE_UNIT_TYPE");
export const DELETE_UNIT_TYPE = Symbol("DELETE_UNIT_TYPE");

type Request = { actor: UnitTypeActor; companyId: string; unitTypeId: string; ipAddress?: string; userAgent?: string };
export type UpdateUnitTypeInput = Request & { patch: UnitTypePatch };
export type DeleteUnitTypeInput = Request;

export class UpdateUnitType {
  constructor(
    private readonly unitTypes: UnitTypeRepository,
    private readonly audit: UnitTypeAuditTrail,
    private readonly companies: CompanyWritability,
  ) {}

  async execute(input: UpdateUnitTypeInput): Promise<UnitTypeRecord> {
    assertMayUseUnitTypes(input.actor, input.companyId, "edit");
    const patch = unitTypePatch(input.patch);
    await assertWritable(this.companies, input.companyId);
    const before = await this.unitTypes.findLive(input.companyId, input.unitTypeId);
    if (!before) throw unitTypeNotFound();
    const after = await this.unitTypes.update(input.unitTypeId, patch);
    await this.audit.unitTypeUpdated(before, after, input.unitTypeId, { companyId: input.companyId, actor: input.actor, ipAddress: input.ipAddress, userAgent: input.userAgent });
    return after;
  }
}

export class DeleteUnitType {
  constructor(
    private readonly unitTypes: UnitTypeRepository,
    private readonly audit: UnitTypeAuditTrail,
    private readonly companies: CompanyWritability,
  ) {}

  async execute(input: DeleteUnitTypeInput): Promise<void> {
    assertMayUseUnitTypes(input.actor, input.companyId, "delete");
    await assertWritable(this.companies, input.companyId);
    const before = await this.unitTypes.findLive(input.companyId, input.unitTypeId);
    if (!before) throw unitTypeNotFound();
    await this.unitTypes.softDelete(input.unitTypeId);
    await this.audit.unitTypeDeleted(before, input.unitTypeId, { companyId: input.companyId, actor: input.actor, ipAddress: input.ipAddress, userAgent: input.userAgent });
  }
}
