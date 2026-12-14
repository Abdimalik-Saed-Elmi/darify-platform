import {
  BULK_DUPLICATE_UNIT_NUMBERS,
  DUPLICATE_UNIT_NUMBER,
  buildingNotFound,
  expandBulkUnitPattern,
  isUniqueConstraintViolation,
  mergeBulkUnitRow,
  refused,
  UNIT_TYPE_UNAVAILABLE,
  unitMoneyNotInCents,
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
import type { PlanLimitRefusal, UnitPlanLimits, UnitRepository, UnitRow, UnitTransactions } from "./unit-ports";

/**
 * CREATE UNITS IN A BUILDING - the application services behind POST .../units and POST .../units/bulk (issue #108),
 * on the three registrations the Express router served them from: /admin/buildings/:buildingId/units, its legacy
 * alias /admin/branches/:branchId/units, and /manager/buildings/:buildingId/units.
 *
 * Extracted from the Express handlers createUnit and createUnitsBulk (BuildingUnitController.ts, deleted with their
 * registrations in the same PR), with their ORDER kept, because the order is visible in the answer: the manager's
 * Building check, then (create) the plan limit, the Building, the request schema - so an invalid body to an unknown
 * Building is a 404, not a 400 - the floor, the facility, the catalogue type; then the Property, and ONE transaction
 * writing each Unit, its pm RentalProfile and the audit row (#171 below). A unit number already taken answers 409.
 *
 * THE MONEY TERMS. The rents and serviceChargeOverride (the Management Charge override) are stored as given
 * (`?? undefined`), on the Unit (the ADR-018 mirror) and on the RentalProfile alike; unitTypeId points the Unit at
 * the rate it resolves to when it has no override. Nothing is rounded or converted.
 *
 * #155, on PostgreSQL from Phase 3 (the owner's unit-type rulings of 7 Dec extended to the Unit; RUN.md backlog
 * rows 15-16, on the recommendation in #155):
 *   - each rent and the override is null or a number from 0 with at most two decimals - refused, never rounded
 *     (the request schema first; unitMoneyNotInCents here too, for a caller with no route);
 *   - THE RACE (#167 review): the catalogue type is checked where Express checked it, then LOCKED FOR SHARE and
 *     checked again INSIDE the transaction that writes the Unit (lockUnitTypeForAssignment), so a concurrent delete of
 *     the type either waits for this Unit and then refuses with 409, or wins and this create is refused with the same
 *     400 as a type that was never there.
 *
 * #171 (owner ruling 13 Dec, on the recommendation in the #155 grilling): every unit write keeps its audit row in its
 * transaction. Express wrote the audit row of a create and of a bulk create AFTER the transaction had committed, so a
 * failing audit write left the Units (and their RentalProfiles) with no record of who made them, and answered 500.
 * Here the audit row is the transaction's last write: a failing audit write still answers 500, and leaves nothing.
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
    private readonly transactions: UnitTransactions,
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
    const notCents = unitMoneyNotInCents(body);
    if (Object.keys(notCents).length) throw validationRefused(notCents);

    const floorError = validateUnitFloor(body.floorNumber, building.floors);
    if (floorError) throw refused(floorError);

    if (body.facilityId && !(await this.units.facilityInCompany(body.facilityId, companyId))) {
      throw refused("Facility not found, inactive, or not part of your company.");
    }

    let catalogTypeName: string | undefined;
    if (body.unitTypeId) {
      const type = await this.units.activeUnitType(body.unitTypeId, companyId);
      if (!type) throw refused(UNIT_TYPE_UNAVAILABLE);
      catalogTypeName = type.name;
    }

    try {
      const propertyId = await this.units.ensureBuildingProperty(buildingId);
      const scalars = unitScalarCreateData({ ...body, unitType: body.unitType ?? catalogTypeName });
      const ctx = { companyId, actor, ipAddress: input.ipAddress, userAgent: input.userAgent };
      // #155: the type's lock; #171: the Unit, its RentalProfile and its audit row - one transaction.
      return await this.transactions.run(async (tx) => {
        if (body.unitTypeId && !(await tx.units.lockUnitTypeForAssignment(body.unitTypeId, companyId))) throw refused(UNIT_TYPE_UNAVAILABLE);
        const unit = await tx.units.createUnit({
          ...scalars,
          ...(body.facilityId ? { facilityId: body.facilityId } : {}),
          ...(body.unitTypeId ? { unitTypeId: body.unitTypeId } : {}),
          companyId,
          buildingId,
          ...(propertyId ? { propertyId } : {}),
        });
        await tx.audit.unitCreated(unit, buildingId, ctx);
        return unit;
      });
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
    private readonly transactions: UnitTransactions,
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
    const notCents = {
      ...unitMoneyNotInCents(defaults, "defaults."),
      ...Object.assign({}, ...(explicitUnits ?? []).map((u, i) => unitMoneyNotInCents(u, `units.${i}.`))),
    };
    if (Object.keys(notCents).length) throw validationRefused(notCents);
    const maxFloors = building.floors;

    const inputRows: BulkUnitScalarInput[] = [];
    if (pattern) inputRows.push(...expandBulkUnitPattern(pattern).map((unitNumber) => ({ unitNumber })));
    if (explicitUnits?.length) inputRows.push(...explicitUnits);

    const seen = new Set<string>();
    const merged: Array<UnitScalarCreateData & { facilityId?: string; unitTypeId?: string }> = [];
    /** #155: each catalogue type the batch names, and the first row that named it (the refusal's label). */
    const typeRows = new Map<string, number>();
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
        if (!type) throw refused(`Row ${i + 1}: ${UNIT_TYPE_UNAVAILABLE}`);
        catalogTypeName = type.name;
        if (!typeRows.has(unitTypeId)) typeRows.set(unitTypeId, i + 1);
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
      const ctx = { companyId, actor, ipAddress: input.ipAddress, userAgent: input.userAgent };
      const created = await this.transactions.run(async (tx) => {
        // #155: every type the Units to be created name, locked against its delete in their own transaction.
        const named = new Set(toCreate.map((m) => m.unitTypeId).filter((t): t is string => !!t));
        for (const [unitTypeId, row] of typeRows) {
          if (named.has(unitTypeId) && !(await tx.units.lockUnitTypeForAssignment(unitTypeId, companyId))) throw refused(`Row ${row}: ${UNIT_TYPE_UNAVAILABLE}`);
        }
        const rows = await tx.units.createUnits(toCreate.map((m) => ({ ...m, companyId, buildingId, ...(propertyId ? { propertyId } : {}) })));
        // #171: the batch's one audit row, in the batch's transaction.
        await tx.audit.unitsBulkCreated(rows, skipped, buildingId, ctx);
        return rows;
      });
      return { created, skipped };
    } catch (e) {
      if (isUniqueConstraintViolation(e)) throw new UnitRuleError("DUPLICATE_NUMBER", BULK_DUPLICATE_UNIT_NUMBERS, 409);
      throw e;
    }
  }
}
