import { Request as ExpressRequest, Response } from "express";
import prisma from "@/lib/prisma";
import { ensureBuildingProperty } from "@/areas/core/property/property.service";
import type { BackfillClient } from "@/areas/core/property/property-backfill";
import { createRentalProfileForNewUnit, handRentalFieldsToPm, splitRentalFields } from "@/areas/core/unit-rental-compat";
import type { Prisma } from "@prisma/client";
import {
  OCCUPANCY_LEASE_SELECT,
  occupancyUnitWhere,
  withDerivedOccupancy,
} from "@/utils/occupancy";
import logger from "@/utils/logger";
import { createAuditLog } from "@/lib/audit-log-writer";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { assertBuildingInCompany, resolveBuildingId } from "@/utils/building-access";
import { denyIfManagerBuildingDenied, leaseUnitIdsOutsidePm, managerUnitIdsOutsidePm } from "@/utils/manager-scope";
import { checkPlanLimit, PlanLimitError } from "@/utils/plan-limits";
import {
  bulkUnitCreateSchema,
  unitCreateSchema,
  unitListQuerySchema,
  unitUpdateSchema,
} from "@/validation/admin/building/BuildingValidation";

function isUniqueConstraintViolation(e: unknown): boolean {
  return (
    typeof e === "object" &&
    e !== null &&
    "code" in e &&
    (e as { code: string }).code === "P2002"
  );
}

function validateUnitFloor(
  floorNumber: number,
  buildingFloors: number | null,
): string | null {
  if (floorNumber < 1) return "Floor must be at least 1";
  if (
    buildingFloors != null &&
    buildingFloors >= 1 &&
    floorNumber > buildingFloors
  ) {
    return `Floor must be between 1 and ${buildingFloors} for this building`;
  }
  return null;
}

function sqftToSqm(sqft: number): number {
  return Math.round(sqft * 0.092903 * 100) / 100;
}

function resolveSizeFields(body: {
  sizeSqm?: number | null;
  sizeSqft?: number | null;
}): { sizeSqm?: number; sizeSqft?: number } {
  if (body.sizeSqft != null && body.sizeSqft >= 0) {
    return {
      sizeSqft: body.sizeSqft,
      sizeSqm: body.sizeSqm ?? sqftToSqm(body.sizeSqft),
    };
  }
  if (body.sizeSqm != null && body.sizeSqm >= 0) {
    return { sizeSqm: body.sizeSqm };
  }
  return {};
}

function unitScalarCreateData(body: {
  unitNumber: string;
  floorNumber: number;
  unitType?: string;
  sizeSqm?: number | null;
  sizeSqft?: number | null;
  rooms?: number | null;
  bathrooms?: number | null;
  laundryRooms?: number | null;
  kitchens?: number | null;
  monthlyRent?: number | null;
  dailyRent?: number | null;
  weeklyRent?: number | null;
  biAnnualRent?: number | null;
  annualRent?: number | null;
  usagePurpose?: string | null;
  serviceChargeOverride?: number | null;
  electricityMeterSerial?: string | null;
  waterMeterSerial?: string | null;
}) {
  // No status: a Unit's Occupancy is derived from its active Lease, and a new
  // Unit has none, so it is vacant (Unit.status defaults to AVAILABLE).
  const sizes = resolveSizeFields(body);
  return {
    unitNumber: body.unitNumber,
    floorNumber: body.floorNumber,
    unitType: body.unitType?.trim() || "Other",
    ...sizes,
    rooms: body.rooms ?? undefined,
    bathrooms: body.bathrooms ?? undefined,
    laundryRooms: body.laundryRooms ?? undefined,
    kitchens: body.kitchens ?? undefined,
    monthlyRent: body.monthlyRent ?? undefined,
    dailyRent: body.dailyRent ?? undefined,
    weeklyRent: body.weeklyRent ?? undefined,
    biAnnualRent: body.biAnnualRent ?? undefined,
    annualRent: body.annualRent ?? undefined,
    usagePurpose: body.usagePurpose ?? undefined,
    serviceChargeOverride: body.serviceChargeOverride ?? undefined,
    electricityMeterSerial: body.electricityMeterSerial ?? undefined,
    waterMeterSerial: body.waterMeterSerial ?? undefined,
  };
}

