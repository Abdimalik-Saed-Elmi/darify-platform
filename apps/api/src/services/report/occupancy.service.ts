import type { Prisma } from "@prisma/client";
import { LeaseStatus } from "@prisma/client";
import { occupancyUnitWhere } from "@/utils/occupancy";
import prisma from "@/lib/prisma";
import { enumerateMonths } from "@/utils/date-buckets";
import type { DateRange, ReportScope } from "./types";

export type OccupancySnapshotRow = {
  buildingId: string;
  buildingName: string;
  total: number;
  occupied: number;
  vacant: number;
  occupancyRate: number;
};

export type OccupancySnapshotResult = {
  buildings: OccupancySnapshotRow[];
  totals: {
    total: number;
    occupied: number;
    vacant: number;
    occupancyRate: number;
  };
};

export async function getOccupancySnapshot(
  scope: ReportScope,
): Promise<OccupancySnapshotResult> {
  const unitWhere: Prisma.UnitWhereInput = {
    companyId: scope.companyId,
    isDeleted: false,
    ...(scope.unitIds?.length ? { id: { in: scope.unitIds } } : {}),
    ...(scope.buildingIds?.length && !scope.unitIds?.length
      ? { buildingId: { in: scope.buildingIds } }
      : {}),
  };

  // Occupancy is derived from active Leases, never from Unit.status.
  const [totalsByBuilding, occupiedByBuilding] = await Promise.all([
    prisma.unit.groupBy({
      by: ["buildingId"],
      where: unitWhere,
      _count: { _all: true },
    }),
    prisma.unit.groupBy({
      by: ["buildingId"],
      where: {
        AND: [unitWhere, occupancyUnitWhere("OCCUPIED") as Prisma.UnitWhereInput],
      },
      _count: { _all: true },
    }),
  ]);
  const occupiedMap = new Map(
    occupiedByBuilding.map((r) => [r.buildingId, r._count._all]),
  );

  const buildings = await prisma.building.findMany({
    where: {
      companyId: scope.companyId,
      isDeleted: false,
      ...(scope.buildingIds?.length && !scope.unitIds?.length
        ? { id: { in: scope.buildingIds } }
        : {}),
    },
    select: { id: true, name: true },
  });

  const byBuilding = new Map<
    string,
    { name: string; total: number; occupied: number; vacant: number }
  >();

  for (const b of buildings) {
    byBuilding.set(b.id, {
      name: b.name,
      total: 0,
      occupied: 0,
      vacant: 0,
    });
  }

  for (const row of totalsByBuilding) {
    const bid = row.buildingId!;
    if (!byBuilding.has(bid)) {
      const b = await prisma.building.findFirst({
        where: { id: bid, companyId: scope.companyId, isDeleted: false },
        select: { name: true },
      });
      if (!b) continue;
      byBuilding.set(bid, {
        name: b.name,
        total: 0,
        occupied: 0,
        vacant: 0,
      });
    }
    const cell = byBuilding.get(bid)!;
    const c = row._count._all;
    const occ = Math.min(occupiedMap.get(bid) ?? 0, c);
    cell.total += c;
    cell.occupied += occ;
    cell.vacant += c - occ;
  }

  const rows: OccupancySnapshotRow[] = [];
  let tTotal = 0,
    tOcc = 0,
    tVac = 0;

  for (const [buildingId, v] of byBuilding) {
    const rate = v.total > 0 ? v.occupied / v.total : 0;
    rows.push({
      buildingId,
      buildingName: v.name,
      total: v.total,
      occupied: v.occupied,
      vacant: v.vacant,
      occupancyRate: round4(rate),
    });
    tTotal += v.total;
    tOcc += v.occupied;
    tVac += v.vacant;
  }
  rows.sort((a, b) => b.total - a.total);

  return {
    buildings: rows,
    totals: {
      total: tTotal,
      occupied: tOcc,
      vacant: tVac,
      occupancyRate: tTotal > 0 ? round4(tOcc / tTotal) : 0,
    },
  };
}

/**
 * Approximate occupied unit count per month: units with at least one ACTIVE lease
 * overlapping that month (start <= monthEnd and (end is null or end >= monthStart)).
 */
export async function getOccupancyTrend(
  scope: ReportScope,
  range: DateRange,
): Promise<{ series: Array<{ month: string; occupiedUnits: number; totalUnits: number }> }> {
  const unitFilter: Prisma.UnitWhereInput = {
    companyId: scope.companyId,
    isDeleted: false,
    ...(scope.unitIds?.length ? { id: { in: scope.unitIds } } : {}),
    ...(scope.buildingIds?.length && !scope.unitIds?.length
      ? { buildingId: { in: scope.buildingIds } }
      : {}),
  };

  const totalUnits = await prisma.unit.count({ where: unitFilter });

  const months = enumerateMonths(range.from, range.to);
  const series: Array<{
    month: string;
    occupiedUnits: number;
    totalUnits: number;
  }> = [];

  const leaseWhereBase: Prisma.LeaseWhereInput = {
    companyId: scope.companyId,
    isDeleted: false,
    status: LeaseStatus.ACTIVE,
    unit: unitFilter,
  };

  for (const m of months) {
    const distinctUnits = await prisma.lease.findMany({
      where: {
        ...leaseWhereBase,
        startDate: { lte: m.end },
        OR: [{ endDate: null }, { endDate: { gte: m.start } }],
      },
      distinct: ["unitId"],
      select: { unitId: true },
    });

    series.push({
      month: m.key,
      occupiedUnits: distinctUnits.length,
      totalUnits,
    });
  }

  return { series };
}

function round4(n: number) {
  return Math.round(n * 10000) / 10000;
}
