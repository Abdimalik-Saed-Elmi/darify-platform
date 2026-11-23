import { Request as ExpressRequest, Response } from "express";
import { createRentalProfileForNewUnit } from "@/areas/core/unit-rental-compat";
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import {
  countUnitsByOccupancy,
  unitsByStatusFromCounts,
} from "@/services/unit-occupancy.service";
import {
  LeaseStatus,
  MaintenanceStatus,
  UserRole,
} from "@prisma/client";
import logger from "@/utils/logger";
import { createAuditLog } from "@/lib/audit-log-writer";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { resolveBuildingId } from "@/utils/building-access";
import { denyIfManagerBuildingDenied, managerUnitIdsOutsidePm } from "@/utils/manager-scope";
import { checkPlanLimit, PlanLimitError } from "@/utils/plan-limits";
import {
  buildingCreateSchema,
  buildingListQuerySchema,
  buildingUpdateSchema,
} from "@/validation/admin/building/BuildingValidation";
import { getDashboardFinancials } from "@/services/report/dashboard-financials.service";
import { uploadFile, DocumentType } from "@/lib/digitalocean-spaces";
import {
  createPropertyForBuildingTx,
  syncBuildingPropertyDeletedFlag,
} from "@/areas/core/property/property.service";
import type { BackfillClient } from "@/areas/core/property/property-backfill";
import { createBuildingAddressTx, syncBuildingAddress } from "@/areas/core/address/address.service";
// ----- brief 17 -----
import { BuildingNotFoundError } from "@/areas/core/building-role.service";
import {
  applyBuildingPin,
  readBuildingLocation,
  setAddressPin,
  validateBuildingPin,
  PinInvalidError,
  PinOutOfCountryError,
  type BuildingPinInput,
} from "@/areas/core/address/building-pin.service";
// ----- end brief 17 -----
import {
  BUILDING_ADDRESS_ID_OMIT,
  rebuildBuildingAddressFields,
} from "@/areas/core/address/building-address-compat";
import {
  generateUnitsFromConfig,
  totalUnitsFromPerFloor,
  type UnitNumberingScheme,
} from "@/utils/unit-numbering";

// ----- brief 17 (owner's ruling: uploaded building photographs render as broken images) -----
// The function now lives in src/utils/uploaded-image-url.ts (the unit photographs use it too); it is
// re-exported here under the same name so existing imports and tests are unchanged.
import { browserUrlForUploadedImage } from "@/utils/uploaded-image-url";
export { browserUrlForUploadedImage };
// ----- end brief 17 -----

function getUploadedFiles(req: Request): Express.Multer.File[] {
  const rawFiles = req.files as
    | Express.Multer.File[]
    | { [fieldname: string]: Express.Multer.File[] }
    | undefined;
  if (!rawFiles) return [];
  if (Array.isArray(rawFiles)) return rawFiles;
  return Object.values(rawFiles).flat();
}

async function autoGenerateBuildingUnits(
  buildingId: string,
  propertyId: string,
  companyId: string,
  floors: number,
  config: {
    unitPrefix?: string;
    numberingScheme?: UnitNumberingScheme;
    startNumber?: number;
    padLength?: number;
    unitsPerFloor?: number[];
    totalUnits?: number;
    defaultFloor?: number;
    defaultSizeSqft?: number;
    defaultMonthlyRent?: number;
  },
) {
  let unitsPerFloor: number[];

  if (config.unitsPerFloor && config.unitsPerFloor.length > 0) {
    unitsPerFloor = [...config.unitsPerFloor.slice(0, floors)];
    while (unitsPerFloor.length < floors) unitsPerFloor.push(0);
  } else if (config.totalUnits && config.totalUnits > 0) {
    const defaultFloor = config.defaultFloor ?? 1;
    if (defaultFloor < 1 || defaultFloor > floors) {
      throw new Error(`Default floor must be between 1 and ${floors}`);
    }
    unitsPerFloor = Array(floors).fill(0);
    unitsPerFloor[defaultFloor - 1] = config.totalUnits;
  } else {
    throw new Error("No units to generate — set per-floor unit counts or total units");
  }

  const generated = generateUnitsFromConfig({
    numberingScheme: config.numberingScheme ?? "sequential",
    unitPrefix: config.unitPrefix?.trim() ?? "",
    startNumber: config.startNumber ?? 1,
    padLength: config.padLength ?? 0,
    unitsPerFloor,
  });

  if (generated.length === 0) {
    throw new Error("No units to generate — set per-floor unit counts");
  }
  if (generated.length > 500) {
    throw new Error("Maximum 500 units per auto-generation batch");
  }

  const sizeSqm = config.defaultSizeSqft;
  const monthlyRent = config.defaultMonthlyRent;

  const rows = generated.map((unit) => ({
    unitNumber: unit.unitNumber,
    floorNumber: unit.floorNumber,
    unitType: "Other",
    companyId,
    buildingId,
    propertyId,
    ...(sizeSqm != null ? { sizeSqm } : {}),
    ...(monthlyRent != null ? { monthlyRent } : {}),
  }));

  // Phase 0 step 9 (ADR-005): every new Unit gets its pm RentalProfile, in the same transaction as
  // the Units (ledger review S7, D4), so no Unit can exist without one. The monthlyRent column is
  // the ADR-018 mirror (unit-rental-compat.ts).
  await prisma.$transaction(async (tx) => {
    await tx.unit.createMany({ data: rows });
    const created = await tx.unit.findMany({
      where: { companyId, buildingId, unitNumber: { in: rows.map((r) => r.unitNumber) } },
      select: { id: true, companyId: true },
    });
    for (const unit of created) {
      await createRentalProfileForNewUnit(tx, unit, monthlyRent != null ? { monthlyRent } : {});
    }
  });
  return generated.length;
}

