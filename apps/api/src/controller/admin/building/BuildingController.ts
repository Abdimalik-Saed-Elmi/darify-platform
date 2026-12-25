import { Request as ExpressRequest, Response } from "express";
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
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { resolveBuildingId } from "@/utils/building-access";
import { denyIfManagerBuildingDenied, documentIdsInBuildings, managerUnitIdsOutsidePm } from "@/utils/manager-scope";
import { buildingListQuerySchema } from "@/validation/admin/building/BuildingValidation";
import { getDashboardFinancials } from "@/services/report/dashboard-financials.service";
// ----- brief 17 -----
import { BuildingNotFoundError } from "@/business/core/building-role.service";
import { readBuildingLocation } from "@/business/core/address/building-pin.service";
// ----- end brief 17 -----
import {
  BUILDING_ADDRESS_ID_OMIT,
  rebuildBuildingAddressFields,
} from "@/business/core/address/building-address-compat";

// ----- brief 17 (owner's ruling: uploaded building photographs render as broken images) -----
// The function now lives in src/utils/uploaded-image-url.ts (the unit photographs use it too); it is
// re-exported here under the same name so existing imports and tests are unchanged.
import { browserUrlForUploadedImage } from "@/utils/uploaded-image-url";
import { recordIdPattern } from "@/utils/record-id";
export { browserUrlForUploadedImage };
// ----- end brief 17 -----

// #109: autoGenerateBuildingUnits and buildingDataFromBody left with createBuilding for NestJS
// (src/business/core/building: PrismaBuildingRepository.generateUnits, domain registrationColumns).

// ----- brief 17 -----
const OBJECT_ID = recordIdPattern(/^[a-f0-9]{24}$/i);
// #109: pinRefusal (the create's pin refusal) left with createBuilding.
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
    const managed = req.managerScope && (await documentIdsInBuildings({ buildingId }, req.managerScope.buildingIds));

    const building = await prisma.building.findFirst({
      where: {
        id: buildingId,
        companyId,
        isDeleted: false,
      },
      omit: BUILDING_ADDRESS_ID_OMIT,
      include: {
        staffAssignments: {
          // A manager picks a request's assignee from these: the people GET /branches/:branchId/users gives an administrator.
          where: { isDeleted: false, isActive: true, ...(managed && { user: { companyId, isDeleted: false } }) },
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
          where: { isDeleted: false, ...(managed && { id: { in: managed } }) },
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

// #109: createBuilding (POST /buildings) is served by NestJS (src/business/core/building, CreateBuilding); its
// registration on the legacy /branches alias is retired by the owner's ruling of 6 Dec.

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

// #107: deleteBuilding moved to NestJS - src/business/core/building/application/delete-building.ts.

// #107: toggleBuildingStatus moved to NestJS - src/business/core/building/application/toggle-building-status.ts.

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
        unitsByOccupancy: {
          rented: occupancyCounts.rented,
          ownerOccupied: occupancyCounts.ownerOccupied,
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
