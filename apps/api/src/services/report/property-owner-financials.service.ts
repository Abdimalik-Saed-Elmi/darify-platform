import { LeaseStatus, OwnerLedgerType, type Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import {
  PAYMENT_OWNER_LEDGER_REFERENCE,
  PAYMENT_REFUND_KEPT_OWNER_LEDGER_REFERENCE,
} from "@/services/financial/rent-postings.service";
import { compareUnitNumbers } from "@/utils/unit-order";
import { compareUnitPlaces, unitPlaceNamer } from "@/utils/unit-place";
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
    /** The latest `paidAt` of the Payments in `rentCollectedYTD`. */
    lastPaymentAt: string | null;
    /** Set on a Unit the Owner no longer owns, or that was deleted, listed for its rent of this year. */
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
 * agree whatever the dates of the Ownership, and whether or not the Lease has ended. A Unit the Owner no longer owns
 * (or that was deleted), with rent of this year, has a row of its own (`formerUnit`), so that the rows add up to the total.
 * The other figures are of the Units owned now (`unitIds`).
 */
export async function getPropertyOwnerFinancials(input: {
  companyId: string;
  ownerId: string;
  unitIds: string[];
}): Promise<PropertyOwnerFinancialsResult> {
  const { companyId, ownerId, unitIds } = input;
  const now = new Date();
  const ytdStart = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));

  // The Owner's entries for the rent of a Payment: what it collected, or what was kept of it when it was refunded in part.
  const rentEntries: Prisma.OwnerLedgerTransactionWhereInput = {
    companyId,
    ownerId,
    type: OwnerLedgerType.RENT_INCOME,
    isDeleted: false,
    unitId: { not: null },
    referenceType: { in: [PAYMENT_OWNER_LEDGER_REFERENCE, PAYMENT_REFUND_KEPT_OWNER_LEDGER_REFERENCE] },
  };
  // This year's Payments of the Units he was ever credited for, then their entries: so the database reads one year. An entry
  // carries its Payment's Unit; a Payment with none of its own was posted to its Invoice's. The entry's own date cannot
  // bound the year, because a Payment may be recorded before the day it is dated.
  const creditedUnits = await prisma.ownerLedgerTransaction.groupBy({ by: ["unitId"], where: rentEntries });
  const paymentsYtd = await prisma.financialPayment.findMany({
    where: {
      companyId,
      paidAt: { gte: ytdStart, lte: now },
      OR: [{ unitId: { in: creditedUnits.map((u) => u.unitId!) } }, { unitId: null }],
    },
    select: { id: true, paidAt: true },
  });
  const credited = await prisma.ownerLedgerTransaction.findMany({
    where: { ...rentEntries, referenceId: { in: paymentsYtd.map((p) => p.id) } },
    select: { unitId: true, amount: true, referenceId: true },
  });
  const paidAt = new Map(paymentsYtd.map((p) => [p.id, p.paidAt]));
  const rentByUnit = new Map<string, { rent: number; last: Date }>();
  for (const e of credited) {
    const paid = paidAt.get(e.referenceId!)!;
    const of = rentByUnit.get(e.unitId!);
    rentByUnit.set(e.unitId!, { rent: (of?.rent ?? 0) + e.amount, last: of && of.last > paid ? of.last : paid });
  }

  const rows = await prisma.unit.findMany({
    where: {
      companyId,
      OR: [{ id: { in: unitIds }, isDeleted: false }, { id: { in: [...rentByUnit.keys()] } }],
    },
    select: {
      id: true,
      isDeleted: true,
      unitNumber: true,
      propertyId: true,
      building: { select: { name: true } },
    },
  });
  const place = await unitPlaceNamer(prisma, rows);
  // The Units owned now first, then the former ones; each by Building, Unit number and id.
  const units = rows
    .map((u) => ({ ...u, former: u.isDeleted || !unitIds.includes(u.id) }))
    .sort(
      (a, b) =>
        Number(a.former) - Number(b.former) ||
        compareUnitPlaces(a, b) ||
        place(a).localeCompare(place(b)) ||
        compareUnitNumbers(a.unitNumber, b.unitNumber) ||
        (a.id < b.id ? -1 : 1),
    );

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

  for (const u of units) {
    const lid = u.former ? null : leaseByUnit.get(u.id) ?? null;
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
      ...(u.former && { formerUnit: true as const }),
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
