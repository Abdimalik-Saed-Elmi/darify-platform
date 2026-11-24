import { LeaseStatus } from "@prisma/client";
import { addDays } from "date-fns";
import prisma from "@/lib/prisma";
import type { DateRange, ReportScope } from "./types";
import { scopedLeaseWhere } from "./types";

export type LeaseAnalyticsResult = {
  byStatus: Record<string, number>;
  expiringInDays: { d30: number; d60: number; d90: number };
  terminationsInRange: number;
  renewalsInRange: number;
  averageRent: number;
  averageLeaseLengthDays: number | null;
};

export async function getLeaseAnalytics(
  scope: ReportScope,
  range: DateRange,
): Promise<LeaseAnalyticsResult> {
  const base = scopedLeaseWhere(scope);

  const all = await prisma.lease.findMany({
    where: base,
    select: {
      status: true,
      rentAmount: true,
      startDate: true,
      endDate: true,
      terminatedAt: true,
      updatedAt: true,
    },
  });

  const byStatus: Record<string, number> = {};
  for (const s of Object.values(LeaseStatus)) {
    byStatus[s] = 0;
  }
  let rentSum = 0;
  let lengthSum = 0;
  let lengthCount = 0;

  const now = new Date();
  const d30 = addDays(now, 30);
  const d60 = addDays(now, 60);
  const d90 = addDays(now, 90);

  let exp30 = 0,
    exp60 = 0,
    exp90 = 0;
  let terminations = 0;
  let renewals = 0;

  for (const l of all) {
    byStatus[l.status] = (byStatus[l.status] ?? 0) + 1;
    rentSum += l.rentAmount;

    const end = l.endDate;
    if (
      l.status === LeaseStatus.ACTIVE &&
      end &&
      end > now
    ) {
      if (end <= d30) exp30 += 1;
      if (end <= d60) exp60 += 1;
      if (end <= d90) exp90 += 1;
    }

    if (
      l.status === LeaseStatus.TERMINATED &&
      l.terminatedAt &&
      l.terminatedAt >= range.from &&
      l.terminatedAt <= range.to
    ) {
      terminations += 1;
    }

    if (
      l.status === LeaseStatus.RENEWED &&
      l.updatedAt >= range.from &&
      l.updatedAt <= range.to
    ) {
      renewals += 1;
    }

    if (l.endDate) {
      const days = Math.max(
        0,
        (l.endDate.getTime() - l.startDate.getTime()) / 86400000,
      );
      lengthSum += days;
      lengthCount += 1;
    }
  }

  return {
    byStatus,
    expiringInDays: { d30: exp30, d60: exp60, d90: exp90 },
    terminationsInRange: terminations,
    renewalsInRange: renewals,
    averageRent: all.length ? round2(rentSum / all.length) : 0,
    averageLeaseLengthDays:
      lengthCount > 0 ? Math.round(lengthSum / lengthCount) : null,
  };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