function buildingDataFromBody(body: ReturnType<typeof buildingCreateSchema.parse>) {
  const street = body.streetAddress ?? body.address;
  const floors =
    body.floors ??
    (body.autoGenerate?.defaultFloor != null
      ? Math.max(body.autoGenerate.defaultFloor, 1)
      : 1);

  return {
    name: body.name,
    code: body.code ?? null,
    description: body.description ?? null,
    buildingKind: body.buildingKind ?? undefined,
    location: body.location ?? null,
    address: street ?? null,
    streetAddress: body.streetAddress ?? body.address ?? null,
    city: body.city ?? null,
    state: body.state ?? null,
    postalCode: body.postalCode ?? null,
    country: body.country ?? null,
    phone: body.phone ?? null,
    email:
      body.email === undefined || body.email === ""
        ? null
        : String(body.email).trim(),
    floors,
    totalUnits: body.totalUnits ?? null,
    yearBuilt: body.yearBuilt ?? null,
    yearRenovated: body.yearRenovated ?? null,
    parkingSpaces: body.parkingSpaces ?? null,
    propertyManager: body.propertyManager ?? null,
    managerPhone: body.managerPhone ?? null,
    managerEmail: body.managerEmail ?? null,
    notes: body.notes ?? null,
    amenities: body.amenities ?? [],
    isHeadOffice: body.isHeadOffice ?? false,
  };
}

// ----- brief 17 -----
const OBJECT_ID = /^[a-f0-9]{24}$/i;

/** A refused pin as the 400 it is (the words and the code); null when the error is not a pin refusal. */
function pinRefusal(e: unknown, res: Response) {
  if (e instanceof PinOutOfCountryError || e instanceof PinInvalidError) {
    return res.status(400).json({ success: false, error: e.message, code: e.code });
  }
  return null;
}
// ----- end brief 17 -----

interface Request extends ExpressRequest {
  user?: {
    id: string;
    email: string;
    role: string;
    companyId?: string;
    name?: string;
  };
}

function resourceLabel(req: Request): "Branch" | "Building" {
  return req.originalUrl.includes("/branches") ? "Branch" : "Building";
}

function usersFromStaffAssignments(
  assignments: Array<{ user: { id: string; name: string; email: string; role: UserRole; isActive: boolean } }>,
) {
  return [
    ...new Map(assignments.map((a) => [a.user.id, a.user])).values(),
  ];
}

export const getAllBuildings = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = buildingListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const { search, buildingKind, isActive, page = 1, limit = 50 } =
      parsed.data;
    const skip = (page - 1) * limit;

    const where: Prisma.BuildingWhereInput = {
      companyId,
      isDeleted: false,
      ...(buildingKind ? { buildingKind } : {}),
      ...(isActive !== undefined ? { isActive } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { city: { contains: search, mode: "insensitive" } },
              { address: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };
    if (req.managerScope?.buildingIds?.length) {
      where.id = { in: req.managerScope.buildingIds };
    }
    // Brief 17: a manager's unit and owner counts are of the Units in Property Management. Empty for an
    // administrator and for Buildings with no Property Management period: the queries are then today's.
    const outsidePm = await managerUnitIdsOutsidePm(req);
    const inPmOnly = outsidePm.length ? { id: { notIn: outsidePm } } : {};

    const buildings = await prisma.building.findMany({
      where,
      omit: BUILDING_ADDRESS_ID_OMIT,
      include: {
        staffAssignments: {
          where: { isDeleted: false, isActive: true },
          select: {
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                role: true,
                isActive: true,
              },
            },
          },
        },
        units: {
          where: { isDeleted: false, ...inPmOnly },
          select: { id: true },
        },
      },
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    });

    // Address fields come from each Building's Address (ADR-029, ADR-018 shim).
    await rebuildBuildingAddressFields(prisma, buildings);

    const formatted = await Promise.all(
      buildings.map(async (b) => {
        const users = usersFromStaffAssignments(b.staffAssignments);
        const propertyOwners = await prisma.user.count({
          where: {
            companyId,
            role: UserRole.PROPERTY_OWNER,
            isDeleted: false,
            ownerships: {
              some: {
                isDeleted: false,
                isActive: true,
                ...(outsidePm.length ? { unitId: { notIn: outsidePm } } : {}),
                unit: { buildingId: b.id, isDeleted: false },
              },
            },
          },
        });
        return {
          ...b,
          metrics: {
            totalUsers: users.length,
            activeUsers: users.filter((u) => u.isActive).length,
            totalUnits: b.units.length,
            propertyOwners,
            totalWarehouses: 0,
          },
        };
      }),
    );

    return res.status(200).json({
      success: true,
      data: formatted,
    });
  } catch (error) {
    logger.error("Error fetching buildings:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch buildings",
    });
  }
};

