import { InvoiceStatus, LeaseTenantRole, RentScheduleStatus } from "@prisma/client";
import { startOfDay, differenceInCalendarDays } from "date-fns";
import prisma from "@/lib/prisma";
import { unitBuildingId, unitPlaceNamer } from "@/utils/unit-place";
import type { ReportScope } from "./types";
import { scopedLeaseWhere } from "./types";

export type AgingBucket = "1-30" | "31-60" | "61-90" | "90+";

function bucketForDays(days: number): AgingBucket {
  if (days <= 30) return "1-30";
  if (days <= 60) return "31-60";
  if (days <= 90) return "61-90";
  return "90+";
}

export type OverdueRow = {
  scheduleId: string;
  leaseId: string;
  dueDate: string;
  expectedAmount: number;
  paidAmount: number;
  outstanding: number;
  status: RentScheduleStatus;
  agingBucket: AgingBucket;
  daysPastDue: number;
  unitNumber: string;
  /** null for a Unit with no Building (ADR-028). */
  buildingId: string | null;
  buildingName: string;
  primaryTenantName: string | null;
};

export type OverdueResult = {
  rows: OverdueRow[];
  bucketTotals: Record<AgingBucket, { count: number; amount: number }>;
  totalOutstanding: number;
};

export async function getOverdueSchedules(
  scope: ReportScope,
  asOf: Date = new Date(),
): Promise<OverdueResult> {
  const leaseWhere = scopedLeaseWhere(scope);
  const asOfDay = startOfDay(asOf);

  // Units first, then Buildings: the order scopedLeaseWhere uses for the schedules below.
  const placeFilter = scope.unitIds?.length
    ? { unitId: { in: scope.unitIds } }
    : scope.buildingIds?.length
      ? { buildingId: { in: scope.buildingIds } }
      : {};

  const invoices = await prisma.invoice.findMany({
    where: {
      companyId: scope.companyId,
      isDeleted: false,
      balance: { gt: 0 },
      dueDate: { lt: asOfDay },
      status: {
        in: [
          InvoiceStatus.OVERDUE,
          InvoiceStatus.PENDING,
          InvoiceStatus.PARTIALLY_PAID,
        ],
      },
      ...placeFilter,
    },
    include: {
      tenant: {
        select: {
          displayName: true,
          user: { select: { name: true } },
        },
      },
      unit: {
        select: {
          unitNumber: true,
          propertyId: true,
          building: { select: { id: true, name: true } },
        },
      },
    },
    orderBy: { dueDate: "asc" },
  });

  const leasesWithInvoiceOverdue = new Set<string>();

  const schedules = await prisma.rentSchedule.findMany({
    where: {
      companyId: scope.companyId,
      isDeleted: false,
      status: { notIn: [RentScheduleStatus.PAID, RentScheduleStatus.WAIVED] },
      dueDate: { lt: asOfDay },
      lease: leaseWhere,
    },
    include: {
      lease: {
        include: {
          unit: {
            select: {
              unitNumber: true,
              propertyId: true,
              building: { select: { id: true, name: true } },
            },
          },
          tenants: {
            where: { isDeleted: false, role: LeaseTenantRole.PRIMARY },
            take: 1,
            include: {
              tenant: {
                select: {
                  displayName: true,
                  user: { select: { name: true } },
                },
              },
            },
          },
        },
      },
    },
    orderBy: { dueDate: "asc" },
  });

  const bucketTotals: OverdueResult["bucketTotals"] = {
    "1-30": { count: 0, amount: 0 },
    "31-60": { count: 0, amount: 0 },
    "61-90": { count: 0, amount: 0 },
    "90+": { count: 0, amount: 0 },
  };

  const rows: OverdueRow[] = [];
  let totalOutstanding = 0;
  const place = await unitPlaceNamer(prisma, [...invoices.map((i) => i.unit), ...schedules.map((s) => s.lease.unit)]);

  for (const inv of invoices) {
    const outstanding = inv.balance;
    if (outstanding <= 0.001) continue;

    if (inv.leaseId) {
      leasesWithInvoiceOverdue.add(inv.leaseId);
    }

    const due = startOfDay(inv.dueDate);
    const daysPastDue = differenceInCalendarDays(asOfDay, due);
    const agingBucket = bucketForDays(daysPastDue);
    const primary =
      inv.tenant.user?.name ?? inv.tenant.displayName ?? null;

    rows.push({
      scheduleId: inv.id,
      leaseId: inv.leaseId ?? inv.id,
      dueDate: inv.dueDate.toISOString(),
      expectedAmount: inv.totalAmount,
      paidAmount: inv.paidAmount,
      outstanding: round2(outstanding),
      status: RentScheduleStatus.OVERDUE,
      agingBucket,
      daysPastDue,
      unitNumber: inv.unit.unitNumber,
      buildingId: unitBuildingId(inv.unit),
      buildingName: place(inv.unit),
      primaryTenantName: primary,
    });

    bucketTotals[agingBucket].count += 1;
    bucketTotals[agingBucket].amount += outstanding;
    totalOutstanding += outstanding;
  }

  for (const s of schedules) {
    if (leasesWithInvoiceOverdue.has(s.leaseId)) continue;
    const outstanding = Math.max(0, s.expectedAmount - s.paidAmount);
    if (outstanding <= 0.001 && s.status === RentScheduleStatus.PENDING) {
      continue;
    }
    const due = startOfDay(s.dueDate);
    const daysPastDue = differenceInCalendarDays(asOfDay, due);
    const agingBucket = bucketForDays(daysPastDue);
    const pt = s.lease.tenants[0]?.tenant;
    const primary = pt?.user?.name ?? pt?.displayName ?? null;

    rows.push({
      scheduleId: s.id,
      leaseId: s.leaseId,
      dueDate: s.dueDate.toISOString(),
      expectedAmount: s.expectedAmount,
      paidAmount: s.paidAmount,
      outstanding: round2(outstanding),
      status: s.status,
      agingBucket,
      daysPastDue,
      unitNumber: s.lease.unit.unitNumber,
      buildingId: unitBuildingId(s.lease.unit),
      buildingName: place(s.lease.unit),
      primaryTenantName: primary,
    });

    bucketTotals[agingBucket].count += 1;
    bucketTotals[agingBucket].amount += outstanding;
    totalOutstanding += outstanding;
  }

  for (const k of Object.keys(bucketTotals) as AgingBucket[]) {
    bucketTotals[k].amount = round2(bucketTotals[k].amount);
  }

  return {
    rows,
    bucketTotals,
    totalOutstanding: round2(totalOutstanding),
  };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
