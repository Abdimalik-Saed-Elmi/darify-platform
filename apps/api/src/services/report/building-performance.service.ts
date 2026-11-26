import { FinancialPaymentStatus } from "@prisma/client";
import { notCancelled } from "@/utils/mongo-filters";
import prisma from "@/lib/prisma";
import type { DateRange, ReportScope } from "./types";
import { getOccupancySnapshot } from "./occupancy.service";
import { scopedFinancialPaymentWhere } from "./collected-income.service";

export type BuildingPerformanceRow = {
  buildingId: string;
  buildingName: string;
  income: number;
  expenses: number;
  noi: number;
  occupancyRate: number;
};

export async function getBuildingPerformance(
  scope: ReportScope,
  range: DateRange,
): Promise<BuildingPerformanceRow[]> {
  const buildings = await prisma.building.findMany({
    where: {
      companyId: scope.companyId,
      isDeleted: false,
      ...(scope.buildingIds?.length
        ? { id: { in: scope.buildingIds } }
        : {}),
    },
    select: { id: true, name: true },
  });

  const occ = await getOccupancySnapshot(scope);
  const occMap = new Map(
    occ.buildings.map((b) => [b.buildingId, b.occupancyRate]),
  );

  const out: BuildingPerformanceRow[] = [];

  for (const b of buildings) {
    const [financialIncAgg, expAgg] = await Promise.all([
      prisma.financialPayment.aggregate({
        where: {
          ...scopedFinancialPaymentWhere({ companyId: scope.companyId, buildingIds: [b.id] }),
          status: { not: FinancialPaymentStatus.REFUNDED },
          paidAt: { gte: range.from, lte: range.to },
        },
        _sum: { amount: true },
      }),
      prisma.expense.aggregate({
        where: {
          companyId: scope.companyId,
          buildingId: b.id,
          createdAt: { gte: range.from, lte: range.to },
          AND: [notCancelled("Expense")],
        },
        _sum: { amount: true },
      }),
    ]);

    const income = financialIncAgg._sum.amount ?? 0;
    const expenses = expAgg._sum.amount ?? 0;
    const noi = income - expenses;
    out.push({
      buildingId: b.id,
      buildingName: b.name,
      income: round2(income),
      expenses: round2(expenses),
      noi: round2(noi),
      occupancyRate: occMap.get(b.id) ?? 0,
    });
  }

  out.sort((a, b) => b.noi - a.noi);
  return out;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
