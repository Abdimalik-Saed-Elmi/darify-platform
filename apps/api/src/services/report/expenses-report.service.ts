import prisma from "@/lib/prisma";
import { notCancelled } from "@/utils/mongo-filters";
import { monthKey, enumerateMonths } from "@/utils/date-buckets";
import type { DateRange, ReportScope } from "./types";

export type ExpensesReportRow = {
  id: string;
  title: string;
  category: string;
  building: string;
  amount: number;
  date: string;
};

export type ExpensesReportResult = {
  grandTotal: number;
  byCategory: Array<{ categoryId: string; categoryName: string; total: number }>;
  byDate: Array<{ month: string; total: number }>;
  rows: ExpensesReportRow[];
};

export async function getExpensesReport(
  scope: ReportScope,
  range: DateRange,
  categoryId?: string,
): Promise<ExpensesReportResult> {
  const expenses = await prisma.expense.findMany({
    where: {
      companyId: scope.companyId,
      createdAt: { gte: range.from, lte: range.to },
      AND: [notCancelled("Expense")],
      ...(scope.buildingIds?.length
        ? { buildingId: { in: scope.buildingIds } }
        : {}),
      ...(categoryId ? { categoryId } : {}),
    },
    include: {
      category: { select: { id: true, name: true } },
      building: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  const catMap = new Map<string, { name: string; total: number }>();
  const monthMap = new Map<string, number>();
  let grandTotal = 0;

  const rows: ExpensesReportRow[] = expenses.map((e) => {
    grandTotal += e.amount;
    const c = catMap.get(e.categoryId) ?? { name: e.category.name, total: 0 };
    c.total += e.amount;
    catMap.set(e.categoryId, c);
    const mk = monthKey(e.createdAt);
    monthMap.set(mk, (monthMap.get(mk) ?? 0) + e.amount);

    return {
      id: e.id,
      title: e.title,
      category: e.category.name,
      building: e.building?.name ?? "Unassigned",
      amount: round2(e.amount),
      date: e.createdAt.toISOString(),
    };
  });

  const byCategory = [...catMap.entries()]
    .map(([categoryId, v]) => ({
      categoryId,
      categoryName: v.name,
      total: round2(v.total),
    }))
    .sort((a, b) => b.total - a.total);

  const byDate = enumerateMonths(range.from, range.to).map((m) => ({
    month: m.key,
    total: round2(monthMap.get(m.key) ?? 0),
  }));

  return {
    grandTotal: round2(grandTotal),
    byCategory,
    byDate,
    rows,
  };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
