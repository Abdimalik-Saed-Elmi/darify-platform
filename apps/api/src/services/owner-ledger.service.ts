import type { OwnerLedgerType, Prisma } from "@prisma/client";
import { formatMoney } from "@/utils/money";
import { companyCurrency } from "@/services/company-currency";
import { OwnerLedgerType as OLT } from "@prisma/client";
import prisma from "@/lib/prisma";
import { usePostgres } from "@/lib/db-provider";
import { isOwnerLedgerCredit } from "@/services/owner-ledger-rules";
import { feeSettingsForUnit } from "@/business/pm/mandate/mandate.service";
// Ruling K (15 November 2026): the fee follows the Property Management role, the rent follows the lease.
import { unitRoleBeganOn } from "@/business/pm/pm-unit-scope";
import { claimOwnerChargeUnit } from "@/services/owner-charge.service";
import { utcDayOf } from "@/business/pm/reservation/reservation-rules";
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

/**
 * Of these Owners, the ones whose ledger balance is given to the asker (the owner's rule, 25 December 2026). An
 * administrator (`buildingIds` null) is given every one. A manager is given an Owner's balance only when every Unit the
 * Owner holds or held is in his Buildings, and so is the Unit of every entry of the Owner's ledger and every line of the
 * Owner's Owner Invoices: the ledger is one for all the Owner's Units. A Unit with no Building is outside them; an entry
 * with no Unit (a payout, a top-up, an Owner Invoice paid from the balance) does not count. An Ownership taken off the
 * record is not read: what was billed for its Unit is, by the invoice's line. A new Owner, with no Unit and no entry, has nothing outside them: his
 * balance is given, and is 0. A manager with no Building is given none.
 */
export async function ownersWithBalanceGiven(
  companyId: string,
  ownerIds: string[],
  buildingIds: string[] | null,
): Promise<Set<string>> {
  if (!buildingIds) return new Set(ownerIds);
  if (!buildingIds.length || !ownerIds.length) return new Set();
  // Of a Unit, or of an Owner Invoice's line.
  const outside = { OR: [{ buildingId: null }, { buildingId: { notIn: buildingIds } }] };
  const where = { companyId, ownerId: { in: ownerIds } };
  // Grouped by the database: one row an Owner, however many Units, entries and invoices there are.
  const [ownerships, entries, invoices] = await Promise.all([
    prisma.ownership.groupBy({ by: ["ownerId"], where: { ...where, isDeleted: false, unit: outside } }),
    prisma.ownerLedgerTransaction.groupBy({ by: ["ownerId"], where: { ...where, isDeleted: false, unitId: { not: null }, unit: outside } }),
    prisma.ownerInvoice.groupBy({ by: ["ownerId"], where: { ...where, lines: { some: outside } } }),
  ]);
  const withheld = new Set([...ownerships, ...entries, ...invoices].map((r) => r.ownerId));
  return new Set(ownerIds.filter((id) => !withheld.has(id)));
}

/** `getOwnerBalance` as it is given to the asker: null when `ownersWithBalanceGiven` does not hold the Owner. */
export async function ownerBalanceForScope(ownerId: string, companyId: string, buildingIds: string[] | null): Promise<number | null> {
  // The balance first: an entry posted meanwhile is then seen by the check after it.
  const balance = await getOwnerBalance(ownerId, companyId);
  return (await ownersWithBalanceGiven(companyId, [ownerId], buildingIds)).has(ownerId) ? balance : null;
}

/** The Owner's login row is gone (deleted between the request's read and its transaction). */
export class OwnerNotFound extends Error {
  readonly statusCode = 404;
  constructor() {
    super("Owner not found");
    this.name = "OwnerNotFound";
  }
}

/**
 * Inside the transaction, before the Owner Ledger's last running balance is read: write the Owner's own row, so that two
 * writers of one Owner's ledger cannot both commit on the same balance (a payout and a rent credit, two credits, a
 * reversal and a credit). The UPDATE writes `id` and `updatedAt`, each to the value it already holds (`updatedAt` is
 * given, or Prisma would set it), so the row's values do not change.
 *
 * On PostgreSQL it takes the row lock. In a REPEATABLE READ transaction (`withCashAndBankTransaction`) the later of two
 * fails with a serialization error and is run again on a fresh snapshot, which reads the balance the first left; should
 * another transaction have changed the row since this one's snapshot, the UPDATE fails and is retried the same way. In a
 * READ COMMITTED transaction the later waits for the lock, and the balance read after it is a new statement that sees
 * what the first committed. On MongoDB (`updatedAt` only) a write of identical values may not conflict, so there the
 * claim guards nothing: two writers that share no other document are not serialised by it.
 *
 * `live`: the Owner must exist and not be deleted, or OwnerNotFound (a top-up or payout, and the deletion itself).
 * Otherwise a missing row claims nothing and the write goes on as before.
 *
 * Lock order: a transaction that moves cash claims its Cash & Bank Account row first and the Owner after it (a rent
 * payment's cash is posted before its Owner Ledger credit; a payout and a top-up claim the account before the Owner), so
 * the two rows are always taken in the same order.
 */
