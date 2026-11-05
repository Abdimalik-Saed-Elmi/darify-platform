import { FinancialPaymentStatus } from "@prisma/client";
import prisma from "@/lib/prisma";
import { enumerateMonths } from "@/utils/date-buckets";
import type { DateRange, ReportScope } from "./types";
import {
  billingMonthKeyInRange,
  monthRangeKeys,
  resolveFinancialPaymentBillingMonth,
} from "./billing-month-attribution";
import {
  aggregateCollectedIncome,
  scopedFinancialPaymentWhere,
} from "./collected-income.service";

export type MonthlyIncomeResult = {
  series: Array<{ month: string; total: number }>;
  total: number;
  previousPeriodTotal?: number;
  popDeltaPercent?: number;
};

export async function getMonthlyIncome(
  scope: ReportScope,
  range: DateRange,
): Promise<MonthlyIncomeResult> {
  const months = enumerateMonths(range.from, range.to);
  const { fromKey, toKey } = monthRangeKeys(range);

  const financialPayments = await prisma.financialPayment.findMany({
      where: {
        ...scopedFinancialPaymentWhere(scope),
        status: { not: FinancialPaymentStatus.REFUNDED },
        OR: [
          {
            invoice: {
              periodStartDate: { gte: range.from, lte: range.to },
            },
          },
          {
            AND: [
              { invoiceId: null },
              { paymentMonth: { gte: fromKey, lte: toKey } },
            ],
          },
        ],
      },
      select: {
        amount: true,
        paymentMonth: true,
        paidAt: true,
        invoice: { select: { periodStartDate: true } },
      },
    });

  const byMonth = new Map<string, number>();

  for (const row of financialPayments) {
    const key = resolveFinancialPaymentBillingMonth(row);
    if (billingMonthKeyInRange(key, range)) {
      byMonth.set(key, (byMonth.get(key) ?? 0) + row.amount);
    }
  }

  let total = 0;
  const series = months.map((m) => {
    const t = byMonth.get(m.key) ?? 0;
    total += t;
    return { month: m.key, total: round2(t) };
  });

  const spanMs = range.to.getTime() - range.from.getTime();
  const prevTo = new Date(range.from.getTime() - 1);
  const prevFrom = new Date(prevTo.getTime() - spanMs);

  const previousPeriodTotal = round2(
    await aggregateCollectedIncome(scope, { from: prevFrom, to: prevTo }),
  );
  const popDeltaPercent =
    previousPeriodTotal > 0
      ? round4((total - previousPeriodTotal) / previousPeriodTotal)
      : undefined;

  return {
    series,
    total: round2(total),
    previousPeriodTotal,
    popDeltaPercent,
  };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
function round4(n: number) {
  return Math.round(n * 10000) / 10000;
}
