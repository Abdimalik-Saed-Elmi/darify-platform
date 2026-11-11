import { InvoiceStatus } from "@prisma/client";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { unitBuildingId, unitPlaceKey, unitPlaceNamer } from "@/utils/unit-place";
import type { DateRange, ReportScope } from "./types";
import { scopedLeaseWhere } from "./types";

export type OutstandingLeaseRow = {
  leaseId: string;
  contractNumber: string | null;
  outstanding: number;
  rentOutstanding: number;
  depositOutstanding: number;
  unitNumber: string;
  /** null for a Unit with no Building (ADR-028); the place is then the Property. */
  buildingId: string | null;
  buildingName: string;
  status: string;
};

export type OutstandingBuildingRow = {
  /** null for a Unit with no Building (ADR-028); the place is then the Property. */
  buildingId: string | null;
  buildingName: string;
  outstanding: number;
  leaseCount: number;
};

export type OutstandingResult = {
  byLease: OutstandingLeaseRow[];
  byBuilding: OutstandingBuildingRow[];
  totalOutstanding: number;
};

export type OutstandingBreakdown = {
  rentOutstanding: number;
  depositOutstanding: number;
  total: number;
};

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function scopedInvoiceWhere(
  scope: ReportScope,
  period?: DateRange,
): Prisma.InvoiceWhereInput {
  const base: Prisma.InvoiceWhereInput = {
    companyId: scope.companyId,
    isDeleted: false,
    status: { notIn: [InvoiceStatus.PAID, InvoiceStatus.CANCELLED] },
    balance: { gt: 0 },
  };
  if (scope.buildingIds?.length) {
    base.buildingId = { in: scope.buildingIds };
  }
  if (period) {
    // Outstanding for the billing month the invoice is FOR.
    base.periodStartDate = { gte: period.from, lte: period.to };
  }
  return base;
}

/** Sum of open invoice balances (invoice-only pending). All-time when no period. */
export async function getInvoiceOutstandingTotal(
  scope: ReportScope,
  period?: DateRange,
): Promise<number> {
  const agg = await prisma.invoice.aggregate({
    where: scopedInvoiceWhere(scope, period),
    _sum: { balance: true },
  });
  return round2(agg._sum.balance ?? 0);
}

/**
 * Pending outstanding from invoices only — no rent schedules.
 * Periods without an invoice are not counted as pending.
 */
export async function computeOutstandingBreakdownBulk(
  leaseIds: string[],
): Promise<Map<string, OutstandingBreakdown>> {
  const map = new Map<string, OutstandingBreakdown>();
  if (!leaseIds.length) return map;

  for (const id of leaseIds) {
    map.set(id, { rentOutstanding: 0, depositOutstanding: 0, total: 0 });
  }

  const openInvoices = await prisma.invoice.findMany({
    where: {
      leaseId: { in: leaseIds },
      isDeleted: false,
      status: { notIn: [InvoiceStatus.PAID, InvoiceStatus.CANCELLED] },
      balance: { gt: 0 },
    },
    select: {
      leaseId: true,
      balance: true,
      includesSecurityDeposit: true,
      securityDepositAmount: true,
    },
  });

  for (const inv of openInvoices) {
    if (!inv.leaseId) continue;
    const row = map.get(inv.leaseId)!;
    const balance = inv.balance;

    if (inv.includesSecurityDeposit && (inv.securityDepositAmount ?? 0) > 0) {
      const depositDue = Math.min(balance, inv.securityDepositAmount ?? balance);
      row.depositOutstanding = round2(row.depositOutstanding + depositDue);
      row.rentOutstanding = round2(
        row.rentOutstanding + Math.max(0, balance - depositDue),
      );
    } else {
      row.rentOutstanding = round2(row.rentOutstanding + balance);
    }

    row.total = round2(row.rentOutstanding + row.depositOutstanding);
  }

  return map;
}

/** Aggregate outstanding totals (rent + deposit) per lease. */
export async function computeOutstandingBulk(
  leaseIds: string[],
): Promise<Map<string, number>> {
  const breakdown = await computeOutstandingBreakdownBulk(leaseIds);
  const map = new Map<string, number>();
  for (const [id, b] of breakdown) {
    map.set(id, b.total);
  }
  return map;
}

export async function getOutstandingBreakdownForLease(
  leaseId: string,
): Promise<OutstandingBreakdown> {
  const map = await computeOutstandingBreakdownBulk([leaseId]);
  return (
    map.get(leaseId) ?? {
      rentOutstanding: 0,
      depositOutstanding: 0,
      total: 0,
    }
  );
}

export async function getOutstandingForLease(leaseId: string): Promise<number> {
  const b = await getOutstandingBreakdownForLease(leaseId);
  return b.total;
}

export async function getOutstandingByLeaseAndBuilding(
  scope: ReportScope,
): Promise<OutstandingResult> {
  const leases = await prisma.lease.findMany({
    where: scopedLeaseWhere(scope),
    select: {
      id: true,
      contractNumber: true,
      status: true,
      unit: {
        select: {
          unitNumber: true,
          propertyId: true,
          building: { select: { id: true, name: true } },
        },
      },
    },
  });
  const place = await unitPlaceNamer(prisma, leases.map((l) => l.unit));

  const ids = leases.map((l) => l.id);
  const bulk = await computeOutstandingBreakdownBulk(ids);

  const byLease: OutstandingLeaseRow[] = [];
  const byB = new Map<
    string,
    { buildingId: string | null; name: string; outstanding: number; count: number }
  >();

  let total = 0;
  for (const l of leases) {
    const o = bulk.get(l.id) ?? {
      rentOutstanding: 0,
      depositOutstanding: 0,
      total: 0,
    };
    if (o.total <= 0) continue;
    total += o.total;
    byLease.push({
      leaseId: l.id,
      contractNumber: l.contractNumber,
      outstanding: round2(o.total),
      rentOutstanding: o.rentOutstanding,
      depositOutstanding: o.depositOutstanding,
      unitNumber: l.unit.unitNumber,
      buildingId: unitBuildingId(l.unit),
      buildingName: place(l.unit),
      status: l.status,
    });
    const bid = unitPlaceKey(l.unit);
    const ex = byB.get(bid) ?? {
      buildingId: unitBuildingId(l.unit),
      name: place(l.unit),
      outstanding: 0,
      count: 0,
    };
    ex.outstanding += o.total;
    ex.count += 1;
    byB.set(bid, ex);
  }

  const byBuilding: OutstandingBuildingRow[] = [...byB.entries()].map(
    ([, v]) => ({
      buildingId: v.buildingId,
      buildingName: v.name,
      outstanding: round2(v.outstanding),
      leaseCount: v.count,
    }),
  );
  byBuilding.sort((a, b) => b.outstanding - a.outstanding);
  byLease.sort((a, b) => b.outstanding - a.outstanding);

  const companyTotal = await getInvoiceOutstandingTotal(scope);

  return {
    byLease,
    byBuilding,
    totalOutstanding: companyTotal,
  };
}