function unitScalarUpdateData(body: {
  unitNumber?: string;
  floorNumber?: number;
  unitType?: string;
  sizeSqm?: number | null;
  sizeSqft?: number | null;
  rooms?: number | null;
  bathrooms?: number | null;
  laundryRooms?: number | null;
  kitchens?: number | null;
  monthlyRent?: number | null;
  dailyRent?: number | null;
  weeklyRent?: number | null;
  biAnnualRent?: number | null;
  annualRent?: number | null;
  usagePurpose?: string | null;
  serviceChargeOverride?: number | null;
  electricityMeterSerial?: string | null;
  waterMeterSerial?: string | null;
}) {
  const sizes =
    body.sizeSqft !== undefined || body.sizeSqm !== undefined
      ? resolveSizeFields({
          sizeSqm: body.sizeSqm,
          sizeSqft: body.sizeSqft,
        })
      : null;

  return {
    ...(body.unitNumber !== undefined && { unitNumber: body.unitNumber }),
    ...(body.floorNumber !== undefined && { floorNumber: body.floorNumber }),
    ...(body.unitType !== undefined && { unitType: body.unitType }),
    ...(sizes && {
      ...(sizes.sizeSqm !== undefined && { sizeSqm: sizes.sizeSqm }),
      ...(sizes.sizeSqft !== undefined && { sizeSqft: sizes.sizeSqft }),
      ...(body.sizeSqm === null && body.sizeSqft === null
        ? { sizeSqm: null, sizeSqft: null }
        : {}),
    }),
    ...(body.sizeSqm === null &&
      body.sizeSqft === undefined && { sizeSqm: null, sizeSqft: null }),
    ...(body.rooms !== undefined && { rooms: body.rooms }),
    ...(body.bathrooms !== undefined && { bathrooms: body.bathrooms }),
    ...(body.laundryRooms !== undefined && { laundryRooms: body.laundryRooms }),
    ...(body.kitchens !== undefined && { kitchens: body.kitchens }),
    ...(body.monthlyRent !== undefined && { monthlyRent: body.monthlyRent }),
    ...(body.dailyRent !== undefined && { dailyRent: body.dailyRent }),
    ...(body.weeklyRent !== undefined && { weeklyRent: body.weeklyRent }),
    ...(body.biAnnualRent !== undefined && { biAnnualRent: body.biAnnualRent }),
    ...(body.annualRent !== undefined && { annualRent: body.annualRent }),
    ...(body.usagePurpose !== undefined && {
      usagePurpose: body.usagePurpose,
    }),
    ...(body.serviceChargeOverride !== undefined && {
      serviceChargeOverride: body.serviceChargeOverride,
    }),
    ...(body.electricityMeterSerial !== undefined && {
      electricityMeterSerial: body.electricityMeterSerial,
    }),
    ...(body.waterMeterSerial !== undefined && {
      waterMeterSerial: body.waterMeterSerial,
    }),
  };
}

const unitFacilityInclude = {
  ...OCCUPANCY_LEASE_SELECT,
  facility: {
    select: { id: true, name: true },
  },
  unitTypeCatalog: {
    select: {
      id: true,
      name: true,
      rooms: true,
      bathrooms: true,
      laundryRooms: true,
      kitchens: true,
      unitSizeSm: true,
      serviceChargeRate: true,
    },
  },
} satisfies Prisma.UnitInclude;

async function assertFacilityInCompany(
  facilityId: string,
  companyId: string,
): Promise<{ ok: false; message: string } | { ok: true }> {
  const row = await prisma.facility.findFirst({
    where: {
      id: facilityId,
      companyId,
      isDeleted: false,
    },
    select: { id: true },
  });
  if (!row) {
    return {
      ok: false,
      message:
        "Facility not found, inactive, or not part of your company.",
    };
  }
  return { ok: true };
}

