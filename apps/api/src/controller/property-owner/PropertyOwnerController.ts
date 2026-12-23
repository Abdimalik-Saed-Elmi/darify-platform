import { Response } from "express";
import type { Prisma } from "@prisma/client";
import { MaintenanceStatus } from "@prisma/client";
import {
  countUnitsByOccupancy,
  unitsByStatusFromCounts,
} from "@/services/unit-occupancy.service";
import prisma from "@/lib/prisma";
import {
  BUILDING_ADDRESS_ID_SELECT,
  rebuildBuildingAddressFields,
} from "@/business/core/address/building-address-compat";
import logger from "@/utils/logger";
import type { AuthRequest } from "@/middlewares/auth";
import { getPropertyOwnerScopeOrRespond } from "@/utils/property-owner-scope";
import { maintenanceCompanyListQuerySchema } from "@/validation/admin/building/BuildingValidation";

const RECENT_LIMIT = 10;
const TREND_DAYS = 7;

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

function ownerMaintenanceAccessWhere(
  companyId: string,
  userId: string,
  unitIds: string[],
): Prisma.MaintenanceRequestWhereInput {
  const or: Prisma.MaintenanceRequestWhereInput[] = [
    { reportedById: userId },
  ];
  if (unitIds.length > 0) {
    or.unshift({ unitId: { in: unitIds } });
  }
  return {
    companyId,
    isDeleted: false,
    OR: or,
  };
}

async function maintenanceAllowedForOwner(
  row: { unitId: string | null; reportedById: string },
  scope: { userId: string; unitIds: string[] },
): Promise<boolean> {
  if (row.reportedById === scope.userId) return true;
  if (row.unitId && scope.unitIds.includes(row.unitId)) return true;
  return false;
}

/** GET /api/v1/property-owner/dashboard */
export const getPropertyOwnerDashboard = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const scope = await getPropertyOwnerScopeOrRespond(req, res);
    if (!scope) return;

    const { companyId, userId, unitIds } = scope;
    const mWhere = ownerMaintenanceAccessWhere(companyId, userId, unitIds);

    const trendStart = new Date();
    trendStart.setDate(trendStart.getDate() - (TREND_DAYS - 1));
    trendStart.setHours(0, 0, 0, 0);

    const [ownershipRows, statusGroups, recentMaintenance, attentionCount, maintenanceForTrend] =
      await Promise.all([
        prisma.ownership.findMany({
          where: {
            ownerId: userId,
            companyId,
            isDeleted: false,
            isActive: true,
          },
          include: {
            unit: {
              include: {
                building: {
                  select: {
                    id: true,
                    name: true,
                    address: true,
                    city: true,
                    country: true,
                    ...BUILDING_ADDRESS_ID_SELECT,
                  },
                },
              },
            },
          },
          orderBy: { startDate: "desc" },
        }),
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
            priority: true,
            createdAt: true,
            unit: { select: { unitNumber: true } },
            building: { select: { name: true } },
          },
        }),
        prisma.maintenanceRequest.count({
          where: {
            ...mWhere,
            status: {
              in: [MaintenanceStatus.OPEN, MaintenanceStatus.IN_PROGRESS],
            },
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
      ]);
    // Address fields come from the Building's Address (ADR-029, ADR-018 shim).
    await rebuildBuildingAddressFields(prisma, ownershipRows.map((o) => o.unit?.building));

    const maintenanceByStatus: Record<MaintenanceStatus, number> = {
      OPEN: 0,
      IN_PROGRESS: 0,
      COMPLETED: 0,
      CANCELLED: 0,
    };
    for (const row of statusGroups) {
      maintenanceByStatus[row.status] = row._count._all;
    }

    const totalMaintenance = Object.values(maintenanceByStatus).reduce(
      (sum, n) => sum + n,
      0,
    );

    const maintenanceTrend = buildTrendSeed(TREND_DAYS);
    const trendByDate = new Map(maintenanceTrend.map((p) => [p.date, p]));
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
    const unitsByStatus =
      unitIds.length > 0
        ? unitsByStatusFromCounts(
            await countUnitsByOccupancy({
              companyId,
              isDeleted: false,
              id: { in: unitIds },
            }),
          )
        : { AVAILABLE: 0, OCCUPIED: 0 };

    return res.status(200).json({
      success: true,
      data: {
        ownerships: ownershipRows.map((o) => ({
          id: o.id,
          startDate: o.startDate,
          endDate: o.endDate,
          isActive: o.isActive,
          unit: o.unit,
        })),
        counts: {
          units: unitIds.length,
          maintenanceRequests: totalMaintenance,
          maintenanceAttention: attentionCount,
        },
        maintenanceByStatus,
        maintenanceTrend,
        unitsByStatus,
        recentMaintenance,
        hasAssignedUnits: unitIds.length > 0,
        generatedAt: new Date().toISOString(),
      },
    });
  } catch (error) {
    logger.error("Error fetching property owner dashboard:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch dashboard",
    });
  }
};

