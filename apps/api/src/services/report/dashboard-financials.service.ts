import { InvoiceStatus } from "@prisma/client";
import { notCancelled } from "@/utils/mongo-filters";
import { companyUtilityUsage } from "@/services/utility/utility-usage.service";
import type { UtilityUsageSummary } from "@/services/utility/utility-usage";
import prisma from "@/lib/prisma";
import { capDateRange, endOfUtcMonth, startOfUtcMonth } from "@/utils/date-buckets";
import type { DateRange, ReportScope } from "./types";
import { scopedLeaseWhere } from "./types";
import {
  aggregateCollectedIncomeSplit,
  aggregateTotalCollectedIncomeSplit,
} from "./collected-income.service";
import { getMonthlyIncome } from "./monthly-income.service";
import { getInvoiceOutstandingTotal } from "./outstanding.service";
import { getOverdueSchedules } from "./overdue.service";

export type DashboardFinancialsResult = {
  /** Total income attributed to the billing period (not cash receipt date). */
  rentCollectedMTD: number;
  /** Rent portion of collected income (rent-first allocation). */
  rentPortionCollected: number;
  /** Security deposit portion of collected income. */
  depositPortionCollected: number;
  waterPortionCollected: number;
  electricityPortionCollected: number;
  wastePortionCollected: number;
  /** Electricity KW, water m³ and waste collections billed, with money collected (company-wide only). */
  utilityUsage: UtilityUsageSummary[];
  /** Expenses recorded in the selected dashboard period. */
  expensesInPeriod: number;
  rentExpectedMTD: number;
  collectionRateMTD: number;
  outstanding: number;
  overdueCount: number;
  overdueAmount: number;
  incomeLast12Months: Array<{ month: string; total: number }>;
  incomeLast12Total: number;
};

function incomeChartRange(period: DateRange): DateRange {
  const spanMs = period.to.getTime() - period.from.getTime();
  const approxMonthMs = 31 * 24 * 60 * 60 * 1000;
  if (spanMs <= approxMonthMs * 1.5) {
    const to = period.to;
    const from = new Date(
      Date.UTC(to.getUTCFullYear(), to.getUTCMonth() - 5, 1),
    );
    return capDateRange(from, to, 60);
  }
  return capDateRange(period.from, period.to, 60);
}

function allTimeChartRange(now: Date): DateRange {
  return capDateRange(
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1)),
    now,
    60,
  );
}

function scopedExpenseWhere(scope: ReportScope): {
  companyId: string;
  buildingId?: { in: string[] } | string;
} {
  if (scope.buildingIds?.length === 1) {
    return { companyId: scope.companyId, buildingId: scope.buildingIds[0] };
  }
  if (scope.buildingIds?.length) {
    return {
      companyId: scope.companyId,
      buildingId: { in: scope.buildingIds },
    };
  }
  return { companyId: scope.companyId };
}

export async function getDashboardFinancials(
  scope: ReportScope,
  period?: DateRange,
): Promise<DashboardFinancialsResult> {
  const now = new Date();
  const isAllTime = !period;
  const monthStart = period?.from ?? startOfUtcMonth(now);
  const monthEnd = period?.to ?? endOfUtcMonth(now);
  const leaseWhere = scopedLeaseWhere(scope);
  const chartRange = isAllTime
    ? allTimeChartRange(now)
    : incomeChartRange({ from: monthStart, to: monthEnd });

  const buildingFilter = scope.buildingIds?.length
    ? { buildingId: { in: scope.buildingIds } }
    : {};

  const expenseWhere = isAllTime
    ? scopedExpenseWhere(scope)
    : {
        ...scopedExpenseWhere(scope),
        createdAt: { gte: monthStart, lte: monthEnd },
      };

  // Billing period (invoice/schedule period), not cash receipt or due date.
  const billingPeriodFilter = isAllTime
    ? {}
    : { periodStartDate: { gte: monthStart, lte: monthEnd } };

  const [
    expectedMTD,
    invoiceExpectedMTD,
    periodCollected,
    expensesInPeriod,
    outstanding,
    overdue,
    income,
  ] = await Promise.all([
    prisma.rentSchedule.aggregate({
      where: {
        companyId: scope.companyId,
        isDeleted: false,
        ...billingPeriodFilter,
        lease: leaseWhere,
      },
      _sum: { expectedAmount: true },
    }),
    prisma.invoice.aggregate({
      where: {
        companyId: scope.companyId,
        isDeleted: false,
        status: { not: InvoiceStatus.CANCELLED },
        ...billingPeriodFilter,
        ...buildingFilter,
      },
      _sum: { totalAmount: true },
    }),
    isAllTime
      ? aggregateTotalCollectedIncomeSplit(scope)
      : aggregateCollectedIncomeSplit(scope, { from: monthStart, to: monthEnd }),
    prisma.expense.aggregate({
      where: { ...expenseWhere, AND: [notCancelled("Expense")] },
      _sum: { amount: true },
    }),
    getInvoiceOutstandingTotal(
      scope,
      isAllTime ? undefined : { from: monthStart, to: monthEnd },
    ),
    getOverdueSchedules(scope, now),
    getMonthlyIncome(scope, chartRange),
  ]);
  // Utility Providers serve the whole Company, so usage is shown only unscoped.
  const utilityUsage = scope.buildingIds?.length || scope.unitIds?.length
    ? []
    : await companyUtilityUsage(scope.companyId, isAllTime ? null : { from: monthStart, to: monthEnd });

  const scheduleExpected = expectedMTD._sum.expectedAmount ?? 0;
  const invoiceExpected = invoiceExpectedMTD._sum.totalAmount ?? 0;
  const expected =
    invoiceExpected > 0 ? invoiceExpected : scheduleExpected;
  const collectedTotal = periodCollected.total;

  return {
    rentCollectedMTD: round2(collectedTotal),
    rentPortionCollected: round2(periodCollected.rent),
    depositPortionCollected: round2(periodCollected.securityDeposit),
    waterPortionCollected: round2(periodCollected.water),
    electricityPortionCollected: round2(periodCollected.electricity),
    wastePortionCollected: round2(periodCollected.waste),
    utilityUsage,
    expensesInPeriod: round2(expensesInPeriod._sum.amount ?? 0),
    rentExpectedMTD: round2(expected),
    collectionRateMTD: expected > 0 ? round4(collectedTotal / expected) : 0,
    outstanding,
    overdueCount: overdue.rows.length,
    overdueAmount: overdue.totalOutstanding,
    incomeLast12Months: income.series,
    incomeLast12Total: income.total,
  };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
function round4(n: number) {
  return Math.round(n * 10000) / 10000;
}