async function assertUnitTypeInCompany(
  unitTypeId: string,
  companyId: string,
): Promise<
  | { ok: false; message: string }
  | {
      ok: true;
      unitType: {
        id: string;
        name: string;
        rooms: number | null;
        bathrooms: number | null;
        laundryRooms: number | null;
        kitchens: number | null;
        unitSizeSm: number | null;
      };
    }
> {
  const row = await prisma.unitType.findFirst({
    where: {
      id: unitTypeId,
      companyId,
      isDeleted: false,
      isActive: true,
    },
    select: {
      id: true,
      name: true,
      rooms: true,
      bathrooms: true,
      laundryRooms: true,
      kitchens: true,
      unitSizeSm: true,
      serviceChargeRate: true,
    },
  });
  if (!row) {
    return {
      ok: false,
      message: "Unit type not found, inactive, or not part of your company.",
    };
  }
  return { ok: true, unitType: row };
}

interface Request extends ExpressRequest {
  user?: {
    id: string;
    email: string;
    role: string;
    companyId?: string;
    name?: string;
  };
}

export const listUnits = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const buildingId = resolveBuildingId(req);
    if (!buildingId) {
      return res.status(400).json({ success: false, error: "Building ID required" });
    }
    if (denyIfManagerBuildingDenied(req, res, buildingId)) return;

    const ok = await assertBuildingInCompany(buildingId, companyId);
    if (!ok) {
      return res.status(404).json({ success: false, error: "Building not found" });
    }

    const parsed = unitListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const {
      search,
      status,
      occupancy,
      unitType,
      unitTypeId,
      forLeaseAssignment,
      includeUnitId,
      page = 1,
      limit = 50,
    } = parsed.data;
    const skip = (page - 1) * limit;

    // A Unit is available for a new Lease exactly when it is vacant.
    const vacantForLease = occupancyUnitWhere("VACANT") as Prisma.UnitWhereInput;
    const occupancyFilter = occupancy ?? status;

    const where: Prisma.UnitWhereInput = {
      companyId,
      buildingId,
      isDeleted: false,
      ...(forLeaseAssignment
        ? includeUnitId
          ? { OR: [vacantForLease, { id: includeUnitId }] }
          : vacantForLease
        : occupancyFilter
          ? (occupancyUnitWhere(occupancyFilter) as Prisma.UnitWhereInput)
          : {}),
      ...(unitType ? { unitType } : {}),
      ...(unitTypeId ? { unitTypeId } : {}),
      ...(search
        ? {
            unitNumber: { contains: search, mode: "insensitive" },
          }
        : {}),
    };
    // Brief 17: a Unit with no Property Management role in force, in a Building that has a Property
    // Management period, is left out of a manager's list and of the lease form's picker (for everyone).
    // The administrator's list of the Building's Units stays whole. No such Building: no clause.
    const outsidePm = (forLeaseAssignment ? await leaseUnitIdsOutsidePm(req, companyId) : await managerUnitIdsOutsidePm(req))
      .filter((id) => id !== includeUnitId);
    if (outsidePm.length) where.id = { notIn: outsidePm };

    const units = await prisma.unit.findMany({
      where,
      orderBy: [{ floorNumber: "asc" }, { unitNumber: "asc" }],
      skip,
      take: limit,
      include: unitFacilityInclude,
    });

    return res.status(200).json({
      success: true,
      data: units.map(withDerivedOccupancy),
    });
  } catch (error) {
    logger.error("Error listing units:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list units",
    });
  }
};

