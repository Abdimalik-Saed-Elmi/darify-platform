import type { OwnerLedgerType, Prisma } from "@prisma/client";
import { formatMoney } from "@/utils/money";
import { companyCurrency } from "@/services/company-currency";
import { OwnerLedgerType as OLT } from "@prisma/client";
import prisma from "@/lib/prisma";
import { isOwnerLedgerCredit } from "@/services/owner-ledger-rules";
import { feeSettingsForUnit } from "@/areas/pm/mandate/mandate.service";
// Ruling K (15 November 2026): the fee follows the Property Management role, the rent follows the lease.
import { unitIdsOutsidePm } from "@/areas/pm/pm-unit-scope";
import { utcDayOf } from "@/areas/pm/reservation/reservation-rules";
import logger from "@/utils/logger";
import { assembleStatement } from "@/utils/statement-lines";

export type AdditionalFeeLine = {
  name: string;
  type: "PERCENTAGE" | "FIXED";
  value: number;
};

export { isOwnerLedgerCredit };

export function computeFeeAmount(
  rentAmount: number,
  feeType: "PERCENTAGE" | "FIXED",
  feeValue: number,
): number {
  if (!Number.isFinite(feeValue) || feeValue < 0) return 0;
  if (feeType === "PERCENTAGE") {
    return Math.round(((rentAmount * feeValue) / 100) * 100) / 100;
  }
  return Math.round(feeValue * 100) / 100;
}

export function parseAdditionalFees(raw: unknown): AdditionalFeeLine[] {
  if (!Array.isArray(raw)) return [];
  const out: AdditionalFeeLine[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const name = typeof row.name === "string" ? row.name.trim() : "";
    const type = row.type === "FIXED" ? "FIXED" : row.type === "PERCENTAGE" ? "PERCENTAGE" : null;
    const value = typeof row.value === "number" ? row.value : Number(row.value);
    if (!name || !type || !Number.isFinite(value) || value < 0) continue;
    out.push({ name, type, value });
  }
  return out;
}

export async function getOwnerBalance(
  ownerId: string,
  companyId: string,
  tx?: Prisma.TransactionClient,
): Promise<number> {
  const db = tx ?? prisma;
  const last = await db.ownerLedgerTransaction.findFirst({
    where: { ownerId, companyId, isDeleted: false },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { runningBalance: true },
  });
  return last?.runningBalance ?? 0;
}

type PostEntryInput = {
  companyId: string;
  ownerId: string;
  unitId?: string | null;
  type: OwnerLedgerType;
  amount: number;
  note?: string | null;
  feeName?: string | null;
  referenceType?: string | null;
  referenceId?: string | null;
  recordedById?: string | null;
};

export async function postOwnerLedgerEntry(
  input: PostEntryInput,
  tx?: Prisma.TransactionClient,
) {
  const db = tx ?? prisma;
  const amount = Math.round(Math.abs(input.amount) * 100) / 100;
  if (amount <= 0) {
    throw new Error("Ledger amount must be greater than zero");
  }

  const run = async (client: Prisma.TransactionClient) => {
    const balance = await getOwnerBalance(input.ownerId, input.companyId, client);
    const delta = isOwnerLedgerCredit(input.type) ? amount : -amount;
    const runningBalance = Math.round((balance + delta) * 100) / 100;

    if (!isOwnerLedgerCredit(input.type) && runningBalance < -0.001) {
      // Allow going slightly negative only if caller intentionally withdraws more —
      // withdrawals should be blocked by controllers; fees may still apply.
    }

    return client.ownerLedgerTransaction.create({
      data: {
        companyId: input.companyId,
        ownerId: input.ownerId,
        unitId: input.unitId ?? undefined,
        type: input.type,
        amount,
        runningBalance,
        note: input.note ?? undefined,
        feeName: input.feeName ?? undefined,
        referenceType: input.referenceType ?? undefined,
        referenceId: input.referenceId ?? undefined,
        recordedById: input.recordedById ?? undefined,
      },
    });
  };

  if (tx) return run(tx);
  return prisma.$transaction((client) => run(client));
}

