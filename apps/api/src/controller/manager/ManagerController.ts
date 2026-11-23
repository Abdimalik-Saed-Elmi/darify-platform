import { Response } from "express";
import type { Prisma } from "@prisma/client";
import { LeaseStatus, MaintenanceStatus } from "@prisma/client";
import {
  countUnitsByOccupancy,
  unitsByStatusFromCounts,
} from "@/services/unit-occupancy.service";
import {
  OCCUPANCY_LEASE_SELECT,
  occupancyUnitWhere,
  withDerivedOccupancy,
} from "@/utils/occupancy";
import prisma from "@/lib/prisma";
import {
  BUILDING_ADDRESS_ID_SELECT,
  rebuildBuildingAddressFields,
} from "@/areas/core/address/building-address-compat";
import logger from "@/utils/logger";
import type { AuthRequest } from "@/middlewares/auth";
import {
  getManagerScopeOrRespond,
  narrowManagerBuildingIds,
} from "@/utils/manager-scope";
import { unitIdsOutsidePm } from "@/areas/pm/pm-unit-scope";
import { getDashboardCommunicationSnapshot } from "@/services/sms/sms-analytics.service";
import {
  companyUnitListQuerySchema,
} from "@/validation/admin/unit/UnitCompanyValidation";
import {
  maintenanceCompanyListQuerySchema,
} from "@/validation/admin/building/BuildingValidation";

const RECENT_LIMIT = 10;
const TREND_DAYS = 7;
const ALERT_LIMIT = 8;

const EMPTY_MAINTENANCE_BY_STATUS: Record<MaintenanceStatus, number> = {
  OPEN: 0,
  IN_PROGRESS: 0,
  COMPLETED: 0,
  CANCELLED: 0,
};

type TrendPoint = {
  date: string;
  timestamp: string;
  total: number;
  open: number;
  inProgress: number;
  completed: number;
  cancelled: number;
};

const buildTrendSeed = (days: number): TrendPoint[] => {
  const out: TrendPoint[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    d.setHours(0, 0, 0, 0);
    out.push({
      date: d.toISOString().slice(0, 10),
      timestamp: d.toISOString(),
      total: 0,
      open: 0,
      inProgress: 0,
      completed: 0,
      cancelled: 0,
    });
  }
  return out;
};

const maintenanceIncludes = {
  include: {
    building: { select: { id: true, name: true } },
    reportedBy: {
      select: { id: true, name: true, email: true },
    },
    assignedTo: {
      select: { id: true, name: true, email: true },
    },
    unit: {
      select: { id: true, unitNumber: true, floorNumber: true },
    },
  },
} satisfies Pick<Prisma.MaintenanceRequestFindManyArgs, "include">;

function baseMaintenanceWhere(
  companyId: string,
  buildingIds: string[],
): Prisma.MaintenanceRequestWhereInput {
  return {
    companyId,
    isDeleted: false,
    buildingId:
      buildingIds.length === 1 ? buildingIds[0] : { in: buildingIds },
  };
}

function leaseInAssignedBuildingsWhere(
  companyId: string,
  buildingIds: string[],
): Prisma.LeaseWhereInput {
  return {
    companyId,
    isDeleted: false,
    unit: {
      buildingId:
        buildingIds.length === 1 ? buildingIds[0] : { in: buildingIds },
      isDeleted: false,
    },
  };
}

