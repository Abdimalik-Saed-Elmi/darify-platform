import prisma from "@/lib/prisma";
import { notCancelled } from "@/utils/mongo-filters";
import { monthKey, enumerateMonths } from "@/utils/date-buckets";
import type { DateRange, ReportScope } from "./types";

const MAINTENANCE_PATTERN = /maintenance|repair|facility|upkeep/i;

export type MaintenanceCostsResult = {
  grandTotal: number;
  byBuilding: Array<{ buildingId: string | null; buildingName: string; total: number }>;
  byCategory: Array<{ categoryId: string; categoryName: string; total: number }>;
  byDate: Array<{ month: string; total: number }>;
  rows: Array<{
    id: string;
    title: string;
    category: string;
    building: string;
    amount: number;
    date: string;
  }>;
};

export async function getMaintenanceCostsReport(
  scope: ReportScope,
  range: DateRange,
): Promise<MaintenanceCostsResult> {
  const categories = await prisma.expenseCategory.findMany({
    where: { companyId: scope.companyId, isDeleted: false, isActive: true },
    select: { id: true, name: true },
  });

  let categoryIds = categories
    .filter((c) => MAINTENANCE_PATTERN.test(c.name))
    .map((c) => c.id);

  if (categoryIds.length === 0) {
    categoryIds = categories.map((c) => c.id);
  }

  const expenses = await prisma.expense.findMany({
    where: {
      companyId: scope.companyId,
      createdAt: { gte: range.from, lte: range.to },
      categoryId: { in: categoryIds },
      AND: [notCancelled("Expense")],
      ...(scope.buildingIds?.length
        ? { buildingId: { in: scope.buildingIds } }
        : {}),
    },
    include: {
      category: { select: { id: true, name: true } },
      building: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  const bMap = new Map<string | null, { name: string; total: number }>();
  const cMap = new Map<string, { name: string; total: number }>();
  const monthMap = new Map<string, number>();
  let grandTotal = 0;

  const rows = expenses.map((e) => {
    grandTotal += e.amount;
    const bid = e.buildingId;
    const bname = e.building?.name ?? "Unassigned";
    const bx = bMap.get(bid) ?? { name: bname, total: 0 };
    bx.total += e.amount;
    bMap.set(bid, bx);

    const cx = cMap.get(e.categoryId) ?? { name: e.category.name, total: 0 };
    cx.total += e.amount;
    cMap.set(e.categoryId, cx);

    const mk = monthKey(e.createdAt);
    monthMap.set(mk, (monthMap.get(mk) ?? 0) + e.amount);

    return {
      id: e.id,
      title: e.title,
      category: e.category.name,
      building: bname,
      amount: round2(e.amount),
      date: e.createdAt.toISOString(),
    };
  });

  return {
    grandTotal: round2(grandTotal),
    byBuilding: [...bMap.entries()]
      .map(([buildingId, v]) => ({
        buildingId,
        buildingName: v.name,
        total: round2(v.total),
      }))
      .sort((a, b) => b.total - a.total),
    byCategory: [...cMap.entries()]
      .map(([categoryId, v]) => ({
        categoryId,
        categoryName: v.name,
        total: round2(v.total),
      }))
      .sort((a, b) => b.total - a.total),
    byDate: enumerateMonths(range.from, range.to).map((m) => ({
      month: m.key,
      total: round2(monthMap.get(m.key) ?? 0),
    })),
    rows,
  };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