export const getUnitById = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const buildingId = resolveBuildingId(req);
    const { unitId } = req.params;
    if (!buildingId || !unitId) {
      return res.status(400).json({ success: false, error: "IDs required" });
    }
    if (denyIfManagerBuildingDenied(req, res, buildingId)) return;

    const ok = await assertBuildingInCompany(buildingId, companyId);
    if (!ok) {
      return res.status(404).json({ success: false, error: "Building not found" });
    }

    const unit = await prisma.unit.findFirst({
      where: {
        id: unitId,
        buildingId,
        companyId,
        isDeleted: false,
      },
      include: unitFacilityInclude,
    });

    if (!unit) {
      return res.status(404).json({ success: false, error: "Unit not found" });
    }

    return res.status(200).json({ success: true, data: withDerivedOccupancy(unit) });
  } catch (error) {
    logger.error("Error fetching unit:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch unit",
    });
  }
};

export const createUnit = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const buildingId = resolveBuildingId(req);
    if (!buildingId) {
      return res.status(400).json({ success: false, error: "Building ID required" });
    }
    if (denyIfManagerBuildingDenied(req, res, buildingId)) return;

    try {
      await checkPlanLimit(companyId, "units");
    } catch (e) {
      if (e instanceof PlanLimitError) {
        return res.status(403).json({
          success: false,
          error: e.message,
          code: e.code,
          limit: e.limit,
          current: e.current,
        planName: e.planName,
        requested: e.requested,
        });
      }
      throw e;
    }

    const building = await prisma.building.findFirst({
      where: { id: buildingId, companyId, isDeleted: false },
      select: { id: true, floors: true },
    });

    if (!building) {
      return res.status(404).json({ success: false, error: "Building not found" });
    }

    const parsed = unitCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const body = parsed.data;

    const floorError = validateUnitFloor(body.floorNumber, building.floors);
    if (floorError) {
      return res.status(400).json({ success: false, error: floorError });
    }

    if (body.facilityId) {
      const facilityOk = await assertFacilityInCompany(
        body.facilityId,
        companyId,
      );
      if (!facilityOk.ok) {
        return res.status(400).json({ success: false, error: facilityOk.message });
      }
    }

    let catalogTypeName: string | undefined;
    if (body.unitTypeId) {
      const typeOk = await assertUnitTypeInCompany(body.unitTypeId, companyId);
      if (!typeOk.ok) {
        return res.status(400).json({ success: false, error: typeOk.message });
      }
      catalogTypeName = typeOk.unitType.name;
    }

    try {
      // Phase 0 step 3 (ADR-006): the Unit belongs to its Building's Property.
      const propertyId = await ensureBuildingProperty(prisma as unknown as BackfillClient, buildingId);
      const scalars = unitScalarCreateData({
        ...body,
        unitType: body.unitType ?? catalogTypeName,
      });
      // Phase 0 step 9 (ADR-005): the rental fields live on pm's RentalProfile. The Unit columns
      // written here are the ADR-018 mirror, with the same values (unit-rental-compat.ts).
      const unit = await prisma.$transaction(async (tx) => {
        const created = await tx.unit.create({
          data: {
            ...scalars,
            ...(body.facilityId ? { facilityId: body.facilityId } : {}),
            ...(body.unitTypeId ? { unitTypeId: body.unitTypeId } : {}),
            companyId,
            buildingId,
            ...(propertyId ? { propertyId } : {}),
          },
          include: unitFacilityInclude,
        });
        await createRentalProfileForNewUnit(tx, created, splitRentalFields(scalars).rental);
        return created;
      });

      await createAuditLog({
        action: "CREATE",
        entityType: "UNIT",
        entityId: unit.id,
        newData: unit,
        description: `Created unit ${unit.unitNumber}`,
        ipAddress: req.ip,
        userAgent: req.get("User-Agent"),
        userId: req.user?.id,
        userName: req.user?.name,
        userEmail: req.user?.email,
        userRole: req.user?.role,
        companyId,
        metadata: { buildingId, unitNumber: unit.unitNumber },
      });

      return res.status(201).json({
        success: true,
        data: unit,
        message: "Unit created successfully",
      });
    } catch (e: unknown) {
      if (isUniqueConstraintViolation(e)) {
        return res.status(409).json({
          success: false,
          error: "A unit with this number already exists in this building.",
        });
      }
      throw e;
    }
  } catch (error) {
    logger.error("Error creating unit:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to create unit",
    });
  }
};