export const getBuildingById = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const buildingId = resolveBuildingId(req);
    if (!buildingId) {
      return res.status(400).json({ success: false, error: "ID required" });
    }
    if (denyIfManagerBuildingDenied(req, res, buildingId)) return;
    // Brief 17: for a manager, the Building's Units are the ones in Property Management (see getAllBuildings).
    const outsidePm = await managerUnitIdsOutsidePm(req);
    const inPmOnly = outsidePm.length ? { id: { notIn: outsidePm } } : {};

    const building = await prisma.building.findFirst({
      where: {
        id: buildingId,
        companyId,
        isDeleted: false,
      },
      omit: BUILDING_ADDRESS_ID_OMIT,
      include: {
        staffAssignments: {
          where: { isDeleted: false, isActive: true },
          select: {
            id: true,
            role: true,
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                role: true,
                phone: true,
                isActive: true,
              },
            },
          },
        },
        units: { where: { isDeleted: false, ...inPmOnly }, select: { id: true } },
        documents: {
          where: { isDeleted: false },
          select: {
            id: true,
            name: true,
            fileName: true,
            description: true,
            type: true,
            url: true,
            fileSize: true,
            fileType: true,
            uploadedAt: true,
          },
          orderBy: { uploadedAt: "desc" },
        },
      },
    });

    if (!building) {
      const label = resourceLabel(req);
      return res.status(404).json({
        success: false,
        error: `${label} not found`,
      });
    }

    // Address fields come from the Building's Address (ADR-029, ADR-018 shim).
    await rebuildBuildingAddressFields(prisma, [building]);

    return res.status(200).json({
      success: true,
      data: building,
    });
  } catch (error) {
    logger.error("Error fetching building:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch building",
    });
  }
};