/** GET /api/v1/manager/dashboard */
export const getManagerDashboard = async (req: AuthRequest, res: Response) => {
  try {
    const scope = await getManagerScopeOrRespond(req, res);
    if (!scope) return;

    const narrowed = narrowManagerBuildingIds(
      scope.buildingIds,
      req.query.buildingId,
    );
    if ("invalid" in narrowed) {
      return res.status(403).json({
        success: false,
        error: "Building not in your assignments",
        code: "BUILDING_ACCESS_DENIED",
      });
    }
    const activeIds = narrowed.ids;

    const { companyId } = scope;
    const mWhere = baseMaintenanceWhere(companyId, activeIds);
    // Brief 17: the unit tiles count the Units in Property Management. In a Building with a Property
    // Management period a Unit with no role in force is neither a unit of the manager's nor a vacancy.
    // No such Building: no clause, and both counts are the queries they were.
    const outsidePm = await unitIdsOutsidePm(prisma, companyId, activeIds);
    const inPmOnly = outsidePm.length ? { id: { notIn: outsidePm } } : {};

    const trendStart = new Date();
    trendStart.setDate(trendStart.getDate() - (TREND_DAYS - 1));
    trendStart.setHours(0, 0, 0, 0);

    const [
      buildings,
      unitsCount,
      maintenanceTotal,
      statusGroups,
      recentMaintenance,
      maintenanceForTrend,
      unresolvedMaintenance,
      unitStatusGroups,
      tenantsInScope,
      leasesActive,
      leasesPending,
    ] = await Promise.all([
      prisma.building.findMany({
        where: {
          id: { in: activeIds },
          companyId,
          isDeleted: false,
        },
        select: {
          id: true,
          name: true,
          buildingKind: true,
          address: true,
          city: true,
          country: true,
          floors: true,
          isActive: true,
          ...BUILDING_ADDRESS_ID_SELECT,
        },
      }),
      prisma.unit.count({
        where: {
          companyId,
          buildingId:
            activeIds.length === 1 ? activeIds[0] : { in: activeIds },
          isDeleted: false,
          ...inPmOnly,
        },
      }),
      prisma.maintenanceRequest.count({ where: mWhere }),
      prisma.maintenanceRequest.groupBy({
        by: ["status"],
        where: mWhere,
        _count: { _all: true },
      }),
      prisma.maintenanceRequest.findMany({
        where: mWhere,
        orderBy: { createdAt: "desc" },
        take: RECENT_LIMIT,
        select: {
          id: true,
          title: true,
          status: true,
          createdAt: true,
          building: { select: { name: true } },
        },
      }),
      prisma.maintenanceRequest.findMany({
        where: {
          ...mWhere,
          createdAt: { gte: trendStart },
        },
        select: {
          status: true,
          createdAt: true,
        },
      }),
      prisma.maintenanceRequest.findMany({
        where: {
          ...mWhere,
          status: {
            in: [MaintenanceStatus.OPEN, MaintenanceStatus.IN_PROGRESS],
          },
        },
        orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
        take: ALERT_LIMIT,
        select: {
          id: true,
          title: true,
          status: true,
          priority: true,
          createdAt: true,
          building: { select: { name: true } },
          unit: { select: { unitNumber: true } },
        },
      }),
      countUnitsByOccupancy({
        companyId,
        buildingId:
          activeIds.length === 1 ? activeIds[0] : { in: activeIds },
        isDeleted: false,
        ...inPmOnly,
      }),
      prisma.tenant.count({
        where: {
          companyId,
          isDeleted: false,
          leaseTenants: {
            some: {
              isDeleted: false,
              lease: leaseInAssignedBuildingsWhere(companyId, activeIds),
            },
          },
        },
      }),
      prisma.lease.count({
        where: {
          ...leaseInAssignedBuildingsWhere(companyId, activeIds),
          status: LeaseStatus.ACTIVE,
        },
      }),
      prisma.lease.count({
        where: {
          ...leaseInAssignedBuildingsWhere(companyId, activeIds),
          status: LeaseStatus.PENDING,
        },
      }),
    ]);
    // Address fields come from the Building's Address (ADR-029, ADR-018 shim).
    await rebuildBuildingAddressFields(prisma, buildings);

    const maintenanceByStatus: Record<MaintenanceStatus, number> = {
      ...EMPTY_MAINTENANCE_BY_STATUS,
    };
    for (const row of statusGroups) {
      maintenanceByStatus[row.status] = row._count._all;
    }

    const attention =
      (maintenanceByStatus[MaintenanceStatus.OPEN] ?? 0) +
      (maintenanceByStatus[MaintenanceStatus.IN_PROGRESS] ?? 0);

    const trend = buildTrendSeed(TREND_DAYS);
    const trendByDate = new Map(trend.map((p) => [p.date, p]));
    for (const item of maintenanceForTrend) {
      const day = item.createdAt.toISOString().slice(0, 10);
      const point = trendByDate.get(day);
      if (!point) continue;
      point.total += 1;
      if (item.status === MaintenanceStatus.OPEN) point.open += 1;
      if (item.status === MaintenanceStatus.IN_PROGRESS) point.inProgress += 1;
      if (item.status === MaintenanceStatus.COMPLETED) point.completed += 1;
      if (item.status === MaintenanceStatus.CANCELLED) point.cancelled += 1;
    }

    // Occupancy is derived from active Leases, never from Unit.status.
    const unitsByStatus = unitsByStatusFromCounts(unitStatusGroups);

    const building =
      activeIds.length === 1 ? buildings[0] ?? null : null;

    return res.status(200).json({
      success: true,
      data: {
        building,
        buildings,
        counts: {
          buildings: activeIds.length,
          units: unitsCount,
          maintenanceRequests: maintenanceTotal,
          maintenanceAttention: attention,
          tenants: tenantsInScope,
          leasesActive,
          leasesPending,
        },
        maintenanceByStatus,
        unitsByStatus,
        // One occupancy path (the owner, 23 November 2026, 17:00 section 1): `rented` is the existing
        // name for the one occupied figure and now counts every Unit with a running Lease; renaming
        // it would be a new key, which is the owner's call. This used to begin "`ownerOccupied` is
        // gone from this shape" - written before the ADR-018 reversal in the same commit, and left
        // standing directly above the block that explains why the key STAYS. A reviewer found all
        // three copies. A false sentence in the place a reader looks first is the fault this change
        // set keeps being corrected for.
        unitsByOccupancy: {
          rented: unitStatusGroups.occupied,
          /*
           * `ownerOccupied: 0` STAYS, and it is a reversal of my own call (23 November 2026, after an
           * independent review). This is a frozen response (ADR-018) and the proof that no screen
           * changed is that the JSON is identical. The key has ALWAYS emitted 0 - measured: zero
           * owner-occupied rows in every database - so keeping it costs nothing and removing it broke
           * the owner page, which computes `rented + ownerOccupied` and rendered NaN. The key goes
           * when the web app moves, in one cutover.
           */
          ownerOccupied: 0,
          vacant: unitStatusGroups.vacant,
        },
        maintenanceTrend: trend,
        recentMaintenance,
        unresolvedMaintenance,
        generatedAt: new Date().toISOString(),
      },
    });
  } catch (error) {
    logger.error("Error fetching manager dashboard:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch dashboard",
    });
  }
};