function expandBulkUnitPattern(pattern: {
  prefix?: string;
  startNumber: number;
  count: number;
  padLength?: number;
}): string[] {
  const prefix = (pattern.prefix ?? "").trim();
  const pad = pattern.padLength ?? 3;
  const numbers: string[] = [];
  for (let i = 0; i < pattern.count; i++) {
    const num = pattern.startNumber + i;
    const numStr = pad > 0 ? String(num).padStart(pad, "0") : String(num);
    numbers.push(prefix ? `${prefix} ${numStr}`.trim() : numStr);
  }
  return numbers;
}

type BulkUnitDefaultsInput = {
  floorNumber?: number | null;
  unitType?: string;
  unitTypeId?: string;
  sizeSqm?: number | null;
  sizeSqft?: number | null;
  rooms?: number | null;
  bathrooms?: number | null;
  laundryRooms?: number | null;
  kitchens?: number | null;
  monthlyRent?: number | null;
  dailyRent?: number | null;
  weeklyRent?: number | null;
  biAnnualRent?: number | null;
  annualRent?: number | null;
  facilityId?: string;
  usagePurpose?: string | null;
  serviceChargeOverride?: number | null;
  electricityMeterSerial?: string | null;
  waterMeterSerial?: string | null;
};

type BulkUnitScalarInput = BulkUnitDefaultsInput & {
  unitNumber: string;
};

function mergeBulkUnitRow(
  row: BulkUnitScalarInput,
  defaults: BulkUnitDefaultsInput | undefined,
  label: string,
): { ok: true; data: ReturnType<typeof unitScalarCreateData> } | { ok: false; error: string } {
  const floorNumber =
    row.floorNumber !== undefined && row.floorNumber !== null
      ? row.floorNumber
      : defaults?.floorNumber;
  if (floorNumber === undefined || floorNumber === null) {
    return {
      ok: false,
      error: `${label}: floor number is required (set defaults.floorNumber or per-row floorNumber).`,
    };
  }

  const pick = <T>(key: keyof BulkUnitDefaultsInput): T | undefined | null => {
    if (Object.prototype.hasOwnProperty.call(row, key)) {
      return row[key] as T | undefined | null;
    }
    if (defaults && Object.prototype.hasOwnProperty.call(defaults, key)) {
      return defaults[key] as T | undefined | null;
    }
    return undefined;
  };

  return {
    ok: true,
    data: unitScalarCreateData({
      unitNumber: row.unitNumber.trim(),
      floorNumber,
      unitType: pick<string>("unitType") ?? "Other",
      sizeSqm: pick<number | null>("sizeSqm") ?? undefined,
      sizeSqft: pick<number | null>("sizeSqft") ?? undefined,
      rooms: pick<number | null>("rooms") ?? undefined,
      bathrooms: pick<number | null>("bathrooms") ?? undefined,
      laundryRooms: pick<number | null>("laundryRooms") ?? undefined,
      kitchens: pick<number | null>("kitchens") ?? undefined,
      monthlyRent: pick<number | null>("monthlyRent") ?? undefined,
      dailyRent: pick<number | null>("dailyRent") ?? undefined,
      weeklyRent: pick<number | null>("weeklyRent") ?? undefined,
      biAnnualRent: pick<number | null>("biAnnualRent") ?? undefined,
      annualRent: pick<number | null>("annualRent") ?? undefined,
      usagePurpose: pick<string | null>("usagePurpose") ?? undefined,
      serviceChargeOverride: pick<number | null>("serviceChargeOverride") ?? undefined,
      electricityMeterSerial: pick<string | null>("electricityMeterSerial") ?? undefined,
      waterMeterSerial: pick<string | null>("waterMeterSerial") ?? undefined,
    }),
  };
}

