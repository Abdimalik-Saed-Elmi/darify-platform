import {
  DUPLICATE_UNIT_NUMBER,
  buildingNotFound,
  isUniqueConstraintViolation,
  refused,
  unitAttributesFromType,
  UNIT_TYPE_UNAVAILABLE,
  unitMoneyNotInCents,
  unitNotFound,
  unitScalarUpdateData,
  UnitRuleError,
  validateUnitFloor,
  validationRefused,
  type Parser,
  type UnitScalarPatchInput,
} from "../domain/unit";
import { assertBuildingInScope, assertMayUseUnits, assertWritable, isScoped, type CompanyWritability, type UnitActor } from "./unit-access";
import type { UnitPmFacts, UnitRepository, UnitRow, UnitTransactions } from "./unit-ports";

/**
 * EDIT, DELETE AND RE-TYPE UNITS - the application services behind PUT and DELETE .../units/:unitId on the three
 * building-unit registrations, and POST /units/bulk-assign-type on both mounts (issue #108).
 *
 * Extracted from the Express handlers updateUnit, deleteUnit (BuildingUnitController.ts) and bulkAssignUnitType
 * (UnitCompanyController.ts), deleted with their registrations in the same PR, with their ORDER kept:
 *   update  the manager's Building, the request schema (BEFORE the Unit is read), the live Unit (404), the live
 *           Building (404), the floor the Unit will have, the facility, the catalogue type; then ONE transaction
 *           writing the Unit, handing the changed rental values to pm, and writing its audit row (#155); a unit
 *           number taken answers 409.
 *   delete  the manager's Building, the live Unit (404), its live Ownerships and maintenance requests (400 while
 *           any stands); then the Unit is MARKED deleted - nothing is removed - with its audit row, one transaction.
 *   re-type the request schema, the live, active Unit Type (404), the live Units among the ids (404 none, 400 when
 *           any is not the Company's), the manager's Building of EACH, then one updateMany and the audit row.
 *
 * THE MONEY TERM. A Unit's unitTypeId decides the Management Charge it resolves to when it has no override of its
 * own (services/service-charge-rate.service.ts): bulk-assign-type changes it for every Unit it touches, so the next
 * owner invoice run charges the new type's rate. The rate itself is not copied (unitAttributesFromType copies the
 * type's name, rooms and size); serviceChargeOverride and the rents are written exactly as given on update.
 *
 * #155, on PostgreSQL from Phase 3 (the owner's unit-type rulings of 7 Dec extended to the Unit; RUN.md backlog
 * rows 15-16, on the recommendation in #155):
 *   - update: each rent and the override is null or a number from 0 with at most two decimals - refused, never
 *     rounded; and the Unit's change, the rental values handed to pm and the AUDIT ROW are ONE transaction - a failing
 *     audit write leaves the Unit and its RentalProfile as they were (Express left the change with no audit row);
 *   - re-type: the reassignment and its audit row are ONE transaction - a failing audit write re-types nothing;
 *   - THE RACE (#167 review): wherever a Unit is pointed at a type (update with a unitTypeId, re-type), the type is
 *     checked where Express checked it, then LOCKED FOR SHARE and checked again inside the write's transaction, so a
 *     concurrent delete of the type either waits and then refuses with 409, or wins and this write is refused with
 *     the answer a type that was never there gets (update 400, re-type 404).
 *   - delete (#171, owner ruling 13 Dec): the mark and its audit row are ONE transaction - a failing audit write
 *     leaves the Unit live and answers 500 (Express left it deleted with no audit row, and answered 500).
 *
 * THE RULES ARE CHECKED HERE AS WELL AS IN THE ROUTE: permission and the manager's Building, the Company's
 * writability through a port, and the request schema (the caller's parser).
 */

export const UPDATE_UNIT = Symbol("UPDATE_UNIT");
export const DELETE_UNIT = Symbol("DELETE_UNIT");
export const BULK_ASSIGN_UNIT_TYPE = Symbol("BULK_ASSIGN_UNIT_TYPE");

type Request = { actor: UnitActor; companyId: string; ipAddress?: string; userAgent?: string };

/** The fields updateUnit read from the parsed body (unitUpdateSchema's output). */
export type UpdateUnitFields = UnitScalarPatchInput & { facilityId?: string | null; unitTypeId?: string | null };
export type UpdateUnitInput = Request & { buildingId: string; unitId: string; body: unknown; parse: Parser<UpdateUnitFields> };

export class UpdateUnit {
  constructor(
    private readonly units: UnitRepository,
    private readonly transactions: UnitTransactions,
    private readonly companies: CompanyWritability,
    private readonly pm: UnitPmFacts,
  ) {}