export const createBuilding = async (req: Request, res: Response) => {
  try {
    if (req.managerScope) {
      return res.status(403).json({
        success: false,
        error: "Building managers cannot create buildings",
        code: "MANAGER_CREATE_BUILDING_FORBIDDEN",
      });
    }

    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = buildingCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const body = parsed.data;
    const label = resourceLabel(req);

    try {
      await checkPlanLimit(companyId, "buildings");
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

    if (body.isHeadOffice) {
      const existingHeadOffice = await prisma.building.findFirst({
        where: {
          companyId,
          isHeadOffice: true,
          isDeleted: false,
        },
      });

      if (existingHeadOffice) {
        return res.status(400).json({
          success: false,
          error: "Company already has a head office building",
        });
      }
    }

    // ----- brief 17 -----
    // A refused pin is refused before anything is saved.
    if (body.pin) {
      try {
        await validateBuildingPin(companyId, body.pin as BuildingPinInput, body.country);
      } catch (e) {
        const refused = pinRefusal(e, res);
        if (refused) return refused;
        throw e;
      }
    }
    // ----- end brief 17 -----

    const emailClean =
      body.email === undefined || body.email === ""
        ? null
        : String(body.email).trim();

    if (body.autoGenerate?.enabled) {
      const floors =
        body.floors ??
        (body.autoGenerate.unitsPerFloor?.length
          ? body.autoGenerate.unitsPerFloor.length
          : body.autoGenerate.defaultFloor != null
            ? Math.max(body.autoGenerate.defaultFloor, 1)
            : 1);

      const perFloorTotal = body.autoGenerate.unitsPerFloor
        ? totalUnitsFromPerFloor(body.autoGenerate.unitsPerFloor)
        : 0;

      if (!body.totalUnits && perFloorTotal < 1) {
        return res.status(400).json({
          success: false,
          error:
            "Total units or per-floor unit counts are required to auto-generate apartments",
        });
      }

      if (!body.floors || body.floors < 1) {
        return res.status(400).json({
          success: false,
          error: "Building floor count is required for auto-generation",
        });
      }

      const unitCount = perFloorTotal > 0 ? perFloorTotal : (body.totalUnits ?? 0);
      if (unitCount > 500) {
        return res.status(400).json({
          success: false,
          error: "Maximum 500 units per auto-generation batch",
        });
      }

      try {
        await checkPlanLimit(companyId, "units", unitCount);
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
    }

    const buildingData = buildingDataFromBody(body);

    // Phase 0 step 3 (ADR-006): a new Building gets its own Property, as the backfill gave every
    // existing one. propertyId is not in the response (FROZEN_RESPONSE_OMIT, ADR-018).
    // Phase 0 step 4 (ADR-029): and its Address, from the same values as its old address fields.
    const { building, propertyId } = await prisma.$transaction(async (tx) => {
      const propertyId = await createPropertyForBuildingTx(tx, { companyId, name: buildingData.name });
      const addressId = await createBuildingAddressTx(tx, { companyId, ...buildingData });
      // brief 17: the pin goes on the Address, in the same transaction.
      if (body.pin) await setAddressPin(tx, companyId, addressId, body.pin as BuildingPinInput);
      const building = await tx.building.create({
        data: {
          ...buildingData,
          buildingKind: body.buildingKind ?? undefined,
          email: emailClean,
          isActive: true,
          companyId,
          propertyId,
          addressId,
        },
        omit: BUILDING_ADDRESS_ID_OMIT,
      });
      return { building, propertyId };
    });
    // Address fields come from the Building's Address (ADR-029, ADR-018 shim).
    await rebuildBuildingAddressFields(prisma, [building]);

    let unitsCreated = 0;
    if (body.autoGenerate?.enabled) {
      unitsCreated = await autoGenerateBuildingUnits(
        building.id,
        propertyId,
        companyId,
        buildingData.floors ?? 1,
        {
          unitPrefix: body.autoGenerate.unitPrefix,
          numberingScheme: body.autoGenerate.numberingScheme,
          startNumber: body.autoGenerate.startNumber,
          padLength: body.autoGenerate.padLength,
          unitsPerFloor: body.autoGenerate.unitsPerFloor,
          totalUnits: body.totalUnits,
          defaultFloor: body.autoGenerate.defaultFloor,
          defaultSizeSqft: body.autoGenerate.defaultSizeSqft,
          defaultMonthlyRent: body.autoGenerate.defaultMonthlyRent,
        },
      );
    }

    await createAuditLog({
      action: "CREATE",
      entityType: "BUILDING",
      entityId: building.id,
      newData: building,
      description: `Created building: ${building.name}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: {
        buildingName: building.name,
        isHeadOffice: building.isHeadOffice,
        unitsAutoGenerated: unitsCreated,
      },
    });

    return res.status(201).json({
      success: true,
      data: building,
      message: `${label} created successfully`,
      unitsCreated,
    });
  } catch (error) {
    logger.error("Error creating building:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to create building",
    });
  }
};

export const updateBuilding = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const buildingId = resolveBuildingId(req);
    if (!buildingId) {
      return res.status(400).json({ success: false, error: "ID required" });
    }
    if (denyIfManagerBuildingDenied(req, res, buildingId)) return;

    const parsed = buildingUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const body = parsed.data;
    const label = resourceLabel(req);

    const existing = await prisma.building.findFirst({
      where: {
        id: buildingId,
        companyId,
        isDeleted: false,
      },
    });

    if (!existing) {
      return res.status(404).json({
        success: false,
        error: `${label} not found`,
      });
    }

    if (body.isHeadOffice === true) {
      const otherHead = await prisma.building.findFirst({
        where: {
          companyId,
          isHeadOffice: true,
          isDeleted: false,
          id: { not: buildingId },
        },
      });
      if (otherHead) {
        return res.status(400).json({
          success: false,
          error: "Company already has a head office building",
        });
      }
    }

    // ----- brief 17 -----
    // A refused pin is refused before anything is saved. The country it is checked against is the one
    // the building will have after this call.
    if (body.pin) {
      try {
        await validateBuildingPin(companyId, body.pin as BuildingPinInput, body.country !== undefined ? body.country : existing.country);
      } catch (e) {
        const refused = pinRefusal(e, res);
        if (refused) return refused;
        throw e;
      }
    }
    // ----- end brief 17 -----

    const emailPatch =
      body.email !== undefined
        ? body.email === "" || body.email === undefined
          ? null
          : String(body.email).trim()
        : undefined;

    const managerEmailPatch =
      body.managerEmail !== undefined
        ? body.managerEmail === "" || body.managerEmail === undefined
          ? null
          : String(body.managerEmail).trim()
        : undefined;

    const streetPatch =
      body.streetAddress !== undefined
        ? body.streetAddress
        : body.address !== undefined
          ? body.address
          : undefined;

    const updated = await prisma.building.update({
      where: { id: buildingId },
      data: {
        ...(body.name !== undefined && { name: body.name }),
        ...(body.code !== undefined && { code: body.code ?? null }),
        ...(body.description !== undefined && {
          description: body.description ?? null,
        }),
        ...(body.buildingKind !== undefined && {
          buildingKind: body.buildingKind,
        }),
        ...(body.location !== undefined && { location: body.location ?? null }),
        ...(streetPatch !== undefined && {
          address: streetPatch ?? null,
          streetAddress: streetPatch ?? null,
        }),
        ...(body.city !== undefined && { city: body.city ?? null }),
        ...(body.state !== undefined && { state: body.state ?? null }),
        ...(body.postalCode !== undefined && {
          postalCode: body.postalCode ?? null,
        }),
        ...(body.country !== undefined && { country: body.country ?? null }),
        ...(body.phone !== undefined && { phone: body.phone ?? null }),
        ...(emailPatch !== undefined && { email: emailPatch }),
        ...(body.floors !== undefined && { floors: body.floors }),
        ...(body.totalUnits !== undefined && {
          totalUnits: body.totalUnits ?? null,
        }),
        ...(body.yearBuilt !== undefined && {
          yearBuilt: body.yearBuilt ?? null,
        }),
        ...(body.yearRenovated !== undefined && {
          yearRenovated: body.yearRenovated ?? null,
        }),
        ...(body.parkingSpaces !== undefined && {
          parkingSpaces: body.parkingSpaces ?? null,
        }),
        ...(body.propertyManager !== undefined && {
          propertyManager: body.propertyManager ?? null,
        }),
        ...(body.managerPhone !== undefined && {
          managerPhone: body.managerPhone ?? null,
        }),
        ...(managerEmailPatch !== undefined && {
          managerEmail: managerEmailPatch,
        }),
        ...(body.notes !== undefined && { notes: body.notes ?? null }),
        ...(body.amenities !== undefined && { amenities: body.amenities }),
        ...(body.imageUrl !== undefined && { imageUrl: body.imageUrl ?? null }),
        ...(body.isActive !== undefined && { isActive: body.isActive }),
        ...(body.isHeadOffice !== undefined && {
          isHeadOffice: body.isHeadOffice,
        }),
      },
      omit: BUILDING_ADDRESS_ID_OMIT,
    });
    // The old address fields are written above as before; the Address is kept equal to them
    // (ADR-029), and the response reads it back through the ADR-018 shim.
    await syncBuildingAddress(prisma as unknown as BackfillClient, buildingId);
    await rebuildBuildingAddressFields(prisma, [updated]);
    // brief 17: a pin in the body sets, replaces (a reading) or clears (null) the pin on the Address; absent changes nothing.
    const pinChange =
      body.pin !== undefined
        ? await applyBuildingPin(prisma, { companyId, buildingId, pin: body.pin as BuildingPinInput | null, scope: req.managerScope })
        : null;

    await createAuditLog({
      action: "UPDATE",
      entityType: "BUILDING",
      entityId: buildingId,
      oldData: existing,
      newData: updated,
      description: `Updated building: ${existing.name}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: {
        updatedFields: Object.keys(req.body),
        ...(pinChange ? { pin: pinChange } : {}),
      },
    });

    return res.status(200).json({
      success: true,
      data: updated,
      message: `${label} updated successfully`,
    });
  } catch (error) {
    logger.error("Error updating building:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update building",
    });
  }
};

// ----- brief 17 -----
/**
 * GET /buildings/:buildingId/location: the building's country, its map pin and the Company's default
 * country (R10-C5, C3). A new read: no existing response changes. Company is the token's; a manager
 * is limited to their buildings (here and again in the service).
 */
export const getBuildingLocation = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const buildingId = resolveBuildingId(req);
    if (typeof buildingId !== "string" || !OBJECT_ID.test(buildingId)) {
      return res.status(404).json({ success: false, error: "Building not found", code: "BUILDING_NOT_FOUND" });
    }
    if (denyIfManagerBuildingDenied(req, res, buildingId)) return;

    const data = await readBuildingLocation(prisma, { companyId, buildingId, scope: req.managerScope });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    if (error instanceof BuildingNotFoundError) {
      return res.status(404).json({ success: false, error: error.message, code: "BUILDING_NOT_FOUND" });
    }
    if (error instanceof Error && error.name === "BuildingAccessDeniedError") {
      return res.status(403).json({ success: false, error: error.message, code: "BUILDING_ACCESS_DENIED" });
    }
    logger.error("Error reading building location:", error);
    return res.status(500).json({ success: false, error: "Failed to read the building's location", code: "INTERNAL_ERROR" });
  }
};
// ----- end brief 17 -----