/** GET /api/v1/property-owner/units */
export const listPropertyOwnerUnits = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const scope = await getPropertyOwnerScopeOrRespond(req, res);
    if (!scope) return;

    const { companyId, userId } = scope;

    const rows = await prisma.ownership.findMany({
      where: {
        ownerId: userId,
        companyId,
        isDeleted: false,
        isActive: true,
      },
      include: {
        unit: {
          include: {
            building: {
              select: {
                id: true,
                name: true,
                address: true,
                city: true,
                country: true,
                ...BUILDING_ADDRESS_ID_SELECT,
                buildingKind: true,
              },
            },
          },
        },
      },
      orderBy: { startDate: "desc" },
    });

    // Address fields come from the Building's Address (ADR-029, ADR-018 shim).
    await rebuildBuildingAddressFields(prisma, rows.map((o) => o.unit?.building));

    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    logger.error("Error listing property owner units:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list units",
    });
  }
};

/** GET /api/v1/property-owner/units/:unitId */
export const getPropertyOwnerUnitById = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const scope = await getPropertyOwnerScopeOrRespond(req, res);
    if (!scope) return;

    const { unitId } = req.params;
    if (!unitId) {
      return res.status(400).json({ success: false, error: "Unit ID required" });
    }

    if (!scope.unitIds.includes(unitId)) {
      return res.status(404).json({
        success: false,
        error: "Unit not found",
      });
    }

    const ownership = await prisma.ownership.findFirst({
      where: {
        unitId,
        ownerId: scope.userId,
        companyId: scope.companyId,
        isDeleted: false,
        isActive: true,
      },
      include: {
        unit: {
          include: {
            building: {
              select: {
                id: true,
                name: true,
                address: true,
                city: true,
                country: true,
                ...BUILDING_ADDRESS_ID_SELECT,
                phone: true,
                email: true,
                floors: true,
                buildingKind: true,
              },
            },
          },
        },
      },
    });

    if (!ownership?.unit) {
      return res.status(404).json({
        success: false,
        error: "Unit not found",
      });
    }
    // Address fields come from the Building's Address (ADR-029, ADR-018 shim).
    await rebuildBuildingAddressFields(prisma, [ownership.unit.building]);

    return res.status(200).json({
      success: true,
      data: {
        ownership: {
          id: ownership.id,
          startDate: ownership.startDate,
          endDate: ownership.endDate,
          isActive: ownership.isActive,
        },
        unit: ownership.unit,
      },
    });
  } catch (error) {
    logger.error("Error fetching property owner unit:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch unit",
    });
  }
};

/** GET /api/v1/property-owner/maintenance-requests */
export const listPropertyOwnerMaintenanceRequests = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const scope = await getPropertyOwnerScopeOrRespond(req, res);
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

    const { companyId, userId, unitIds } = scope;

    if (unitId) {
      if (!unitIds.includes(unitId)) {
        return res.status(404).json({
          success: false,
          error: "Unit not found",
        });
      }
    }

    const accessWhere = ownerMaintenanceAccessWhere(
      companyId,
      userId,
      unitIds,
    );

    const searchClause: Prisma.MaintenanceRequestWhereInput | undefined = search
      ? {
          OR: [
            {
              title: {
                contains: search,
                mode: "insensitive" as const,
              },
            },
            {
              description: {
                contains: search,
                mode: "insensitive" as const,
              },
            },
          ],
        }
      : undefined;

    const where: Prisma.MaintenanceRequestWhereInput = {
      AND: [
        accessWhere,
        ...(unitId ? [{ unitId }] : []),
        ...(status ? [{ status }] : []),
        ...(priority ? [{ priority }] : []),
        ...(searchClause ? [searchClause] : []),
      ],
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
    logger.error("Error listing property owner maintenance:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list maintenance requests",
    });
  }
};

/** GET /api/v1/property-owner/maintenance-requests/:maintenanceId */
export const getPropertyOwnerMaintenanceById = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const scope = await getPropertyOwnerScopeOrRespond(req, res);
    if (!scope) return;

    const { maintenanceId } = req.params;
    if (!maintenanceId) {
      return res.status(400).json({ success: false, error: "ID required" });
    }

    const row = await prisma.maintenanceRequest.findFirst({
      where: {
        id: maintenanceId,
        companyId: scope.companyId,
        isDeleted: false,
      },
      ...maintenanceIncludes,
    });

    if (
      !row ||
      !(await maintenanceAllowedForOwner(row, scope))
    ) {
      return res.status(404).json({
        success: false,
        error: "Maintenance request not found",
      });
    }

    return res.status(200).json({ success: true, data: row });
  } catch (error) {
    logger.error("Error fetching property owner maintenance:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch maintenance request",
    });
  }
};