export async function claimOwnerLedger(
  tx: Prisma.TransactionClient,
  companyId: string,
  ownerId: string,
  options: { live?: boolean } = {},
): Promise<void> {
  const row = await tx.user.findFirst({
    where: { id: ownerId, companyId, ...(options.live ? { isDeleted: false } : {}) },
    select: { updatedAt: true },
  });
  if (!row) {
    if (options.live) throw new OwnerNotFound();
    return;
  }
  const where = { id: ownerId, companyId };
  if (usePostgres) {
    // PostgreSQL's types allow the id in an update; MongoDB's do not.
    await tx.user.updateMany({ where, data: { id: ownerId, updatedAt: row.updatedAt } as unknown as Prisma.UserUpdateManyMutationInput });
  } else {
    await tx.user.updateMany({ where, data: { updatedAt: row.updatedAt } });
  }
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
    // The balance is read under the Owner's claim, in this transaction (claimOwnerLedger).
    await claimOwnerLedger(client, input.companyId, input.ownerId);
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
     * Fee is not owed before the role, so refuse it**."
     *
     * The Invoice's own RENT PERIODS, each with the rent it bills — not the invoice's span. Its
     * first ledger review caught that: the bulk run puts back rent and the current month on ONE
     * invoice, whose `periodStartDate`/`periodEndDate` is only their span, so judging the span
     * forfeited the fee on the months the company plainly did manage. The fee is now taken on the
     * share of the rent whose periods begin on or after the Unit's role began.
     *
     * Omitted (a hand-entered rent payment with no Invoice), the fee is taken as before: ruling G
     * already refuses that payment unless the Unit is in Property Management on the day it was paid.
     */
    feePeriods?: ReadonlyArray<{ start: Date; end: Date; amount: number }> | null;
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
      // AND the reference TYPE (the review of 18 November 2026). One id can now carry two
      // collections - a Payment's own, and what a partial refund kept - so an id-only read made the
      // kept pair answer "already collected" for the Payment. Not reachable today, because every
      // caller reverses first, but it is a trap for the next writer and one line closes it.
      referenceType: params.referenceType,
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
   * Ruling K's second half, and the only money it moves.
   *
   * The rule, in one sentence: **the fee is not owed for rent whose period begins before the Unit's
   * Property Management role began.** Not "before the role" as in "not covered by it" — its second
   * ledger review caught that too: judging every day would also have refused the fee for days AFTER
   * a role ended, which ruling J says IS owed ("the service was agreed when the lease began"), and
   * the owner ruled on no such thing.
   *
   * So each rent period is judged on its own first day against the day the role began, and the fee
   * is taken on that share of the rent. With one period — almost every invoice — the share is all
   * or nothing, which is the ruled case exactly. A period that straddles the role's first day
   * counts as before it: the same all-or-nothing reading every guard here uses, erring the way the
   * ruling points, with no apportionment by days invented. If a straddling month should be split,
   * that is a new rule and the owner's to make.
   *
   * The questions this does NOT ask, deliberately: a Unit that never held a role keeps the old
   * behaviour (that is ruling G's ground, not K's), and so does a Company with no Property
   * Management period anywhere, and so does a period whose dates cannot be read — ruling K judges
   * days, and there are none to judge.
   */
  // Ledger review F5 of this ruling: every other role read inside a money transaction claims the
  // Unit's letting guard first, so a change to the building's Property Management period cannot
  // interleave with the decision (Brief 19). A payment ON AN INVOICE reached this read with no
  // claim anywhere in its transaction, which is the exact race the pattern exists for. Only a Unit
  // in a Building with a period writes anything.
  await claimOwnerChargeUnit(tx, params.companyId, params.unitId);
  const roleBeganOn = await unitRoleBeganOn(tx, params.companyId, params.unitId);
  const periods = (params.feePeriods ?? []).filter((p) => Number.isFinite(p.amount) && p.amount > 0);
  const readable = periods.filter((p) => p.start && !Number.isNaN(new Date(p.start).getTime()));
  const billed = readable.reduce((sum, p) => sum + p.amount, 0);
  const managed =
    roleBeganOn === null
      ? billed
      : readable.filter((p) => utcDayOf(new Date(p.start)).getTime() >= utcDayOf(roleBeganOn).getTime()).reduce((sum, p) => sum + p.amount, 0);
  const feeShare = !params.feePeriods || readable.length !== periods.length || billed <= 0 ? 1 : managed / billed;
  const feeBase = Math.round(rentAmount * feeShare * 100) / 100;
  if (params.feePeriods && feeShare < 1) {
    logger.info(
      `[PM_ROLE] management fee on unit ${params.unitId} for ${params.referenceType} ${params.referenceId}: taken on ${formatMoney(feeBase, await companyCurrency(params.companyId, tx))} of the rent, not all of it — the rest is for periods beginning before the unit's Property Management role began (ruling K). The owner is credited the rent in full.`,
    );
  }
  const serviceFee = feeSettings && feeBase > 0
    ? computeFeeAmount(feeBase, feeSettings.serviceFeeType, feeSettings.serviceFeeValue)
    : 0;
  const additional = feeSettings && feeBase > 0 ? parseAdditionalFees(feeSettings.additionalFees) : [];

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
      // Ledger review F3: the reason is written where a dispute will look for it a year later —
      // the row an owner statement shows — not only in a log line nobody keeps.
      note:
        feeShare < 1
          ? `${params.note ?? `Rent credited to ${ownerName}'s account (${formatMoney(rentAmount, currency)})`} — no management fee on ${formatMoney(Math.round((rentAmount - feeBase) * 100) / 100, currency)} of this rent: those periods begin before the unit's Property Management role began`
          : params.note ?? `Rent credited to ${ownerName}'s account (${formatMoney(rentAmount, currency)})`,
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
  // Every running balance is rewritten from the live rows: under the Owner's claim, so no entry is posted on one read before it.
  await claimOwnerLedger(tx, companyId, ownerId);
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