  async execute(input: UpdateUnitInput): Promise<UnitRow> {
    const { actor, companyId, buildingId, unitId } = input;
    assertMayUseUnits(actor, companyId);
    assertBuildingInScope(actor, buildingId);
    await assertWritable(this.companies, companyId);

    const parsed = input.parse(input.body);
    if (!parsed.ok) throw validationRefused(parsed.fieldErrors);
    const notCents = unitMoneyNotInCents(parsed.data);
    if (Object.keys(notCents).length) throw validationRefused(notCents);

    const existing = await this.units.findLiveInBuilding(companyId, buildingId, unitId);
    if (!existing) throw unitNotFound();

    const building = await this.units.liveBuilding(companyId, buildingId);
    if (!building) throw buildingNotFound();

    const body = parsed.data;
    const floorToApply = body.floorNumber !== undefined ? body.floorNumber : (existing.floorNumber as number);
    const floorError = validateUnitFloor(floorToApply, building.floors);
    if (floorError) throw refused(floorError);

    if (body.facilityId !== undefined && body.facilityId !== null && !(await this.units.facilityInCompany(body.facilityId, companyId))) {
      throw refused("Facility not found, inactive, or not part of your company.");
    }

    let catalogTypeName: string | undefined;
    if (body.unitTypeId) {
      const type = await this.units.activeUnitType(body.unitTypeId, companyId);
      if (!type) throw refused(UNIT_TYPE_UNAVAILABLE);
      catalogTypeName = type.name;
    }

    try {
      const scalars = unitScalarUpdateData({ ...body, ...(catalogTypeName && body.unitType === undefined ? { unitType: catalogTypeName } : {}) });
      const ctx = { companyId, actor, ipAddress: input.ipAddress, userAgent: input.userAgent };
      // #155: the type's lock, the Unit's change, pm's rental values and the audit row - one transaction.
      const updated = await this.transactions.run(async (tx) => {
        if (body.unitTypeId && !(await tx.units.lockUnitTypeForAssignment(body.unitTypeId, companyId))) throw refused(UNIT_TYPE_UNAVAILABLE);
        const row = await tx.units.updateUnit(unitId, {
          ...scalars,
          ...(body.facilityId !== undefined && { facilityId: body.facilityId }),
          ...(body.unitTypeId !== undefined && { unitTypeId: body.unitTypeId }),
        });
        await tx.audit.unitUpdated(existing, row, unitId, buildingId, ctx);
        return row;
      });
      return this.pm.withDerivedOccupancy(updated);
    } catch (e) {
      if (isUniqueConstraintViolation(e)) throw new UnitRuleError("DUPLICATE_NUMBER", DUPLICATE_UNIT_NUMBER, 409);
      throw e;
    }
  }
}

export type DeleteUnitInput = Request & { buildingId: string; unitId: string };

export class DeleteUnit {
  constructor(
    private readonly units: UnitRepository,
    private readonly transactions: UnitTransactions,
    private readonly companies: CompanyWritability,
    private readonly pm: UnitPmFacts,
  ) {}

  async execute(input: DeleteUnitInput): Promise<void> {
    const { actor, companyId, buildingId, unitId } = input;
    assertMayUseUnits(actor, companyId);
    assertBuildingInScope(actor, buildingId);
    await assertWritable(this.companies, companyId);

    const existing = await this.units.findLiveInBuilding(companyId, buildingId, unitId);
    if (!existing) throw unitNotFound();

    const ownershipCount = await this.units.liveOwnershipCount(unitId);
    const maintenanceCount = await this.pm.liveMaintenanceCount(unitId);
    if (ownershipCount > 0 || maintenanceCount > 0) {
      throw refused(`Cannot delete unit: active ownerships (${ownershipCount}) or maintenance records (${maintenanceCount}).`);
    }

    const ctx = { companyId, actor, ipAddress: input.ipAddress, userAgent: input.userAgent };
    // #171: the mark and its audit row - one transaction.
    await this.transactions.run(async (tx) => {
      await tx.units.softDelete(unitId);
      await tx.audit.unitDeleted(existing, unitId, buildingId, ctx);
    });
  }
}

export type BulkAssignFields = { unitIds: string[]; unitTypeId: string };
export type BulkAssignInput = Request & { body: unknown; parse: Parser<BulkAssignFields> };
export type BulkAssignResult = { updatedCount: number; unitTypeId: string; unitTypeName: string };

export class BulkAssignUnitType {
  constructor(
    private readonly units: UnitRepository,
    private readonly transactions: UnitTransactions,
    private readonly companies: CompanyWritability,
  ) {}

  async execute(input: BulkAssignInput): Promise<BulkAssignResult> {
    const { actor, companyId } = input;
    assertMayUseUnits(actor, companyId);
    await assertWritable(this.companies, companyId);

    const parsed = input.parse(input.body);
    if (!parsed.ok) throw validationRefused(parsed.fieldErrors);
    const { unitIds, unitTypeId } = parsed.data;

    const unitType = await this.units.activeUnitTypeRow(unitTypeId, companyId);
    if (!unitType) throw new UnitRuleError("UNIT_TYPE_NOT_FOUND", "Unit type not found", 404);

    const uniqueIds = [...new Set(unitIds)];
    const units = await this.units.liveUnitsAmong(companyId, uniqueIds);
    if (units.length === 0) throw new UnitRuleError("NO_MATCHING_UNITS", "No matching units found", 404);
    if (units.length !== uniqueIds.length) throw refused("One or more units were not found in your company");

    if (isScoped(actor)) for (const unit of units) assertBuildingInScope(actor, unit.buildingId);

    const attrs = unitAttributesFromType(unitType);
    const ctx = { companyId, actor, ipAddress: input.ipAddress, userAgent: input.userAgent };
    // #155: the type's lock, the reassignment and its audit row - one transaction.
    const updatedCount = await this.transactions.run(async (tx) => {
      if (!(await tx.units.lockUnitTypeForAssignment(unitType.id, companyId))) throw new UnitRuleError("UNIT_TYPE_NOT_FOUND", "Unit type not found", 404);
      const count = await tx.units.assignUnitType(companyId, uniqueIds, unitType.id, attrs);
      await tx.audit.unitTypeBulkAssigned(unitType, uniqueIds, count, attrs, ctx);
      return count;
    });
    return { updatedCount, unitTypeId: unitType.id, unitTypeName: unitType.name };
  }
}
