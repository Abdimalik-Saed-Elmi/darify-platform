import { Request as ExpressRequest, Response } from "express";
import {
  LeaseStatus,
  MaintenanceStatus,
  FinancialPaymentStatus,
  UserRole,
} from "@prisma/client";
import type { Prisma } from "@prisma/client";
import { occupancyUnitWhere } from "@/utils/occupancy";
import {
  countUnitsByOccupancy,
  unitsByStatusFromCounts,
} from "@/services/unit-occupancy.service";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { getDashboardCommunicationSnapshot } from "@/services/sms/sms-analytics.service";
import { unitIdsOutsidePm } from "@/areas/pm/pm-unit-scope";

interface Request extends ExpressRequest {
  user?: {
    id: string;
    companyId?: string;
    role?: string;
  };
}

const RECENT_LIMIT = 10;
const TREND_DAYS = 7;
const ALERT_LIMIT = 6;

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

/** GET /api/v1/admin/dashboard — property-focused overview */
export const getAdminPropertyDashboard = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const buildingId =
      typeof req.query.buildingId === "string" && req.query.buildingId.trim()
        ? req.query.buildingId.trim()
        : undefined;

    if (buildingId) {
      const building = await prisma.building.findFirst({
        where: { id: buildingId, companyId, isDeleted: false },
        select: { id: true },
      });
      if (!building) {
        return res.status(404).json({
          success: false,
          error: "Building not found",
          code: "BUILDING_NOT_FOUND",
        });
      }
    }

    const unitBaseWhere = {
      companyId,
      isDeleted: false,
      ...(buildingId ? { buildingId } : {}),
    };
    // Brief 17 (the owner's ruling of 13 November 2026): vacancy and occupancy are Property Management
    // facts. In a Building with a Property Management period, a Unit with no role in force is neither
    // vacant nor part of the Building's occupancy (Dayax: four of four let, not four of ten). The total
    // `counts.units` is the register and stays whole. No such Building: `occupancyUnitWhere` is
    // `unitBaseWhere` itself and every query is the one sent before.
    const outsidePm = await unitIdsOutsidePm(prisma, companyId, buildingId ? [buildingId] : null);
    const occupancyUnitBaseWhere = outsidePm.length ? { ...unitBaseWhere, id: { notIn: outsidePm } } : unitBaseWhere;
    const baseMaintenanceWhere = {
      companyId,
      isDeleted: false,
      ...(buildingId ? { buildingId } : {}),
    };
    const leaseBaseWhere = {
      companyId,
      isDeleted: false,
      ...(buildingId ? { unit: { buildingId, isDeleted: false } } : {}),
    };
    /**
     * The owner's ruling of 15 November 2026, 11:10 s4: "'Tenants' says active tenants and counts
     * every tenant when no building is chosen… Fix the label or fix the count — your call,
     * whichever is true."
     *
     * The COUNT was fixed, not the label. The card stands beside Occupied and Vacant, where the
     * number a reader wants is the tenants who are in a letting now; the building-filtered answer
     * already meant exactly that, so the two disagreed with each other — the figure jumped when a
     * building was chosen. The active-lease condition is now unconditional, and the building, when
     * there is one, only narrows which lettings count.
     */
    const tenantBaseWhere = {
      companyId,
      isDeleted: false,
      leaseTenants: {
        some: {
          isDeleted: false,
          lease: {
            isDeleted: false,
            status: LeaseStatus.ACTIVE,
            // The unit is narrowed exactly as Occupied and Vacant are (ledger review F14 of ruling
            // D's batch): those two are counted over `occupancyUnitBaseWhere`, which drops units
            // outside Property Management in a building that has a period. Without the same
            // narrowing the card it stands beside would still disagree with it — a company with a
            // letting on a non-managed unit would show more Tenants than Occupied units.
            unit: {
              isDeleted: false,
              ...(buildingId ? { buildingId } : {}),
              ...(outsidePm.length ? { id: { notIn: outsidePm } } : {}),
            },
          },
        },
      },
    };

    const trendStart = new Date();
    trendStart.setDate(trendStart.getDate() - (TREND_DAYS - 1));
    trendStart.setHours(0, 0, 0, 0);

    const [
      buildings,
      units,
      propertyOwners,
      maintenanceRequests,
      statusGroups,
      recentMaintenance,
      maintenanceForTrend,
      unresolvedMaintenance,
    ] = await Promise.all([
      prisma.building.count({
        where: buildingId
          ? { id: buildingId, companyId, isDeleted: false }
          : { companyId, isDeleted: false },
      }),
      prisma.unit.count({
        where: unitBaseWhere,
      }),
      prisma.user.count({
        where: {
          companyId,
          isDeleted: false,
          role: UserRole.PROPERTY_OWNER,
        },
      }),
      prisma.maintenanceRequest.count({
        where: baseMaintenanceWhere,
      }),
      prisma.maintenanceRequest.groupBy({
        by: ["status"],
        where: baseMaintenanceWhere,
        _count: { _all: true },
      }),
      prisma.maintenanceRequest.findMany({
        where: baseMaintenanceWhere,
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
          ...baseMaintenanceWhere,
          createdAt: { gte: trendStart },
        },
        select: {
          status: true,
          createdAt: true,
        },
      }),
      prisma.maintenanceRequest.findMany({
        where: {
          ...baseMaintenanceWhere,
          status: { in: [MaintenanceStatus.OPEN, MaintenanceStatus.IN_PROGRESS] },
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
    ]);

    const maintenanceByStatus: Record<MaintenanceStatus, number> = {
      ...EMPTY_MAINTENANCE_BY_STATUS,
    };
    for (const row of statusGroups) {
      maintenanceByStatus[row.status] = row._count._all;
    }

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

    const [
      unitOccupancyCounts,
      maintenanceByBuilding,
      unitTotalByBuilding,
      unitOccupiedByBuilding,
      buildingRows,
      tenants,
      facilities,
      leasesActive,
      leasesPending,
      recentPayments,
    ] = await Promise.all([
      countUnitsByOccupancy(occupancyUnitBaseWhere),
      prisma.maintenanceRequest.groupBy({
        by: ["buildingId"],
        where: baseMaintenanceWhere,
        _count: { _all: true },
      }),
      prisma.unit.groupBy({
        by: ["buildingId"],
        where: occupancyUnitBaseWhere,
        _count: { _all: true },
      }),
      prisma.unit.groupBy({
        by: ["buildingId"],
        where: {
          AND: [
            occupancyUnitBaseWhere,
            occupancyUnitWhere("OCCUPIED") as Prisma.UnitWhereInput,
          ],
        },
        _count: { _all: true },
      }),
      prisma.building.findMany({
        where: buildingId
          ? { id: buildingId, companyId, isDeleted: false }
          : { companyId, isDeleted: false },
        select: { id: true, name: true },
      }),
      prisma.tenant.count({
        where: tenantBaseWhere,
      }),
      prisma.facility.count({
        where: { companyId, isDeleted: false },
      }),
      prisma.lease.count({
        where: {
          ...leaseBaseWhere,
          status: LeaseStatus.ACTIVE,
        },
      }),
      prisma.lease.count({
        where: {
          ...leaseBaseWhere,
          status: LeaseStatus.PENDING,
        },
      }),
      prisma.financialPayment.findMany({
        where: {
          companyId,
          isDeleted: false,
          status: { not: FinancialPaymentStatus.REFUNDED },
          ...(buildingId ? { unit: { buildingId, isDeleted: false } } : {}),
        },
        orderBy: { createdAt: "desc" },
        take: 8,
        select: {
          id: true,
          amount: true,
          paidAt: true,
          receiptNumber: true,
          paymentMethod: { select: { name: true } },
          lease: { select: { contractNumber: true } },
          unit: {
            select: {
              unitNumber: true,
              building: { select: { name: true } },
            },
          },
        },
      }),
    ]);

    // Occupancy is derived from active Leases, never from Unit.status.
    const unitsByStatus = unitsByStatusFromCounts(unitOccupancyCounts);

    const maintMap = new Map(
      maintenanceByBuilding.map((r) => [r.buildingId, r._count._all]),
    );
    const unitTotalMap = new Map(
      unitTotalByBuilding.map((r) => [r.buildingId, r._count._all]),
    );
    const occupiedMap = new Map(
      unitOccupiedByBuilding.map((r) => [r.buildingId, r._count._all]),
    );

    const buildingsOverview = buildingRows
      .map((b) => {
        const unitCount = unitTotalMap.get(b.id) ?? 0;
        const occupiedCount = occupiedMap.get(b.id) ?? 0;
        return {
          id: b.id,
          name: b.name,
          unitCount,
          maintenanceCount: maintMap.get(b.id) ?? 0,
          occupiedCount,
          occupancyRate:
            unitCount > 0 ? Math.round((occupiedCount / unitCount) * 1000) / 1000 : 0,
        };
      })
      .sort(
        (a, b) =>
          b.maintenanceCount - a.maintenanceCount ||
          a.name.localeCompare(b.name),
      )
      .slice(0, 15);

    const communication = await getDashboardCommunicationSnapshot(companyId);

    return res.status(200).json({
      success: true,
      data: {
        counts: {
          buildings,
          units,
          propertyOwners,
          maintenanceRequests,
          tenants,
          facilities,
          leasesActive,
          leasesPending,
        },
        recentPayments: recentPayments.map((p) => ({
          id: p.id,
          amount: p.amount,
          paidAt: p.paidAt.toISOString(),
          receiptNumber: p.receiptNumber,
          method: p.paymentMethod?.name ?? null,
          lease: {
            contractNumber: p.lease?.contractNumber ?? null,
            unitNumber: p.unit?.unitNumber ?? null,
            buildingName: p.unit?.building?.name ?? null,
          },
        })),
        unitsByStatus,
        // One occupancy path (the owner, 23 November 2026, 17:00 section 1): `rented` is the existing
        // name for the one occupied figure and now counts every Unit with a running Lease; renaming
        // it would be a new key, which is the owner's call. This used to begin "`ownerOccupied` is
        // gone from this shape" - written before the ADR-018 reversal in the same commit, and left
        // standing directly above the block that explains why the key STAYS. A reviewer found all
        // three copies. A false sentence in the place a reader looks first is the fault this change
        // set keeps being corrected for.
        unitsByOccupancy: {
          rented: unitOccupancyCounts.occupied,
          /*
           * `ownerOccupied: 0` STAYS, and it is a reversal of my own call (23 November 2026, after an
           * independent review). This is a frozen response (ADR-018) and the proof that no screen
           * changed is that the JSON is identical. The key has ALWAYS emitted 0 - measured: zero
           * owner-occupied rows in every database - so keeping it costs nothing and removing it broke
           * the owner page, which computes `rented + ownerOccupied` and rendered NaN. The key goes
           * when the web app moves, in one cutover.
           */
          ownerOccupied: 0,
          vacant: unitOccupancyCounts.vacant,
        },
        buildingsOverview,
        maintenanceByStatus,
        maintenanceTrend: trend,
        recentMaintenance,
        unresolvedMaintenance,
        communication,
        generatedAt: new Date().toISOString(),
      },
    });
  } catch (error) {
    logger.error("Error fetching property dashboard:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch dashboard",
    });
  }
};