/** GET /api/v1/manager/buildings — all assigned buildings */
export const listManagerBuildings = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const scope = await getManagerScopeOrRespond(req, res);
    if (!scope) return;

    const rows = await prisma.building.findMany({
      where: {
        id: { in: scope.buildingIds },
        companyId: scope.companyId,
        isDeleted: false,
      },
      select: {
        id: true,
        name: true,
        buildingKind: true,
        address: true,
        city: true,
        country: true,
        phone: true,
        email: true,
        floors: true,
        isActive: true,
        createdAt: true,
        ...BUILDING_ADDRESS_ID_SELECT,
      },
    });
    // Address fields come from the Building's Address (ADR-029, ADR-018 shim).
    await rebuildBuildingAddressFields(prisma, rows);

    return res.status(200).json({
      success: true,
      data: rows,
    });
  } catch (error) {
    logger.error("Error listing manager buildings:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list buildings",
    });
  }
};

/** GET /api/v1/manager/units */
export const listManagerUnits = async (req: AuthRequest, res: Response) => {
  try {
    const scope = await getManagerScopeOrRespond(req, res);
    if (!scope) return;

    const parsed = companyUnitListQuerySchema.safeParse(req.query);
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
      page = 1,
      limit = 50,
    } = parsed.data;
    const skip = (page - 1) * limit;
    const occupancyFilter = occupancy ?? status;

    const { companyId, buildingIds } = scope;

    const where: Prisma.UnitWhereInput = {
      companyId,
      buildingId:
        buildingIds.length === 1 ? buildingIds[0] : { in: buildingIds },
      isDeleted: false,
      ...(occupancyFilter
        ? (occupancyUnitWhere(occupancyFilter) as Prisma.UnitWhereInput)
        : {}),
      ...(unitType ? { unitType } : {}),
      ...(search
        ? {
            unitNumber: { contains: search, mode: "insensitive" },
          }
        : {}),
    };

    const units = await prisma.unit.findMany({
      where,
      include: {
        building: {
          select: { id: true, name: true },
        },
        ...OCCUPANCY_LEASE_SELECT,
      },
      orderBy: [
        { floorNumber: "asc" },
        { unitNumber: "asc" },
      ],
      skip,
      take: limit,
    });

    return res.status(200).json({
      success: true,
      data: units.map(withDerivedOccupancy),
    });
  } catch (error) {
    logger.error("Error listing manager units:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list units",
    });
  }
};

