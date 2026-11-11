import { FinancialPaymentStatus, type Prisma } from "@prisma/client";
import { chargeSplitsForPayments } from "@/services/financial/payment-allocation.service";
import prisma from "@/lib/prisma";
import { enumeratePeriods, type Granularity } from "@/utils/date-buckets";
import type { DateRange, ReportScope } from "./types";
import { scopedLeaseWhere } from "./types";
import { NO_PLACE } from "@/utils/unit-place";

/** Rent share of Payments made in a window (utilities and deposits excluded). */
async function rentCollected(
  companyId: string,
  where: Prisma.FinancialPaymentWhereInput,
): Promise<{ _sum: { amount: number } }> {
  const payments = await prisma.financialPayment.findMany({
    where: {
      companyId,
      isDeleted: false,
      status: { not: FinancialPaymentStatus.REFUNDED },
      ...where,
    },
    select: {
      id: true,
      amount: true,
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
  const splits = await chargeSplitsForPayments(companyId, payments);
  let amount = 0;
  for (const split of splits.values()) amount += split.RENT;
  return { _sum: { amount } };
}

async function buildingsInScope(
  scope: ReportScope,
): Promise<Array<{ id: string; name: string }>> {
  if (scope.unitIds?.length) {
    const units = await prisma.unit.findMany({
      where: {
        id: { in: scope.unitIds },
        companyId: scope.companyId,
        isDeleted: false,
      },
      select: { building: { select: { id: true, name: true } } },
    });
    const map = new Map<string, string>();
    for (const u of units) {
      if (u.building) map.set(u.building.id, u.building.name);
    }
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }
  return prisma.building.findMany({
    where: {
      companyId: scope.companyId,
      isDeleted: false,
      ...(scope.buildingIds?.length ? { id: { in: scope.buildingIds } } : {}),
    },
    select: { id: true, name: true },
  });
}

export type RentCollectionResult = {
  totals: { expected: number; collected: number; rate: number };
  periods: Array<{
    period: string;
    expected: number;
    collected: number;
    rate: number;
  }>;
  byBuilding: Array<{
    /** null for the Units of one Property that have no Building (ADR-028); buildingName is then the Property's name. */
    buildingId: string | null;
    buildingName: string;
    expected: number;
    collected: number;
    rate: number;
  }>;
};

export async function getRentCollection(
  scope: ReportScope,
  range: DateRange,
  granularity: Granularity,
): Promise<RentCollectionResult> {
  const leaseWhere = scopedLeaseWhere(scope);
  const periods = enumeratePeriods(range.from, range.to, granularity);

  const periodRows: RentCollectionResult["periods"] = [];
  let totalExpected = 0;
  let totalCollected = 0;

  for (const p of periods) {
    const [expectedAgg, collectedAgg] = await Promise.all([
      prisma.rentSchedule.aggregate({
        where: {
          companyId: scope.companyId,
          isDeleted: false,
          dueDate: { gte: p.start, lte: p.end },
          lease: leaseWhere,
        },
        _sum: { expectedAmount: true },
      }),
      rentCollected(scope.companyId, {
        paidAt: { gte: p.start, lte: p.end },
        lease: leaseWhere,
      }),
    ]);
    const expected = expectedAgg._sum.expectedAmount ?? 0;
    const collected = collectedAgg._sum.amount ?? 0;
    const rate = expected > 0 ? collected / expected : 0;
    totalExpected += expected;
    totalCollected += collected;
    periodRows.push({
      period: p.key,
      expected: round2(expected),
      collected: round2(collected),
      rate: round4(rate),
    });
  }

  const buildings = await buildingsInScope(scope);

  const byBuilding: RentCollectionResult["byBuilding"] = [];
  for (const b of buildings) {
    const lw: typeof leaseWhere = {
      ...leaseWhere,
      unit: { isDeleted: false, buildingId: b.id },
    };
    const [ex, col] = await Promise.all([
      prisma.rentSchedule.aggregate({
        where: {
          companyId: scope.companyId,
          isDeleted: false,
          dueDate: { gte: range.from, lte: range.to },
          lease: lw,
        },
        _sum: { expectedAmount: true },
      }),
      rentCollected(scope.companyId, {
        paidAt: { gte: range.from, lte: range.to },
        lease: lw,
      }),
    ]);
    const expected = ex._sum.expectedAmount ?? 0;
    const collected = col._sum.amount ?? 0;
    byBuilding.push({
      buildingId: b.id,
      buildingName: b.name,
      expected: round2(expected),
      collected: round2(collected),
      rate: expected > 0 ? round4(collected / expected) : 0,
    });
  }

  // Units with no Building (ADR-028): one row per Property, so byBuilding still sums to the
  // totals. A Building scope (a manager's) holds no such Unit, so none is read for it.
  if (!scope.buildingIds?.length || scope.unitIds?.length) {
    const noBuilding = await prisma.unit.findMany({
      where: {
        companyId: scope.companyId,
        isDeleted: false,
        buildingId: null,
        ...(scope.unitIds?.length ? { id: { in: scope.unitIds } } : {}),
      },
      select: { id: true, propertyId: true },
    });
    const byProperty = new Map<string | null, string[]>();
    for (const u of noBuilding) byProperty.set(u.propertyId ?? null, [...(byProperty.get(u.propertyId ?? null) ?? []), u.id]);
    const propertyIds = [...byProperty.keys()].filter((id): id is string => !!id);
    const names = new Map(
      (propertyIds.length ? await prisma.property.findMany({ where: { id: { in: propertyIds } }, select: { id: true, name: true } }) : []).map((p) => [p.id, p.name]),
    );
    for (const [propertyId, unitIds] of byProperty) {
      const lw: typeof leaseWhere = { ...leaseWhere, unitId: { in: unitIds } };
      const [ex, col] = await Promise.all([
        prisma.rentSchedule.aggregate({
          where: { companyId: scope.companyId, isDeleted: false, dueDate: { gte: range.from, lte: range.to }, lease: lw },
          _sum: { expectedAmount: true },
        }),
        rentCollected(scope.companyId, { paidAt: { gte: range.from, lte: range.to }, lease: lw }),
      ]);
      const expected = ex._sum.expectedAmount ?? 0;
      const collected = col._sum.amount ?? 0;
      byBuilding.push({
        buildingId: null,
        buildingName: (propertyId ? names.get(propertyId) : undefined) ?? NO_PLACE,
        expected: round2(expected),
        collected: round2(collected),
        rate: expected > 0 ? round4(collected / expected) : 0,
      });
    }
  }

  byBuilding.sort((a, b) => b.collected - a.collected);

  return {
    totals: {
      expected: round2(totalExpected),
      collected: round2(totalCollected),
      rate: totalExpected > 0 ? round4(totalCollected / totalExpected) : 0,
    },
    periods: periodRows,
    byBuilding,
  };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
function round4(n: number) {
  return Math.round(n * 10000) / 10000;
}