/** What the Owner Ledger holds for one Payment's rent share. */
export type OwnerRentCollectionResult = {
  ownerId: string;
  rent: number;
  fees: number;
};

/** What the Owner Ledger rows of one Payment add up to (rent credited, fees taken), or null when none. */
export function collectionOf(rows: { ownerId: string; type: string; amount: number }[]): OwnerRentCollectionResult | null {
  const credit = rows.find((r) => r.type === OLT.RENT_INCOME);
  if (!credit) return null;
  const fees = rows
    .filter((r) => r.type === OLT.SERVICE_FEE || r.type === OLT.OTHER_FEE)
    .reduce((s, r) => s + r.amount, 0);
  return { ownerId: credit.ownerId, rent: credit.amount, fees: Math.round(fees * 100) / 100 };
}

/**
 * Rent collected on an Owner's Unit: credit the Owner with the rent share, then
 * debit the Service Fee and other fees. Runs inside the caller's transaction (the
 * Payment's), so the Payment, its cash, the Owner Ledger and the Journal Entry
 * commit together. Idempotent per referenceId: when the rent was already posted,
 * returns what was posted. Returns null on a Unit with no Owner.
 */
export async function postOwnerRentCollection(
  tx: Prisma.TransactionClient,
  params: {
    companyId: string;
    unitId: string;
    rentAmount: number;
    referenceType: string;
    referenceId: string;
    recordedById?: string | null;
    note?: string | null;
    /**
     * RULING K (the owner, 15 November 2026): "rent is genuinely owed, so allow it; **the Service
     * Fee is not owed before the role, so refuse it**." The days this rent is for — an Invoice's
     * own period. Given, the fee is taken only if the Unit was in Property Management for ALL of
     * them; omitted (a hand-entered rent payment with no Invoice), the fee is taken as before,
     * because ruling G already refuses that payment unless the Unit is in Property Management on
     * the day it was paid.
     */
    feeDays?: { start: Date; end: Date } | null;
  },
): Promise<OwnerRentCollectionResult | null> {
  const rentAmount = Math.round(Math.abs(params.rentAmount) * 100) / 100;
  if (rentAmount <= 0) return null;

  const ownership = await tx.ownership.findFirst({
    where: {
      unitId: params.unitId,
      companyId: params.companyId,
      isDeleted: false,
      isActive: true,
    },
    orderBy: { startDate: "desc" },
    select: { ownerId: true, owner: { select: { name: true } } },
  });

  // No Occupancy check: owner-occupier Leases carry zero rent (rejected above),
  // and Ownership.occupancyType is only a derived cache — it reads VACANT once a
  // Lease has ended, yet rent paid on that ended Lease is still Owner income.
  if (!ownership) return null;

  const existing = await tx.ownerLedgerTransaction.findMany({
    where: {
      companyId: params.companyId,
      referenceId: params.referenceId,
      type: { in: [OLT.RENT_INCOME, OLT.SERVICE_FEE, OLT.OTHER_FEE] },
      isDeleted: false,
    },
    select: { ownerId: true, type: true, amount: true },
  });
  const already = collectionOf(existing);
  if (already) return already;

  const currency = await companyCurrency(params.companyId, tx);
  const ownerName = (ownership as { owner?: { name?: string | null } }).owner?.name ?? "the Owner";
  // Phase 0 step 8: the fee comes from the Management Mandate active at payment time (the active
  // Ownership's Mandate), which is the live Unit fee row as before (known-bugs row 9: M6 and M10 are
  // reproduced, not fixed). A soft-deleted row charges nothing (ADR-040 H6).
  const feeSettings = await feeSettingsForUnit(tx, params.unitId, params.companyId);
  /**
   * Ruling K's second half, and the only money it moves. The mandate may say 10%, and the Owner is
   * still credited the rent in full — but a fee is the company's earning for MANAGING, and it did
   * not manage the unit before its Property Management role began. So for an Invoice's days the
   * fee is taken only when the role covers ALL of them.
   *
   * The straddle — a period that begins before the role and ends inside it — takes NO fee. That is
   * the same all-or-nothing test every other guard here uses (a lease must be covered for all its
   * days, an invoice for all of its own, a schedule row for all of its period), it errs the way the
   * ruling points, and it invents no apportionment by days. If a straddling month should be split,
   * that is a new rule and the owner's to make.
   */
  /**
   * The days, only if they can be read. An Invoice whose period dates are missing or unreadable
   * gives no evidence that this rent is for days before the role — and ruling K is about days
   * before the role. So it is treated exactly as "no period given": the fee stands as it did
   * before this ruling, and the fact is logged rather than guessed at silently.
   *
   * (It is also the bug ruling J's review caught, in the same shape: `utcDayOf(undefined)` threw,
   * and a money path must not fall over because a fixture or an old row has no dates.)
   */
  const readableDays = (() => {
    const from = params.feeDays?.start ? new Date(params.feeDays.start).getTime() : Number.NaN;
    const to = params.feeDays?.end ? new Date(params.feeDays.end).getTime() : Number.NaN;
    if (Number.isNaN(from) || Number.isNaN(to)) return null;
    return { start: new Date(from), end: new Date(to) };
  })();
  if (params.feeDays && !readableDays) {
    logger.info(
      `[PM_ROLE] the period of ${params.referenceType} ${params.referenceId} could not be read, so the management fee on unit ${params.unitId} stands as before (ruling K judges days, and there are none to judge)`,
    );
  }
  const feeOwed = readableDays
    ? (await unitIdsOutsidePm(tx, params.companyId, null, utcDayOf(readableDays.start), [params.unitId], utcDayOf(readableDays.end))).length === 0
    : true;
  const serviceFee = feeSettings && feeOwed
    ? computeFeeAmount(rentAmount, feeSettings.serviceFeeType, feeSettings.serviceFeeValue)
    : 0;
  const additional = feeSettings && feeOwed ? parseAdditionalFees(feeSettings.additionalFees) : [];
  if (feeSettings && !feeOwed) {
    logger.info(
      `[PM_ROLE] no management fee taken on unit ${params.unitId} for ${params.referenceType} ${params.referenceId}: the unit was not in Property Management for the whole period this rent is for (ruling K). The owner is credited the rent in full.`,
    );
  }

  const base = {
    companyId: params.companyId,
    ownerId: ownership.ownerId,
    unitId: params.unitId,
    referenceType: params.referenceType,
    referenceId: params.referenceId,
    recordedById: params.recordedById,
  };
  await postOwnerLedgerEntry(
    {
      ...base,
      type: OLT.RENT_INCOME,
      amount: rentAmount,
      note: params.note ?? `Rent credited to ${ownerName}'s account (${formatMoney(rentAmount, currency)})`,
    },
    tx,
  );
  let fees = 0;
  if (serviceFee > 0) {
    await postOwnerLedgerEntry(
      { ...base, type: OLT.SERVICE_FEE, amount: serviceFee, note: `Service fee ${formatMoney(serviceFee, currency)}` },
      tx,
    );
    fees += serviceFee;
  }
  for (const fee of additional) {
    const feeAmt = computeFeeAmount(rentAmount, fee.type, fee.value);
    if (feeAmt <= 0) continue;
    await postOwnerLedgerEntry(
      {
        ...base,
        type: OLT.OTHER_FEE,
        amount: feeAmt,
        feeName: fee.name,
        note: `${fee.name} ${formatMoney(feeAmt, currency)}`,
      },
      tx,
    );
    fees += feeAmt;
  }
  return { ownerId: ownership.ownerId, rent: rentAmount, fees: Math.round(fees * 100) / 100 };
}