export const deleteBuilding = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const buildingId = resolveBuildingId(req);
    if (!buildingId) {
      return res.status(400).json({ success: false, error: "ID required" });
    }
    if (denyIfManagerBuildingDenied(req, res, buildingId)) return;

    const label = resourceLabel(req);

    const building = await prisma.building.findFirst({
      where: {
        id: buildingId,
        companyId,
        isDeleted: false,
      },
    });

    if (!building) {
      return res.status(404).json({
        success: false,
        error: `${label} not found`,
      });
    }

    const [userCount, unitCount, maintenanceCount] = await Promise.all([
      prisma.staffAssignment.count({
        where: {
          buildingId,
          isDeleted: false,
          isActive: true,
        },
      }),
      prisma.unit.count({
        where: { buildingId, isDeleted: false },
      }),
      prisma.maintenanceRequest.count({
        where: { buildingId, isDeleted: false },
      }),
    ]);

    if (userCount > 0 || unitCount > 0 || maintenanceCount > 0) {
      return res.status(400).json({
        success: false,
        error: `Cannot delete ${label.toLowerCase()}: remove dependencies first (staff assignments: ${userCount}, units: ${unitCount}, maintenance: ${maintenanceCount}).`,
      });
    }

    await prisma.building.update({
      where: { id: buildingId },
      data: { isDeleted: true },
    });
    // Its Property and Address carry the deleted flag (ADR-030), as the backfills do.
    await syncBuildingPropertyDeletedFlag(prisma, buildingId);
    await syncBuildingAddress(prisma as unknown as BackfillClient, buildingId);

    await createAuditLog({
      action: "DELETE",
      entityType: "BUILDING",
      entityId: buildingId,
      oldData: building,
      description: `Deleted building: ${building.name}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: {
        deletedBuildingName: building.name,
      },
    });

    return res.status(200).json({
      success: true,
      message: `${label} deleted successfully`,
    });
  } catch (error) {
    logger.error("Error deleting building:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to delete building",
    });
  }
};

export const toggleBuildingStatus = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const buildingId = resolveBuildingId(req);
    if (!buildingId) {
      return res.status(400).json({ success: false, error: "ID required" });
    }
    if (denyIfManagerBuildingDenied(req, res, buildingId)) return;

    const label = resourceLabel(req);

    const building = await prisma.building.findFirst({
      where: {
        id: buildingId,
        companyId,
        isDeleted: false,
      },
    });

    if (!building) {
      return res.status(404).json({
        success: false,
        error: `${label} not found`,
      });
    }

    const updated = await prisma.building.update({
      where: { id: buildingId },
      data: { isActive: !building.isActive },
      omit: BUILDING_ADDRESS_ID_OMIT,
    });
    // Address fields come from the Building's Address (ADR-029, ADR-018 shim).
    await rebuildBuildingAddressFields(prisma, [updated]);

    await createAuditLog({
      action: "UPDATE",
      entityType: "BUILDING",
      entityId: buildingId,
      oldData: building,
      newData: updated,
      description: `Toggled building status: ${building.name}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
    });

    return res.status(200).json({
      success: true,
      data: updated,
      message: `${label} ${updated.isActive ? "activated" : "deactivated"}`,
    });
  } catch (error) {
    logger.error("Error toggling building status:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to toggle building status",
    });
  }
};

