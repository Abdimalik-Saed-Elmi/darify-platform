import { notCancelled, notTrue } from "@/utils/mongo-filters";
import {
  LeaseStatus,
  FinancialPaymentStatus,
  RentScheduleStatus,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import { countUnitsByOccupancy } from "@/services/unit-occupancy.service";
import { occupancyUnitWhere } from "@/utils/occupancy";
import { endOfUtcMonth, monthKey, startOfUtcMonth } from "@/utils/date-buckets";

export type PlatformSummaryResult = {
  rentCollectedMTD: number;
  outstandingTotal: number;
  expensesMTD: number;
  activeLeases: number;
  totalUnits: number;
  occupiedUnits: number;
  occupancyRate: number;
  monthlySeries: Array<{ month: string; revenue: number }>;
};

export async function getPlatformSummary(): Promise<PlatformSummaryResult> {
  const now = new Date();
  const monthStart = startOfUtcMonth(now);
  const monthEnd = endOfUtcMonth(now);

  const from12 = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));

  const [
    rentCollectedMTD,
    expensesMTD,
    activeLeases,
    totalUnits,
    occupiedUnits,
    payments12,
    outstandingAgg,
  ] = await Promise.all([
    prisma.financialPayment.aggregate({
      where: {
        isDeleted: false,
        status: { not: FinancialPaymentStatus.REFUNDED },
        AND: [notTrue("fromSecurityDeposit", "FinancialPayment"), notTrue("fromHoldingDeposit", "FinancialPayment")],
        paidAt: { gte: monthStart, lte: monthEnd },
      },
      _sum: { amount: true },
    }),
    prisma.expense.aggregate({
      where: {
        createdAt: { gte: monthStart, lte: monthEnd },
        AND: [notCancelled("Expense")],
      },
      _sum: { amount: true },
    }),
    prisma.lease.count({
      where: { isDeleted: false, status: LeaseStatus.ACTIVE },
    }),
    prisma.unit.count({ where: { isDeleted: false } }),
    // Occupancy is derived from active Leases, never from Unit.status.
    prisma.unit.count({
      where: { isDeleted: false, ...occupancyUnitWhere("OCCUPIED") },
    }),
    prisma.financialPayment.findMany({
      where: {
        isDeleted: false,
        status: { not: FinancialPaymentStatus.REFUNDED },
        AND: [notTrue("fromSecurityDeposit", "FinancialPayment"), notTrue("fromHoldingDeposit", "FinancialPayment")],
        paidAt: { gte: from12, lte: now },
      },
      select: { amount: true, paidAt: true },
    }),
    prisma.rentSchedule.findMany({
      where: {
        isDeleted: false,
        status: {
          notIn: [RentScheduleStatus.PAID, RentScheduleStatus.WAIVED],
        },
      },
      select: { expectedAmount: true, paidAmount: true, status: true },
    }),
  ]);

  let outstandingTotal = 0;
  for (const s of outstandingAgg) {
    if (s.status === RentScheduleStatus.WAIVED) continue;
    outstandingTotal += Math.max(0, s.expectedAmount - s.paidAmount);
  }

  const byMonth = new Map<string, number>();
  for (const p of payments12) {
    const k = monthKey(p.paidAt);
    byMonth.set(k, (byMonth.get(k) ?? 0) + p.amount);
  }

  const monthlySeries: Array<{ month: string; revenue: number }> = [];
  let cur = startOfUtcMonth(from12);
  const endM = endOfUtcMonth(now);
  while (cur.getTime() <= endM.getTime()) {
    const k = monthKey(cur);
    monthlySeries.push({
      month: k,
      revenue: round2(byMonth.get(k) ?? 0),
    });
    cur = new Date(Date.UTC(cur.getUTCFullYear(), cur.getUTCMonth() + 1, 1));
  }

  const occRate = totalUnits > 0 ? occupiedUnits / totalUnits : 0;

  return {
    rentCollectedMTD: round2(rentCollectedMTD._sum.amount ?? 0),
    outstandingTotal: round2(outstandingTotal),
    expensesMTD: round2(expensesMTD._sum.amount ?? 0),
    activeLeases,
    totalUnits,
    occupiedUnits,
    occupancyRate: round4(occRate),
    monthlySeries,
  };
}

export type CompanyFinancialRow = {
  companyId: string;
  companyName: string;
  rentCollected: number;
  expenses: number;
  noi: number;
  occupancyRate: number;
  activeLeases: number;
};

export async function getCompaniesFinancials(
  range: { from: Date; to: Date },
): Promise<CompanyFinancialRow[]> {
  const companies = await prisma.company.findMany({
    where: { isDeleted: false },
    select: { id: true, name: true },
  });

  const out: CompanyFinancialRow[] = [];

  for (const c of companies) {
    const [income, expense, units, activeLeaseCount] = await Promise.all([
      prisma.financialPayment.aggregate({
        where: {
          companyId: c.id,
          isDeleted: false,
          status: { not: FinancialPaymentStatus.REFUNDED },
        AND: [notTrue("fromSecurityDeposit", "FinancialPayment"), notTrue("fromHoldingDeposit", "FinancialPayment")],
          paidAt: { gte: range.from, lte: range.to },
        },
        _sum: { amount: true },
      }),
      prisma.expense.aggregate({
        where: {
          companyId: c.id,
          createdAt: { gte: range.from, lte: range.to },
          AND: [notCancelled("Expense")],
        },
        _sum: { amount: true },
      }),
      countUnitsByOccupancy({ companyId: c.id, isDeleted: false }),
      prisma.lease.count({
        where: {
          companyId: c.id,
          isDeleted: false,
          status: LeaseStatus.ACTIVE,
        },
      }),
    ]);

    const total = units.total;
    const occCount = units.occupied;

    const rentCollected = income._sum.amount ?? 0;
    const expenses = expense._sum.amount ?? 0;
    out.push({
      companyId: c.id,
      companyName: c.name,
      rentCollected: round2(rentCollected),
      expenses: round2(expenses),
      noi: round2(rentCollected - expenses),
      occupancyRate: total > 0 ? round4(occCount / total) : 0,
      activeLeases: activeLeaseCount,
    });
  }

  out.sort((a, b) => b.rentCollected - a.rentCollected);
  return out;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
function round4(n: number) {
  return Math.round(n * 10000) / 10000;
}
