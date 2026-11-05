import { MaintenanceStatus } from "@prisma/client";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import type { DateRange, ReportScope } from "./types";

const EMPTY_BY_STATUS: Record<MaintenanceStatus, number> = {
  OPEN: 0,
  IN_PROGRESS: 0,
  COMPLETED: 0,
  CANCELLED: 0,
};

export type MaintenanceSummaryResult = {
  total: number;
  range: { from: string; to: string };
  byStatus: Record<MaintenanceStatus, number>;
  topBuildings: Array<{ buildingId: string; name: string; count: number }>;
};

export async function getMaintenanceSummary(
  scope: ReportScope,
  range: DateRange,
): Promise<MaintenanceSummaryResult> {
  const where: Prisma.MaintenanceRequestWhereInput = {
    companyId: scope.companyId,
    isDeleted: false,
    createdAt: {
      gte: range.from,
      lte: range.to,
    },
  };
  if (scope.buildingIds?.length) {
    where.buildingId =
      scope.buildingIds.length === 1
        ? scope.buildingIds[0]
        : { in: scope.buildingIds };
  }

  const [total, statusGroups, buildingGroups] = await Promise.all([
    prisma.maintenanceRequest.count({ where }),
    prisma.maintenanceRequest.groupBy({
      by: ["status"],
      where,
      _count: { _all: true },
    }),
    prisma.maintenanceRequest.groupBy({
      by: ["buildingId"],
      where,
      _count: { _all: true },
    }),
  ]);

  const byStatus: Record<MaintenanceStatus, number> = { ...EMPTY_BY_STATUS };
  for (const row of statusGroups) {
    byStatus[row.status] = row._count._all;
  }

  const sortedBuildings = [...buildingGroups].sort(
    (a, b) => b._count._all - a._count._all,
  );
  const topBuildingSlice = sortedBuildings.slice(0, 15);
  const ids = topBuildingSlice.map((b) => b.buildingId);
  const buildings =
    ids.length === 0
      ? []
      : await prisma.building.findMany({
          where: {
            companyId: scope.companyId,
            id: { in: ids },
            isDeleted: false,
          },
          select: { id: true, name: true },
        });
  const nameMap = new Map(buildings.map((b) => [b.id, b.name]));

  const topBuildings = topBuildingSlice.map((g) => ({
    buildingId: g.buildingId,
    name: nameMap.get(g.buildingId) ?? "Building",
    count: g._count._all,
  }));

  return {
    total,
    range: {
      from: range.from.toISOString(),
      to: range.to.toISOString(),
    },
    byStatus,
    topBuildings,
  };
}