export const createUnitsBulk = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const buildingId = resolveBuildingId(req);
    if (!buildingId) {
      return res.status(400).json({ success: false, error: "Building ID required" });
    }
    if (denyIfManagerBuildingDenied(req, res, buildingId)) return;

    const building = await prisma.building.findFirst({
      where: { id: buildingId, companyId, isDeleted: false },
      select: { id: true, floors: true },
    });

    if (!building) {
      return res.status(404).json({ success: false, error: "Building not found" });
    }

    if (building.floors == null) {
      return res.status(400).json({
        success: false,
        error:
          "Set the building’s total floor count before adding units (edit the building).",
      });
    }

    const parsed = bulkUnitCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const { defaults, pattern, units: explicitUnits, skipExisting } = parsed.data;
    const maxFloors = building.floors as number;

    const inputRows: BulkUnitScalarInput[] = [];
    if (pattern) {
      inputRows.push(
        ...expandBulkUnitPattern(pattern).map((unitNumber) => ({ unitNumber })),
      );
    }
    if (explicitUnits?.length) {
      inputRows.push(...explicitUnits);
    }

    const unitNumbersSeen = new Set<string>();
    const merged: Array<
      ReturnType<typeof unitScalarCreateData> & {
        facilityId?: string;
        unitTypeId?: string;
      }
    > = [];

    for (let i = 0; i < inputRows.length; i++) {
      const row = inputRows[i];
      const unitNumber = row.unitNumber.trim();
      if (unitNumbersSeen.has(unitNumber)) {
        return res.status(400).json({
          success: false,
          error: `Duplicate unit number in batch: ${unitNumber}`,
        });
      }
      unitNumbersSeen.add(unitNumber);

      const mergedRow = mergeBulkUnitRow(row, defaults, `Row ${i + 1}`);
      if (!mergedRow.ok) {
        return res.status(400).json({ success: false, error: mergedRow.error });
      }

      const floorNumber = mergedRow.data.floorNumber;
      if (floorNumber < 1 || floorNumber > maxFloors) {
        return res.status(400).json({
          success: false,
          error: `Row ${i + 1}: floor must be between 1 and ${maxFloors}`,
        });
      }

      const facilityId = row.facilityId ?? defaults?.facilityId;
      if (facilityId) {
        const facilityOk = await assertFacilityInCompany(facilityId, companyId);
        if (!facilityOk.ok) {
          return res.status(400).json({
            success: false,
            error: `Row ${i + 1}: ${facilityOk.message}`,
          });
        }
      }

      const unitTypeId = row.unitTypeId ?? defaults?.unitTypeId;
      let catalogTypeName: string | undefined;
      if (unitTypeId) {
        const typeOk = await assertUnitTypeInCompany(unitTypeId, companyId);
        if (!typeOk.ok) {
          return res.status(400).json({
            success: false,
            error: `Row ${i + 1}: ${typeOk.message}`,
          });
        }
        catalogTypeName = typeOk.unitType.name;
      }

      merged.push({
        ...mergedRow.data,
        ...(catalogTypeName && mergedRow.data.unitType === "Other"
          ? { unitType: catalogTypeName }
          : {}),
        ...(facilityId ? { facilityId } : {}),
        ...(unitTypeId ? { unitTypeId } : {}),
      });
    }

    const numbersToCreate = merged.map((m) => m.unitNumber);
    const existingInBuilding = await prisma.unit.findMany({
      where: {
        buildingId,
        companyId,
        isDeleted: false,
        unitNumber: { in: numbersToCreate },
      },
      select: { unitNumber: true },
    });
    const existingSet = new Set(existingInBuilding.map((u) => u.unitNumber));
    const skipped = [...existingSet]
      .sort()
      .map((unitNumber) => ({
        unitNumber,
        reason: "Unit number already exists in this building",
      }));

    const toCreate = skipExisting
      ? merged.filter((m) => !existingSet.has(m.unitNumber))
      : merged;

    if (!skipExisting && skipped.length > 0) {
      return res.status(409).json({
        success: false,
        error: "One or more unit numbers already exist in this building.",
        conflictingUnitNumbers: skipped.map((s) => s.unitNumber),
      });
    }

    if (toCreate.length === 0) {
      return res.status(409).json({
        success: false,
        error: "No units to create — all unit numbers already exist in this building.",
        skipped,
      });
    }

    try {
      await checkPlanLimit(companyId, "units", toCreate.length);
    } catch (e) {
      if (e instanceof PlanLimitError) {
        return res.status(403).json({
          success: false,
          error: e.message,
          code: e.code,
          limit: e.limit,
          current: e.current,
        planName: e.planName,
        requested: e.requested,
        });
      }
      throw e;
    }

    try {
      // Phase 0 step 3 (ADR-006): the Units belong to their Building's Property.
      const propertyId = await ensureBuildingProperty(prisma as unknown as BackfillClient, buildingId);
      // Phase 0 step 9 (ADR-005): each new Unit gets its pm RentalProfile in the same transaction;
      // the Unit columns are the ADR-018 mirror (unit-rental-compat.ts).
      const created = await prisma.$transaction(async (tx) => {
        const out: Prisma.UnitGetPayload<{ include: typeof unitFacilityInclude }>[] = [];
        for (const m of toCreate) {
          const unit = await tx.unit.create({
            data: {
              ...m,
              companyId,
              buildingId,
              ...(propertyId ? { propertyId } : {}),
            },
            include: unitFacilityInclude,
          });
          await createRentalProfileForNewUnit(tx, unit, splitRentalFields(m).rental);
          out.push(unit);
        }
        return out;
      });

      await createAuditLog({
        action: "CREATE",
        entityType: "UNIT",
        entityId: created[0]?.id ?? "",
        newData: {
          count: created.length,
          unitNumbers: created.map((u) => u.unitNumber),
          skipped: skipped.length > 0 ? skipped : undefined,
        },
        description: `Bulk created ${created.length} units`,
        ipAddress: req.ip,
        userAgent: req.get("User-Agent"),
        userId: req.user?.id,
        userName: req.user?.name,
        userEmail: req.user?.email,
        userRole: req.user?.role,
        companyId,
        metadata: { buildingId, bulk: true },
      });

      const message =
        skipped.length > 0
          ? `${created.length} units created, ${skipped.length} skipped`
          : `${created.length} units created successfully`;

      return res.status(201).json({
        success: true,
        data: { created, skipped },
        message,
      });
    } catch (e: unknown) {
      if (isUniqueConstraintViolation(e)) {
        return res.status(409).json({
          success: false,
          error:
            "One or more unit numbers already exist in this building.",
        });
      }
      throw e;
    }
  } catch (error) {
    logger.error("Error bulk creating units:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to create units",
    });
  }
};