/**
 * Take a Payment's rent share back off the Owner Ledger (cancelled or refunded
 * Payment): soft-delete its RENT_INCOME + fee rows and recalculate running
 * balances. Runs inside the caller's transaction.
 */
export async function reverseOwnerRentCollection(
  tx: Prisma.TransactionClient,
  params: { companyId: string; referenceId: string; referenceType?: string },
) {
  const entries = await tx.ownerLedgerTransaction.findMany({
    where: {
      companyId: params.companyId,
      referenceId: params.referenceId,
      type: { in: [OLT.RENT_INCOME, OLT.SERVICE_FEE, OLT.OTHER_FEE] },
      isDeleted: false,
      ...(params.referenceType ? { referenceType: params.referenceType } : {}),
    },
    select: { id: true, ownerId: true },
  });
  if (entries.length === 0) return null;

  const ownerIds = [...new Set(entries.map((e) => e.ownerId))];
  await tx.ownerLedgerTransaction.updateMany({
    where: { id: { in: entries.map((e) => e.id) } },
    data: { isDeleted: true, updatedAt: new Date() },
  });
  for (const ownerId of ownerIds) {
    await recalculateOwnerRunningBalances(tx, params.companyId, ownerId);
  }
  return { reversedCount: entries.length, ownerIds };
}


