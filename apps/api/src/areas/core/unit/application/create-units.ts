import {
  BULK_DUPLICATE_UNIT_NUMBERS,
  DUPLICATE_UNIT_NUMBER,
  buildingNotFound,
  expandBulkUnitPattern,
  isUniqueConstraintViolation,
  mergeBulkUnitRow,
  refused,
  unitScalarCreateData,
  UnitRuleError,
  validateUnitFloor,
  validationRefused,
  type BulkUnitDefaultsInput,
  type BulkUnitScalarInput,
  type Parser,
  type UnitScalarCreateData,
} from "../domain/unit";
import { assertBuildingInScope, assertMayUseUnits, assertWritable, type CompanyWritability, type UnitActor } from "./unit-access";
import type { PlanLimitRefusal, UnitAuditTrail, UnitPlanLimits, UnitRepository, UnitRow } from "./unit-ports";

/**
 * CREATE UNITS IN A BUILDING - the application services behind POST .../units and POST .../units/bulk (issue #108),
 * on the three registrations the Express router served them from: /admin/buildings/:buildingId/units, its legacy
 * alias /admin/branches/:branchId/units, and /manager/buildings/:buildingId/units.
 *
 * Extracted from the Express handlers createUnit and createUnitsBulk (BuildingUnitController.ts, deleted with their
 * registrations in the same PR), with their ORDER kept, because the order is visible in the answer: the manager's
 * Building check, then (create) the plan limit, the Building, the request schema - so an invalid body to an unknown
 * Building is a 404, not a 400 - the floor, the facility, the catalogue type; then the Property, ONE transaction
 * writing each Unit and its pm RentalProfile, and the audit row after it with no transaction (a failing audit write
 * leaves the Units and fails the call). A unit number already taken - inside the transaction or, as Express caught
 * it, from the audit write - answers 409.
 *
 * THE MONEY TERMS. The rents and serviceChargeOverride (the Management Charge override) are stored as given
 * (`?? undefined`), on the Unit (the ADR-018 mirror) and on the RentalProfile alike; unitTypeId points the Unit at
 * the rate it resolves to when it has no override. Nothing is rounded or converted (#108).
 *
 * THE RULES ARE CHECKED HERE AS WELL AS IN THE ROUTE: permission and the manager's Building, the Company's
 * writability through a port, and the request schema (the caller's parser, applied at the handler's step).
 */

export const CREATE_UNIT = Symbol("CREATE_UNIT");
export const BULK_CREATE_UNITS = Symbol("BULK_CREATE_UNITS");

type Request = { actor: UnitActor; companyId: string; buildingId: string; body: unknown; ipAddress?: string; userAgent?: string };

/** The fields createUnit read from the parsed body (unitCreateSchema's output). */
export type CreateUnitFields = BulkUnitDefaultsInput & { unitNumber: string; floorNumber: number };

export type CreateUnitInput = Request & { parse: Parser<CreateUnitFields> };

const planLimitRefused = (r: PlanLimitRefusal) =>
  new UnitRuleError("PLAN_LIMIT", r.message, 403, { code: r.code, limit: r.limit, current: r.current, planName: r.planName, requested: r.requested });

export class CreateUnit {
  constructor(
    private readonly units: UnitRepository,
    private readonly audit: UnitAuditTrail,
    private readonly companies: CompanyWritability,
    private readonly planLimits: UnitPlanLimits,
  ) {}

  async execute(input: CreateUnitInput): Promise<UnitRow> {
    const { actor, companyId, buildingId } = input;
    assertMayUseUnits(actor, companyId);
    assertBuildingInScope(actor, buildingId);
    await assertWritable(this.companies, companyId);

    const limit = await this.planLimits.refusal(companyId, 1);
    if (limit) throw planLimitRefused(limit);

    const building = await this.units.liveBuilding(companyId, buildingId);
    if (!building) throw buildingNotFound();

    const parsed = input.parse(input.body);
    if (!parsed.ok) throw validationRefused(parsed.fieldErrors);
    const body = parsed.data;

    const floorError = validateUnitFloor(body.floorNumber, building.floors);
    if (floorError) throw refused(floorError);

    if (body.facilityId && !(await this.units.facilityInCompany(body.facilityId, companyId))) {
      throw refused("Facility not found, inactive, or not part of your company.");
    }

    let catalogTypeName: string | undefined;
    if (body.unitTypeId) {
      const type = await this.units.activeUnitType(body.unitTypeId, companyId);
      if (!type) throw refused("Unit type not found, inactive, or not part of your company.");
      catalogTypeName = type.name;
    }

    try {
      const propertyId = await this.units.ensureBuildingProperty(buildingId);
      const scalars = unitScalarCreateData({ ...body, unitType: body.unitType ?? catalogTypeName });
      const unit = await this.units.createUnit({
        ...scalars,
        ...(body.facilityId ? { facilityId: body.facilityId } : {}),
        ...(body.unitTypeId ? { unitTypeId: body.unitTypeId } : {}),
        companyId,
        buildingId,
        ...(propertyId ? { propertyId } : {}),
      });
      await this.audit.unitCreated(unit, buildingId, { companyId, actor, ipAddress: input.ipAddress, userAgent: input.userAgent });
      return unit;
    } catch (e) {
      if (isUniqueConstraintViolation(e)) throw new UnitRuleError("DUPLICATE_NUMBER", DUPLICATE_UNIT_NUMBER, 409);
      throw e;
    }
  }
}

