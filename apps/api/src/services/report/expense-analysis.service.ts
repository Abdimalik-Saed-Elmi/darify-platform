import prisma from "@/lib/prisma";
import { notCancelled } from "@/utils/mongo-filters";
import { monthKey, enumerateMonths } from "@/utils/date-buckets";
import type { DateRange, ReportScope } from "./types";

export type ExpenseByCategoryRow = {
  categoryId: string;
  categoryName: string;
  total: number;
};

export type ExpenseAnalysisResult = {
  byCategory: ExpenseByCategoryRow[];
  byMonth: Array<{ month: string; total: number }>;
  byBuilding: Array<{
    buildingId: string | null;
    buildingName: string;
    total: number;
  }>;
  grandTotal: number;
};

export async function getExpenseAnalysis(
  scope: ReportScope,
  range: DateRange,
): Promise<ExpenseAnalysisResult> {
  const expenseWhere = {
    companyId: scope.companyId,
    AND: [notCancelled("Expense")],
    createdAt: { gte: range.from, lte: range.to },
    ...(scope.buildingIds?.length && !scope.unitIds?.length
      ? { buildingId: { in: scope.buildingIds } }
      : {}),
  };

  const expenses = await prisma.expense.findMany({
    where: expenseWhere,
    select: {
      amount: true,
      createdAt: true,
      buildingId: true,
      categoryId: true,
      category: { select: { name: true } },
      building: { select: { name: true } },
    },
  });

  if (scope.unitIds?.length) {
    return {
      byCategory: [],
      byMonth: enumerateMonths(range.from, range.to).map((m) => ({
        month: m.key,
        total: 0,
      })),
      byBuilding: [],
      grandTotal: 0,
    };
  }

  const catMap = new Map<string, { name: string; total: number }>();
  const monthMap = new Map<string, number>();
  const bMap = new Map<string | null, { name: string; total: number }>();

  let grandTotal = 0;
  for (const e of expenses) {
    grandTotal += e.amount;
    const c = catMap.get(e.categoryId) ?? { name: e.category.name, total: 0 };
    c.total += e.amount;
    catMap.set(e.categoryId, c);

    const mk = monthKey(e.createdAt);
    monthMap.set(mk, (monthMap.get(mk) ?? 0) + e.amount);

    const bid = e.buildingId;
    const bname = e.building?.name ?? "Unassigned";
    const bx = bMap.get(bid) ?? { name: bname, total: 0 };
    bx.total += e.amount;
    bMap.set(bid, bx);
  }

  const months = enumerateMonths(range.from, range.to);
  const byMonth = months.map((m) => ({
    month: m.key,
    total: round2(monthMap.get(m.key) ?? 0),
  }));

  const byCategory: ExpenseByCategoryRow[] = [...catMap.entries()].map(
    ([categoryId, v]) => ({
      categoryId,
      categoryName: v.name,
      total: round2(v.total),
    }),
  );
  byCategory.sort((a, b) => b.total - a.total);

  const byBuilding = [...bMap.entries()].map(([buildingId, v]) => ({
    buildingId,
    buildingName: v.name,
    total: round2(v.total),
  }));
  byBuilding.sort((a, b) => b.total - a.total);

  return {
    byCategory,
    byMonth,
    byBuilding,
    grandTotal: round2(grandTotal),
  };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
