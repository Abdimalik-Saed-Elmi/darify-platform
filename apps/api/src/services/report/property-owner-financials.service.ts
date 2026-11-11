import { FinancialPaymentStatus, LeaseStatus } from "@prisma/client";
import { chargeSplitsForPayments } from "@/services/financial/payment-allocation.service";
import prisma from "@/lib/prisma";
import { unitPlaceNamer } from "@/utils/unit-place";
import { computeOutstandingBulk } from "./outstanding.service";
import { getOverdueSchedules } from "./overdue.service";
import type { ReportScope } from "./types";

export type PropertyOwnerFinancialsResult = {
  perUnit: Array<{
    unitId: string;
    unitNumber: string;
    buildingName: string;
    activeLeaseId: string | null;
    rentCollectedYTD: number;
    outstanding: number;
    lastPaymentAt: string | null;
  }>;
  totals: {
    rentYTD: number;
    outstanding: number;
    overdueCount: number;
  };
};

export async function getPropertyOwnerFinancials(input: {
  companyId: string;
  unitIds: string[];
}): Promise<PropertyOwnerFinancialsResult> {
  if (!input.unitIds.length) {
    return {
      perUnit: [],
      totals: { rentYTD: 0, outstanding: 0, overdueCount: 0 },
    };
  }

  const now = new Date();
  const ytdStart = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));

  const units = await prisma.unit.findMany({
    where: {
      id: { in: input.unitIds },
      companyId: input.companyId,
      isDeleted: false,
    },
    select: {
      id: true,
      unitNumber: true,
      propertyId: true,
      building: { select: { name: true } },
    },
  });
  const place = await unitPlaceNamer(prisma, units);

  const activeLeases = await prisma.lease.findMany({
    where: {
      companyId: input.companyId,
      isDeleted: false,
      status: LeaseStatus.ACTIVE,
      unitId: { in: input.unitIds },
    },
    select: { id: true, unitId: true },
  });

  const leaseByUnit = new Map<string, string>();
  for (const l of activeLeases) {
    leaseByUnit.set(l.unitId, l.id);
  }

  const leaseIds = activeLeases.map((l) => l.id);
  const outstandingMap = await computeOutstandingBulk(leaseIds);

  const paymentsYtd = await prisma.financialPayment.findMany({
    where: {
      companyId: input.companyId,
      isDeleted: false,
      status: { not: FinancialPaymentStatus.REFUNDED },
      paidAt: { gte: ytdStart, lte: now },
      leaseId: { not: null },
      unitId: { in: input.unitIds },
    },
    select: {
      id: true,
      amount: true,
      paidAt: true,
      leaseId: true,
      invoiceId: true,
      allocatedRent: true,
      allocatedDeposit: true,
      allocatedWater: true,
      allocatedElectricity: true,
      allocatedWaste: true,
      invoice: {
        select: {
          id: true,
          includesSecurityDeposit: true,
          rentAmount: true,
          securityDepositAmount: true,
          waterAmount: true,
          electricityAmount: true,
          wasteAmount: true,
          totalAmount: true,
        },
      },
    },
  });
  // Owners earn only the rent share of each Payment.
  const splits = await chargeSplitsForPayments(input.companyId, paymentsYtd);

  const ytdByLease = new Map<string, number>();
  const lastPaidByLease = new Map<string, Date>();
  for (const p of paymentsYtd) {
    if (!p.leaseId) continue;
    const rent = splits.get(p.id)?.RENT ?? 0;
    ytdByLease.set(p.leaseId, (ytdByLease.get(p.leaseId) ?? 0) + rent);
    const prev = lastPaidByLease.get(p.leaseId);
    if (!prev || p.paidAt > prev) lastPaidByLease.set(p.leaseId, p.paidAt);
  }

  const scope: ReportScope = {
    companyId: input.companyId,
    unitIds: input.unitIds,
  };
  const overdue = await getOverdueSchedules(scope, now);

  const perUnit: PropertyOwnerFinancialsResult["perUnit"] = [];
  let rentYTD = 0;
  let outstanding = 0;

  for (const u of units) {
    const lid = leaseByUnit.get(u.id) ?? null;
    const ry = lid ? ytdByLease.get(lid) ?? 0 : 0;
    const out = lid ? outstandingMap.get(lid) ?? 0 : 0;
    rentYTD += ry;
    outstanding += out;
    const last = lid ? lastPaidByLease.get(lid) : undefined;
    perUnit.push({
      unitId: u.id,
      unitNumber: u.unitNumber,
      buildingName: place(u),
      activeLeaseId: lid,
      rentCollectedYTD: round2(ry),
      outstanding: round2(out),
      lastPaymentAt: last ? last.toISOString() : null,
    });
  }

  return {
    perUnit,
    totals: {
      rentYTD: round2(rentYTD),
      outstanding: round2(outstanding),
      overdueCount: overdue.rows.length,
    },
  };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