export const updateUnit = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const buildingId = resolveBuildingId(req);
    const { unitId } = req.params;
    if (!buildingId || !unitId) {
      return res.status(400).json({ success: false, error: "IDs required" });
    }
    if (denyIfManagerBuildingDenied(req, res, buildingId)) return;

    const parsed = unitUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await prisma.unit.findFirst({
      where: {
        id: unitId,
        buildingId,
        companyId,
        isDeleted: false,
      },
    });

    if (!existing) {
      return res.status(404).json({ success: false, error: "Unit not found" });
    }

    const building = await prisma.building.findFirst({
      where: { id: buildingId, companyId, isDeleted: false },
      select: { floors: true },
    });

    if (!building) {
      return res.status(404).json({ success: false, error: "Building not found" });
    }

    const body = parsed.data;

    const floorToApply =
      body.floorNumber !== undefined ? body.floorNumber : existing.floorNumber;

    const floorError = validateUnitFloor(floorToApply, building.floors);
    if (floorError) {
      return res.status(400).json({ success: false, error: floorError });
    }

    if (body.facilityId !== undefined && body.facilityId !== null) {
      const facilityOk = await assertFacilityInCompany(
        body.facilityId,
        companyId,
      );
      if (!facilityOk.ok) {
        return res.status(400).json({ success: false, error: facilityOk.message });
      }
    }

    let catalogTypeName: string | undefined;
    if (body.unitTypeId) {
      const typeOk = await assertUnitTypeInCompany(body.unitTypeId, companyId);
      if (!typeOk.ok) {
        return res.status(400).json({ success: false, error: typeOk.message });
      }
      catalogTypeName = typeOk.unitType.name;
    }

    try {
      const scalars = unitScalarUpdateData({
        ...body,
        ...(catalogTypeName && body.unitType === undefined
          ? { unitType: catalogTypeName }
          : {}),
      });
      // Phase 0 step 9 (ADR-005): the changed rental fields go to pm's RentalProfile in the same
      // transaction; the Unit columns are the ADR-018 mirror (unit-rental-compat.ts).
      const updated = await prisma.$transaction(async (tx) => {
        const row = await tx.unit.update({
          where: { id: unitId },
          data: {
            ...scalars,
            ...(body.facilityId !== undefined && { facilityId: body.facilityId }),
            ...(body.unitTypeId !== undefined && { unitTypeId: body.unitTypeId }),
          },
          include: unitFacilityInclude,
        });
        await handRentalFieldsToPm(tx, row, splitRentalFields(scalars).rental);
        return row;
      });

      await createAuditLog({
        action: "UPDATE",
        entityType: "UNIT",
        entityId: unitId,
        oldData: existing,
        newData: updated,
        description: `Updated unit ${updated.unitNumber}`,
        ipAddress: req.ip,
        userAgent: req.get("User-Agent"),
        userId: req.user?.id,
        userName: req.user?.name,
        userEmail: req.user?.email,
        userRole: req.user?.role,
        companyId,
        metadata: { buildingId },
      });

      return res.status(200).json({
        success: true,
        data: withDerivedOccupancy(updated),
        message: "Unit updated successfully",
      });
    } catch (e: unknown) {
      if (isUniqueConstraintViolation(e)) {
        return res.status(409).json({
          success: false,
          error: "A unit with this number already exists in this building.",
        });
      }
      throw e;
    }
  } catch (error) {
    logger.error("Error updating unit:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update unit",
    });
  }
};

