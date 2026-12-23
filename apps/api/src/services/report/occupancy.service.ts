import type { Prisma } from "@prisma/client";
import { LeaseStatus } from "@prisma/client";
import { occupancyUnitWhere } from "@/utils/occupancy";
import prisma from "@/lib/prisma";
import { enumerateMonths } from "@/utils/date-buckets";
import { nullOrUnset } from "@/utils/mongo-filters";
import type { DateRange, ReportScope } from "./types";
import { NO_PLACE } from "@/utils/unit-place";
import { unitIdsOutsidePm } from "@/business/pm/pm-unit-scope";

/**
 * Brief 17 (the owner's ruling of 13 November 2026): occupancy is a Property Management fact. In a
 * Building with a Property Management period, a Unit with no role in force today is not counted, as
 * a unit or as a vacancy. Company and Building scopes only (the administrator's and the manager's
 * report); a scope that names its own Units (`unitIds`) is read as given. Empty when no Building in
 * scope has a period: the report's queries are then the ones sent before.
 */
async function outsidePmClause(scope: ReportScope): Promise<Prisma.UnitWhereInput> {
  if (scope.unitIds?.length) return {};
  const outside = await unitIdsOutsidePm(prisma, scope.companyId, scope.buildingIds?.length ? scope.buildingIds : null);
  return outside.length ? { id: { notIn: outside } } : {};
}

export type OccupancySnapshotRow = {
  /** null for the Units of one Property that have no Building (ADR-028); buildingName is then the Property's name. */
  buildingId: string | null;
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
    ...(await outsidePmClause(scope)), // Brief 17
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
    if (row.buildingId == null) continue; // Units with no Building: their own rows, below.
    const bid = row.buildingId;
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

  // Units with no Building (ADR-028): one row per Property, named as unit-place names them,
  // after the Buildings, so the rows still sum to the totals.
  if (totalsByBuilding.some((r) => r.buildingId == null)) {
    const noBuilding: Prisma.UnitWhereInput = { AND: [unitWhere, { buildingId: null }] };
    const [byProperty, occupiedByProperty] = await Promise.all([
      prisma.unit.groupBy({ by: ["propertyId"], where: noBuilding, _count: { _all: true } }),
      prisma.unit.groupBy({
        by: ["propertyId"],
        where: { AND: [noBuilding, occupancyUnitWhere("OCCUPIED") as Prisma.UnitWhereInput] },
        _count: { _all: true },
      }),
    ]);
    const propertyIds = byProperty.map((r) => r.propertyId).filter((id): id is string => !!id);
    const names = new Map(
      (propertyIds.length ? await prisma.property.findMany({ where: { id: { in: propertyIds } }, select: { id: true, name: true } }) : []).map((p) => [p.id, p.name]),
    );
    const occupiedOf = new Map(occupiedByProperty.map((r) => [r.propertyId ?? null, r._count._all]));
    for (const r of byProperty) {
      const total = r._count._all;
      const occupied = Math.min(occupiedOf.get(r.propertyId ?? null) ?? 0, total);
      rows.push({
        buildingId: null,
        buildingName: (r.propertyId ? names.get(r.propertyId) : undefined) ?? NO_PLACE,
        total,
        occupied,
        vacant: total - occupied,
        occupancyRate: total > 0 ? round4(occupied / total) : 0,
      });
      tTotal += total;
      tOcc += occupied;
      tVac += total - occupied;
    }
  }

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
    ...(await outsidePmClause(scope)), // Brief 17: the Units in Property Management today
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
        OR: [nullOrUnset("endDate", "Lease"), { endDate: { gte: m.start } }],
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