export const getBuildingReport = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const buildingId = resolveBuildingId(req);
    if (!buildingId) {
      return res.status(400).json({ success: false, error: "ID required" });
    }
    if (denyIfManagerBuildingDenied(req, res, buildingId)) return;
    // Brief 17: for a manager, total units and occupancy are of the Units in Property Management
    // (four of four let, not four of ten). The administrator's building report is unchanged.
    const outsidePm = await managerUnitIdsOutsidePm(req);
    const inPmOnly = outsidePm.length ? { id: { notIn: outsidePm } } : {};

    const label = resourceLabel(req);

    const building = await prisma.building.findFirst({
      where: {
        id: buildingId,
        companyId,
        isDeleted: false,
      },
      omit: BUILDING_ADDRESS_ID_OMIT,
      include: {
        staffAssignments: {
          where: { isDeleted: false, isActive: true },
          select: {
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                role: true,
                isActive: true,
              },
            },
          },
        },
        units: { where: { isDeleted: false, ...inPmOnly }, select: { id: true } },
      },
    });

    if (!building) {
      return res.status(404).json({
        success: false,
        error: `${label} not found`,
      });
    }

    const reportUsers = usersFromStaffAssignments(building.staffAssignments);

    const [
      occupancyCounts,
      maintenanceTotal,
      maintenanceOpen,
      leasesActive,
      financials,
    ] = await Promise.all([
      countUnitsByOccupancy({ buildingId, companyId, isDeleted: false, ...inPmOnly }),
      prisma.maintenanceRequest.count({
        where: {
          buildingId,
          companyId,
          isDeleted: false,
        },
      }),
      prisma.maintenanceRequest.count({
        where: {
          buildingId,
          companyId,
          isDeleted: false,
          status: {
            in: [MaintenanceStatus.OPEN, MaintenanceStatus.IN_PROGRESS],
          },
        },
      }),
      prisma.lease.count({
        where: {
          companyId,
          isDeleted: false,
          status: LeaseStatus.ACTIVE,
          unit: { buildingId, isDeleted: false },
        },
      }),
      getDashboardFinancials({
        companyId,
        buildingIds: [buildingId],
      }),
    ]);

    // Address fields come from the Building's Address (ADR-029, ADR-018 shim).
    await rebuildBuildingAddressFields(prisma, [building]);

    // Occupancy is derived from active Leases, never from Unit.status.
    const unitsByStatus = unitsByStatusFromCounts(occupancyCounts);
    const totalUnits = building.units.length;
    const occupied = occupancyCounts.occupied;
    const occupancyRate =
      totalUnits > 0 ? Math.round((occupied / totalUnits) * 1000) / 1000 : 0;

    const summary = {
      id: building.id,
      name: building.name,
      buildingKind: building.buildingKind,
      floors: building.floors,
      isHeadOffice: building.isHeadOffice,
      isActive: building.isActive,
      address: building.address,
      city: building.city,
      country: building.country,
      phone: building.phone,
      email: building.email,
    };

    const report = {
      branch: summary,
      building: summary,
      metrics: {
        totalUsers: reportUsers.length,
        activeUsers: reportUsers.filter((u) => u.isActive).length,
        usersByRole: {
          GLOBAL_ADMIN: reportUsers.filter(
            (u) => u.role === UserRole.GLOBAL_ADMIN
          ).length,
          ADMIN: reportUsers.filter((u) => u.role === UserRole.ADMIN)
            .length,
          MANAGER: reportUsers.filter((u) => u.role === UserRole.MANAGER)
            .length,
          PROPERTY_OWNER: reportUsers.filter(
            (u) => u.role === UserRole.PROPERTY_OWNER
          ).length,
          TENANT: reportUsers.filter((u) => u.role === UserRole.TENANT).length,
        },
        totalUnits,
        unitsByStatus,
        // One occupancy path (the owner, 23 November 2026, 17:00 section 1): `rented` is the existing
        // name for the one occupied figure and now counts every Unit with a running Lease; renaming
        // it would be a new key, which is the owner's call. This used to begin "`ownerOccupied` is
        // gone from this shape" - written before the ADR-018 reversal in the same commit, and left
        // standing directly above the block that explains why the key STAYS. A reviewer found all
        // three copies. A false sentence in the place a reader looks first is the fault this change
        // set keeps being corrected for.
        unitsByOccupancy: {
          rented: occupancyCounts.occupied,
          /*
           * `ownerOccupied: 0` STAYS, and it is a reversal of my own call (23 November 2026, after an
           * independent review). This is a frozen response (ADR-018) and the proof that no screen
           * changed is that the JSON is identical. The key has ALWAYS emitted 0 - measured: zero
           * owner-occupied rows in every database - so keeping it costs nothing and removing it broke
           * the owner page, which computes `rented + ownerOccupied` and rendered NaN. The key goes
           * when the web app moves, in one cutover.
           */
          ownerOccupied: 0,
          vacant: occupancyCounts.vacant,
        },
        occupancyRate,
        maintenanceTotal,
        maintenanceOpen,
        leasesActive,
        rentCollectedMTD: financials.rentCollectedMTD,
        rentExpectedMTD: financials.rentExpectedMTD,
        collectionRateMTD: financials.collectionRateMTD,
        outstanding: financials.outstanding,
        overdueCount: financials.overdueCount,
        overdueAmount: financials.overdueAmount,
      },
      createdAt: building.createdAt,
      updatedAt: building.updatedAt,
    };

    return res.status(200).json({
      success: true,
      data: report,
    });
  } catch (error) {
    logger.error("Error fetching building report:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch building report",
    });
  }
};