/** The fields createUnitsBulk read from the parsed body (bulkUnitCreateSchema's output). */
export type BulkCreateUnitsFields = {
  defaults?: BulkUnitDefaultsInput;
  pattern?: { prefix?: string; startNumber: number; count: number; padLength?: number };
  units?: BulkUnitScalarInput[];
  skipExisting: boolean;
};
export type BulkCreateUnitsInput = Request & { parse: Parser<BulkCreateUnitsFields> };
export type BulkCreateResult = { created: UnitRow[]; skipped: Array<{ unitNumber: string; reason: string }> };

export class BulkCreateUnits {
  constructor(
    private readonly units: UnitRepository,
    private readonly audit: UnitAuditTrail,
    private readonly companies: CompanyWritability,
    private readonly planLimits: UnitPlanLimits,
  ) {}

  async execute(input: BulkCreateUnitsInput): Promise<BulkCreateResult> {
    const { actor, companyId, buildingId } = input;
    assertMayUseUnits(actor, companyId);
    assertBuildingInScope(actor, buildingId);
    await assertWritable(this.companies, companyId);

    const building = await this.units.liveBuilding(companyId, buildingId);
    if (!building) throw buildingNotFound();
    if (building.floors == null) throw refused("Set the building’s total floor count before adding units (edit the building).");

    const parsed = input.parse(input.body);
    if (!parsed.ok) throw validationRefused(parsed.fieldErrors);
    const { defaults, pattern, units: explicitUnits, skipExisting } = parsed.data;
    const maxFloors = building.floors;

    const inputRows: BulkUnitScalarInput[] = [];
    if (pattern) inputRows.push(...expandBulkUnitPattern(pattern).map((unitNumber) => ({ unitNumber })));
    if (explicitUnits?.length) inputRows.push(...explicitUnits);

    const seen = new Set<string>();
    const merged: Array<UnitScalarCreateData & { facilityId?: string; unitTypeId?: string }> = [];
    for (let i = 0; i < inputRows.length; i++) {
      const row = inputRows[i];
      const unitNumber = row.unitNumber.trim();
      if (seen.has(unitNumber)) throw refused(`Duplicate unit number in batch: ${unitNumber}`);
      seen.add(unitNumber);

      const mergedRow = mergeBulkUnitRow(row, defaults, `Row ${i + 1}`);
      if (!mergedRow.ok) throw refused(mergedRow.error);

      const floorNumber = mergedRow.data.floorNumber;
      if (floorNumber < 1 || floorNumber > maxFloors) throw refused(`Row ${i + 1}: floor must be between 1 and ${maxFloors}`);

      const facilityId = row.facilityId ?? defaults?.facilityId;
      if (facilityId && !(await this.units.facilityInCompany(facilityId, companyId))) {
        throw refused(`Row ${i + 1}: Facility not found, inactive, or not part of your company.`);
      }

      const unitTypeId = row.unitTypeId ?? defaults?.unitTypeId;
      let catalogTypeName: string | undefined;
      if (unitTypeId) {
        const type = await this.units.activeUnitType(unitTypeId, companyId);
        if (!type) throw refused(`Row ${i + 1}: Unit type not found, inactive, or not part of your company.`);
        catalogTypeName = type.name;
      }

      merged.push({
        ...mergedRow.data,
        ...(catalogTypeName && mergedRow.data.unitType === "Other" ? { unitType: catalogTypeName } : {}),
        ...(facilityId ? { facilityId } : {}),
        ...(unitTypeId ? { unitTypeId } : {}),
      });
    }

    const existing = new Set(await this.units.existingUnitNumbers(buildingId, companyId, merged.map((m) => m.unitNumber)));
    const skipped = [...existing].sort().map((unitNumber) => ({ unitNumber, reason: "Unit number already exists in this building" }));
    const toCreate = skipExisting ? merged.filter((m) => !existing.has(m.unitNumber)) : merged;

    if (!skipExisting && skipped.length > 0) {
      throw new UnitRuleError("BULK_CONFLICT", BULK_DUPLICATE_UNIT_NUMBERS, 409, { conflictingUnitNumbers: skipped.map((s) => s.unitNumber) });
    }
    if (toCreate.length === 0) {
      throw new UnitRuleError("BULK_CONFLICT", "No units to create — all unit numbers already exist in this building.", 409, { skipped });
    }

    const limit = await this.planLimits.refusal(companyId, toCreate.length);
    if (limit) throw planLimitRefused(limit);

    try {
      const propertyId = await this.units.ensureBuildingProperty(buildingId);
      const created = await this.units.createUnits(toCreate.map((m) => ({ ...m, companyId, buildingId, ...(propertyId ? { propertyId } : {}) })));
      await this.audit.unitsBulkCreated(created, skipped, buildingId, { companyId, actor, ipAddress: input.ipAddress, userAgent: input.userAgent });
      return { created, skipped };
    } catch (e) {
      if (isUniqueConstraintViolation(e)) throw new UnitRuleError("DUPLICATE_NUMBER", BULK_DUPLICATE_UNIT_NUMBERS, 409);
      throw e;
    }
  }
}