/** GET /api/v1/manager/maintenance-requests */
export const listManagerMaintenanceRequests = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const scope = await getManagerScopeOrRespond(req, res);
    if (!scope) return;

    const parsed = maintenanceCompanyListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const {
      search,
      status,
      priority,
      unitId,
      page = 1,
      limit = 50,
    } = parsed.data;
    const skip = (page - 1) * limit;

    const { companyId, buildingIds } = scope;

    if (unitId) {
      const unit = await prisma.unit.findFirst({
        where: {
          id: unitId,
          companyId,
          buildingId:
            buildingIds.length === 1
              ? buildingIds[0]
              : { in: buildingIds },
          isDeleted: false,
        },
        select: { id: true },
      });
      if (!unit) {
        return res.status(404).json({
          success: false,
          error: "Unit not found",
        });
      }
    }

    const where: Prisma.MaintenanceRequestWhereInput = {
      ...baseMaintenanceWhere(companyId, buildingIds),
      ...(status ? { status } : {}),
      ...(priority ? { priority } : {}),
      ...(unitId ? { unitId } : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: "insensitive" } },
              {
                description: { contains: search, mode: "insensitive" },
              },
            ],
          }
        : {}),
    };

    const requests = await prisma.maintenanceRequest.findMany({
      where,
      ...maintenanceIncludes,
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    });

    return res.status(200).json({ success: true, data: requests });
  } catch (error) {
    logger.error("Error listing manager maintenance requests:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list maintenance requests",
    });
  }
};

/** GET /api/v1/manager/maintenance-requests/:maintenanceId */
export const getManagerMaintenanceById = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const scope = await getManagerScopeOrRespond(req, res);
    if (!scope) return;

    const { maintenanceId } = req.params;
    if (!maintenanceId) {
      return res.status(400).json({ success: false, error: "ID required" });
    }

    const row = await prisma.maintenanceRequest.findFirst({
      where: {
        id: maintenanceId,
        companyId: scope.companyId,
        buildingId:
          scope.buildingIds.length === 1
            ? scope.buildingIds[0]
            : { in: scope.buildingIds },
        isDeleted: false,
      },
      ...maintenanceIncludes,
    });

    if (!row) {
      return res.status(404).json({
        success: false,
        error: "Maintenance request not found",
      });
    }

    return res.status(200).json({ success: true, data: row });
  } catch (error) {
    logger.error("Error fetching manager maintenance request:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch maintenance request",
    });
  }
};

/** GET /api/v1/manager/communication */
export const getManagerCommunication = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const scope = await getManagerScopeOrRespond(req, res);
    if (!scope) return;

    const narrowed = narrowManagerBuildingIds(
      scope.buildingIds,
      req.query.buildingId,
    );
    if ("invalid" in narrowed) {
      return res.status(403).json({
        success: false,
        error: "Building not in your assignments",
        code: "BUILDING_ACCESS_DENIED",
      });
    }

    const data = await getDashboardCommunicationSnapshot(scope.companyId, {
      managerBuildingIds: narrowed.ids,
    });

    return res.status(200).json({ success: true, data });
  } catch (error) {
    logger.error("getManagerCommunication", error);
    return res.status(500).json({
      success: false,
      error: "Failed to load communication snapshot",
    });
  }
};