export const uploadBuildingImage = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const buildingId = req.params.buildingId;
    if (!buildingId) {
      return res.status(400).json({ success: false, error: "Building ID required" });
    }
    if (denyIfManagerBuildingDenied(req, res, buildingId)) return;

    const building = await prisma.building.findFirst({
      where: { id: buildingId, companyId, isDeleted: false },
    });
    if (!building) {
      return res.status(404).json({ success: false, error: "Building not found" });
    }

    const file = getUploadedFiles(req).find(
      (f) =>
        f.fieldname === "image" ||
        f.fieldname === "file" ||
        f.fieldname === "logo",
    );
    if (!file) {
      return res.status(400).json({ success: false, error: "No image file uploaded" });
    }

    if (file.size > 5 * 1024 * 1024) {
      return res.status(400).json({
        success: false,
        error: "Building image must be 5MB or smaller",
      });
    }

    const uploadResult = await uploadFile(file, companyId, "LOGO", {
      name: `${building.name} - Cover`,
      description: `Cover image for ${building.name}`,
      uploadedBy: req.user?.id || "system",
      context: "company",
    });

    if (!uploadResult.success || !uploadResult.document) {
      return res.status(500).json({
        success: false,
        error: uploadResult.error || "Failed to upload building image",
      });
    }

    const coverUrl = browserUrlForUploadedImage(uploadResult.document.fileUrl, file);
    const actorId = req.user?.id;
    if (actorId) {
      await prisma.document.create({
        data: {
          name: `${building.name} - Cover`,
          fileName: file.originalname,
          description: `Cover image for ${building.name}`,
          type: "BUILDING_COVER",
          url: coverUrl,
          fileSize: file.size,
          fileType: file.mimetype,
          status: "APPROVED",
          isRequired: false,
          uploadedById: actorId,
          companyId,
          buildingId,
        },
      });
    }

    await prisma.building.update({
      where: { id: buildingId },
      data: { imageUrl: coverUrl },
    });

    return res.status(200).json({
      success: true,
      url: coverUrl,
      message: "Building image uploaded successfully",
    });
  } catch (error) {
    logger.error("Error uploading building image:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to upload building image",
    });
  }
};

