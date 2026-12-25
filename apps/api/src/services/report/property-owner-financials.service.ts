import { LeaseStatus, OwnerLedgerType } from "@prisma/client";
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
    /** When rent of this year was last credited to the Owner for this Unit. */
    lastPaymentAt: string | null;
    /** Set on a Unit the Owner no longer owns, listed for its rent of this year. */
    formerUnit?: true;
  }>;
  totals: {
    rentYTD: number;
    outstanding: number;
    overdueCount: number;
  };
};

/**
 * The Owner's rent receivables, for the owner portal. `rentCollectedYTD` and `rentYTD` are what the Owner's ledger was
 * credited: the rent (gross; the fees are entries of their own) of the Payments paid this year, so the card and the ledger
 * agree whatever the dates of the Ownership, and whether or not the Lease has ended. A Unit the Owner no longer owns, with
 * rent of this year, has a row of its own (`formerUnit`), so that the rows add up to the total. The other figures are of
 * the Units owned now (`unitIds`).
 */
export async function getPropertyOwnerFinancials(input: {
  companyId: string;
  ownerId: string;
  unitIds: string[];
}): Promise<PropertyOwnerFinancialsResult> {
  const { companyId, ownerId, unitIds } = input;
  const now = new Date();
  const ytdStart = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));

  const credited = await prisma.ownerLedgerTransaction.findMany({
    where: { companyId, ownerId, type: OwnerLedgerType.RENT_INCOME, isDeleted: false, unitId: { not: null }, referenceId: { not: null } },
    select: { unitId: true, amount: true, referenceId: true },
  });
  const paymentsYtd = await prisma.financialPayment.findMany({
    where: { companyId, id: { in: [...new Set(credited.map((e) => e.referenceId!))] }, paidAt: { gte: ytdStart, lte: now } },
    select: { id: true, paidAt: true },
  });
  const paidAt = new Map(paymentsYtd.map((p) => [p.id, p.paidAt]));
  const rentByUnit = new Map<string, { rent: number; last: Date }>();
  for (const e of credited) {
    const paid = paidAt.get(e.referenceId!);
    if (!paid) continue;
    const of = rentByUnit.get(e.unitId!);
    rentByUnit.set(e.unitId!, { rent: (of?.rent ?? 0) + e.amount, last: of && of.last > paid ? of.last : paid });
  }

  const owned = new Set(unitIds);
  const units = await prisma.unit.findMany({
    where: {
      companyId,
      OR: [{ id: { in: unitIds }, isDeleted: false }, { id: { in: [...rentByUnit.keys()] } }],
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
      companyId,
      isDeleted: false,
      status: LeaseStatus.ACTIVE,
      unitId: { in: unitIds },
    },
    select: { id: true, unitId: true },
  });
  const leaseByUnit = new Map(activeLeases.map((l) => [l.unitId, l.id]));
  const outstandingMap = await computeOutstandingBulk(activeLeases.map((l) => l.id));

  // A scope with no Unit in it is the whole Company's: not asked for an Owner who owns none now.
  const scope: ReportScope = { companyId, unitIds };
  const overdueCount = unitIds.length ? (await getOverdueSchedules(scope, now)).rows.length : 0;

  const perUnit: PropertyOwnerFinancialsResult["perUnit"] = [];
  let rentYTD = 0;
  let outstanding = 0;

  // The Units owned now first, then the former ones.
  for (const u of [...units.filter((u) => owned.has(u.id)), ...units.filter((u) => !owned.has(u.id))]) {
    const lid = leaseByUnit.get(u.id) ?? null;
    const of = rentByUnit.get(u.id);
    const out = lid ? outstandingMap.get(lid) ?? 0 : 0;
    rentYTD += of?.rent ?? 0;
    outstanding += out;
    perUnit.push({
      unitId: u.id,
      unitNumber: u.unitNumber,
      buildingName: place(u),
      activeLeaseId: lid,
      rentCollectedYTD: round2(of?.rent ?? 0),
      outstanding: round2(out),
      lastPaymentAt: of ? of.last.toISOString() : null,
      ...(!owned.has(u.id) && { formerUnit: true as const }),
    });
  }

  return {
    perUnit,
    totals: {
      rentYTD: round2(rentYTD),
      outstanding: round2(outstanding),
      overdueCount,
    },
  };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