export async function recalculateOwnerRunningBalances(
  tx: Prisma.TransactionClient,
  companyId: string,
  ownerId: string,
) {
  const remaining = await tx.ownerLedgerTransaction.findMany({
    where: { companyId, ownerId, isDeleted: false },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, type: true, amount: true, runningBalance: true },
  });

  // The Owner Ledger is credit-normal: rent and Top-ups credit the Owner, fees and Payouts debit.
  const { lines } = assembleStatement(
    0,
    remaining.map((entry) => ({
      entry,
      date: new Date(0),
      description: "",
      reference: entry.id,
      debit: isOwnerLedgerCredit(entry.type) ? 0 : entry.amount,
      credit: isOwnerLedgerCredit(entry.type) ? entry.amount : 0,
    })),
    { normal: "CREDIT", round: (n) => Math.round(n * 100) / 100 },
  );
  for (const { entry, balance } of lines) {
    if (Math.abs(entry.runningBalance - balance) > 0.001) {
      await tx.ownerLedgerTransaction.update({
        where: { id: entry.id },
        data: { runningBalance: balance },
      });
    }
  }
}

export type OwnerAccountCredit = {
  owner: { id: string; name: string; email: string };
  creditedAmount: number;
  feesTotal: number;
  netAmount: number;
};

export async function getOwnerAccountForPayment(
  companyId: string,
  paymentId: string,
): Promise<OwnerAccountCredit | null> {
  const entries = await prisma.ownerLedgerTransaction.findMany({
    where: {
      companyId,
      referenceId: paymentId,
      isDeleted: false,
    },
    include: {
      owner: { select: { id: true, name: true, email: true } },
    },
  });
  const credit = entries.find((e) => e.type === OLT.RENT_INCOME);
  if (!credit) return null;
  const feesTotal = entries
    .filter((e) => e.type === OLT.SERVICE_FEE || e.type === OLT.OTHER_FEE)
    .reduce((sum, e) => sum + e.amount, 0);
  return {
    owner: credit.owner,
    creditedAmount: credit.amount,
    feesTotal: Math.round(feesTotal * 100) / 100,
    netAmount: Math.round((credit.amount - feesTotal) * 100) / 100,
  };
}

export async function getOwnerAccountsForPayments(
  companyId: string,
  paymentIds: string[],
): Promise<Map<string, OwnerAccountCredit>> {
  const map = new Map<string, OwnerAccountCredit>();
  if (paymentIds.length === 0) return map;

  const entries = await prisma.ownerLedgerTransaction.findMany({
    where: {
      companyId,
      referenceId: { in: paymentIds },
      isDeleted: false,
    },
    include: {
      owner: { select: { id: true, name: true, email: true } },
    },
  });

  const byPayment = new Map<string, typeof entries>();
  for (const entry of entries) {
    if (!entry.referenceId) continue;
    const list = byPayment.get(entry.referenceId) ?? [];
    list.push(entry);
    byPayment.set(entry.referenceId, list);
  }

  for (const [paymentId, list] of byPayment) {
    const credit = list.find((e) => e.type === OLT.RENT_INCOME);
    if (!credit) continue;
    const feesTotal = list
      .filter((e) => e.type === OLT.SERVICE_FEE || e.type === OLT.OTHER_FEE)
      .reduce((sum, e) => sum + e.amount, 0);
    map.set(paymentId, {
      owner: credit.owner,
      creditedAmount: credit.amount,
      feesTotal: Math.round(feesTotal * 100) / 100,
      netAmount: Math.round((credit.amount - feesTotal) * 100) / 100,
    });
  }

  return map;
}