export const deleteUnit = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const buildingId = resolveBuildingId(req);
    const { unitId } = req.params;
    if (!buildingId || !unitId) {
      return res.status(400).json({ success: false, error: "IDs required" });
    }
    if (denyIfManagerBuildingDenied(req, res, buildingId)) return;

    const existing = await prisma.unit.findFirst({
      where: {
        id: unitId,
        buildingId,
        companyId,
        isDeleted: false,
      },
    });

    if (!existing) {
      return res.status(404).json({ success: false, error: "Unit not found" });
    }

    const ownershipCount = await prisma.ownership.count({
      where: { unitId, isDeleted: false },
    });

    const maintenanceCount = await prisma.maintenanceRequest.count({
      where: { unitId, isDeleted: false },
    });

    if (ownershipCount > 0 || maintenanceCount > 0) {
      return res.status(400).json({
        success: false,
        error: `Cannot delete unit: active ownerships (${ownershipCount}) or maintenance records (${maintenanceCount}).`,
      });
    }

    await prisma.unit.update({
      where: { id: unitId },
      data: { isDeleted: true },
    });

    await createAuditLog({
      action: "DELETE",
      entityType: "UNIT",
      entityId: unitId,
      oldData: existing,
      description: `Deleted unit ${existing.unitNumber}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: { buildingId },
    });

    return res.status(200).json({
      success: true,
      message: "Unit deleted successfully",
    });
  } catch (error) {
    logger.error("Error deleting unit:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to delete unit",
    });
  }
};