export const uploadBuildingGallery = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const buildingId = req.params.buildingId;
    if (!buildingId) {
      return res.status(400).json({ success: false, error: "Building ID required" });
    }
    if (denyIfManagerBuildingDenied(req, res, buildingId)) return;

    const building = await prisma.building.findFirst({
      where: { id: buildingId, companyId, isDeleted: false },
    });
    if (!building) {
      return res.status(404).json({ success: false, error: "Building not found" });
    }

    const files = getUploadedFiles(req).filter(
      (f) =>
        f.fieldname === "gallery" ||
        f.fieldname === "file" ||
        f.fieldname.startsWith("gallery_") ||
        f.fieldname.startsWith("document_"),
    );

    if (files.length === 0) {
      return res.status(400).json({ success: false, error: "No gallery files uploaded" });
    }

    const actorId = req.user?.id;
    if (!actorId) {
      return res.status(401).json({
        success: false,
        error: "Authenticated user is required to upload gallery images",
      });
    }

    const maxGallerySize = 2 * 1024 * 1024;
    const tooLarge = files.find((f) => f.size > maxGallerySize);
    if (tooLarge) {
      return res.status(400).json({
        success: false,
        error: `Each gallery image must be 2MB or smaller (${tooLarge.originalname})`,
      });
    }

    const uploaded: Array<{ id: string; url: string; name: string }> = [];

    for (const file of files) {
      const uploadResult = await uploadFile(file, companyId, "OTHER", {
        name: `${building.name} - Gallery`,
        description: `Gallery image for ${building.name}`,
        uploadedBy: actorId,
        context: "company",
      });

      if (!uploadResult.success || !uploadResult.document) {
        return res.status(500).json({
          success: false,
          error: uploadResult.error || `Failed to upload ${file.originalname}`,
        });
      }

      const doc = await prisma.document.create({
        data: {
          name: file.originalname,
          fileName: file.originalname,
          description: `Gallery image for ${building.name}`,
          type: "BUILDING_GALLERY",
          url: browserUrlForUploadedImage(uploadResult.document.fileUrl, file),
          fileSize: file.size,
          fileType: file.mimetype,
          status: "APPROVED",
          isRequired: false,
          uploadedById: actorId,
          companyId,
          buildingId,
        },
      });

      uploaded.push({ id: doc.id, url: doc.url, name: doc.name });
    }

    return res.status(200).json({
      success: true,
      data: uploaded,
      message: `${uploaded.length} gallery image(s) uploaded successfully`,
    });
  } catch (error) {
    logger.error("Error uploading building gallery:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to upload gallery images",
    });
  }
};
