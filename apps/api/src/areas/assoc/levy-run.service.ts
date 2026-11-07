/**
 * The association's budget and levy run (BRIEF-8 §C). PM's invoice run with a
 * different basis: the period, due date, number, idempotency and posting all
 * come from the same machinery PM uses, lifted where it sat in pm:
 *
 *   period      src/utils/calendar-period.ts   (lifted from utils/lease-period.ts)
 *   due date    src/utils/due-date.ts          (lifted from financial/invoice-dates.ts)
 *   number      services/books/document-numbering.ts (lifted from financial/account-ledger.service.ts)
 *   split       src/utils/apportion.ts         (largest remainder, ADR-004)
 *   posting     services/books/books.service.ts postJournalEntry, in
 *               withCashAndBankTransaction (the retrying runner), with the plan
 *               in services/books/levy-posting-plans.ts
 *
 * A run is idempotent per association per period: LevyRun is unique on
 * (associationId, periodStart), and a second run creates and posts nothing.
 * Each Levy is issued with its posting in its own transaction (runLevyRun).
 */
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { ConflictError, NotFoundError, ValidationError } from "@/utils/errors";
import { calendarPeriodContainingMonths } from "@/utils/calendar-period";
import { periodDueDate } from "@/utils/due-date";
import { highestSequence, nextDocumentNumber } from "@/services/books/document-numbering";
import { getBooksStartDate, postJournalEntry } from "@/services/books/books.service";
import { booksGate, JournalRuleError } from "@/services/books/journal-rules";
import { JOURNAL_SOURCE } from "@/services/books/posting-plans";
import { planLevyJournal } from "@/services/books/levy-posting-plans";
import { ensureAssociationAccounts } from "@/services/books/association-accounts";
import { withCashAndBankTransaction, type TransactionRunner } from "@/services/financial/cash-and-bank-posting.service";
import { apportionPeriodOwners, type PeriodApportionment } from "./period-apportionment";
import { planLevies, type ResidualHistory } from "./levy-apportionment";

type Db = Prisma.TransactionClient;

/**
 * DocumentNumberCounter kind of Levy numbers, module-prefixed (amendment A6:
 * RECEIPT and INVOICE are PM's). Stored on rows: never rename it. The period
 * key is "<associationId>:<year>", so each association numbers its own Levies.
 */
export const LEVY_NUMBER_KIND = "ASSOC_LEVY";
export const levyNumberPeriod = (associationId: string, year4: string) => `${associationId}:${year4}`;
export const formatLevyNumber = (year4: string, seq: number) => `LVY-${year4}-${String(seq).padStart(5, "0")}`;

/** Owner's Share of an Ownership written before step 6's backfill (ADR-004: every Ownership is 100%). */
const OWNER_SHARE_WHOLE = 10_000;

const isUniqueViolation = (err: unknown) =>
  !!err && typeof err === "object" && (err as { code?: unknown }).code === "P2002";

const startOfLocalDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

async function findAssociation(db: Db, companyId: string, associationId: string) {
  const association = await db.association.findFirst({
    where: { id: associationId, companyId, isDeleted: false },
    select: { id: true, name: true, periodApportionment: true },
  });
  if (!association) throw new NotFoundError("Association not found");
  return association;
}

// ---------------------------------------------------------------- budget

export type CreateBudgetInput = {
  companyId: string;
  associationId: string;
  /** First day of the period. Must start a calendar period of `periodMonths` (1st of the month, quarter…). */
  periodStart: Date;
  periodMonths?: number;
  totalMinor: number;
  memo?: string | null;
  createdById?: string | null;
};

/** One budget per association per period; the period is PM's calendar billing window. */
export async function createAssocBudget(input: CreateBudgetInput, db: Db = prisma as unknown as Db) {
  await findAssociation(db, input.companyId, input.associationId);
  if (!Number.isSafeInteger(input.totalMinor) || input.totalMinor < 0) {
    throw new ValidationError("totalMinor must be a whole number of minor units, 0 or more");
  }
  const months = input.periodMonths ?? 1;
  const bounds = calendarPeriodContainingMonths(input.periodStart, months);
  if (!bounds) throw new ValidationError("periodMonths must be a whole number of months, 1 or more");
  if (bounds.periodStart.getTime() !== startOfLocalDay(input.periodStart).getTime()) {
    throw new ValidationError("periodStart must be the first day of a billing period");
  }
  try {
    return await db.assocBudget.create({
      data: {
        companyId: input.companyId,
        associationId: input.associationId,
        periodStart: bounds.periodStart,
        periodEnd: bounds.periodEnd,
        periodMonths: months,
        totalMinor: input.totalMinor,
        memo: input.memo ?? null,
        createdById: input.createdById ?? null,
      },
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new ConflictError("This association already has a budget for this period");
    throw err;
  }
}

export async function listAssocBudgets(companyId: string, associationId: string, db: Db = prisma as unknown as Db) {
  return db.assocBudget.findMany({ where: { companyId, associationId }, orderBy: { periodStart: "asc" } });
}

// ---------------------------------------------------------------- the run

/** Units in the association on the period's first day, with the quota in force that day. */
async function loadUnitsAndOwners(
  db: Db,
  input: { companyId: string; associationId: string; periodStart: Date; periodEnd: Date; mode: PeriodApportionment },
) {
  const { companyId, associationId, periodStart, periodEnd } = input;
  // An open end is null OR never written: on MongoDB `{ x: null }` does not match an unset field (books.service.ts:259).
  const openOrAfter = (to: string, day: Date) => [{ [to]: null }, { [to]: { isSet: false } }, { [to]: { gt: day } }];
  const onDay = (from: string, to: string) => ({ [from]: { lte: periodStart }, OR: openOrAfter(to, periodStart) });
  const members = await db.assocUnit.findMany({
    where: { companyId, associationId, ...onDay("effectiveFrom", "effectiveTo") },
    select: { unitId: true },
  });
  const unitIds = [...new Set(members.map((m) => m.unitId))];
  const quotas = await db.participationQuota.findMany({
    where: { companyId, associationId, unitId: { in: unitIds }, ...onDay("effectiveFrom", "effectiveTo") },
    select: { unitId: true, basisPoints: true },
  });
  const quotaByUnit = new Map<string, number>();
  for (const q of quotas) {
    if (quotaByUnit.has(q.unitId)) throw new ValidationError(`Unit ${q.unitId} has two Participation Quotas in force on the period's first day`);
    quotaByUnit.set(q.unitId, q.basisPoints);
  }
  const missing = unitIds.filter((u) => !quotaByUnit.has(u));
  if (missing.length) throw new ValidationError(`Units with no Participation Quota for this period: ${missing.join(", ")}`);

  // Ownership is core (ADR-004). personId and ownerShare are hidden by the
  // ADR-018 shim unless selected by name.
  const ownerships = await db.ownership.findMany({
    where: {
      companyId,
      unitId: { in: unitIds },
      isDeleted: { not: true },
      startDate: { lte: periodEnd },
      OR: openOrAfter("endDate", periodStart),
    },
    select: { unitId: true, personId: true, ownerShare: true, startDate: true, endDate: true },
  });
  const noPerson = [...new Set(ownerships.filter((o) => !o.personId).map((o) => o.unitId))];
  if (noPerson.length) throw new ValidationError(`Owners with no Person (step 5 backfill) on Units: ${noPerson.join(", ")}`);

  return unitIds.map((unitId) => ({
    unitId,
    basisPoints: quotaByUnit.get(unitId)!,
    owners: apportionPeriodOwners(
      input.mode,
      { periodStart, periodEnd },
      ownerships
        .filter((o) => o.unitId === unitId)
        .map((o) => ({ personId: o.personId!, ownerShare: o.ownerShare ?? OWNER_SHARE_WHOLE, startDate: o.startDate, endDate: o.endDate })),
    ),
  }));
}

async function levyNumberFloor(companyId: string, associationId: string, year4: string): Promise<number> {
  const prefix = `LVY-${year4}-`;
  const rows = await prisma.levy.findMany({
    where: { companyId, associationId, levyNumber: { startsWith: prefix } },
    select: { levyNumber: true },
  });
  return highestSequence(rows.map((r) => r.levyNumber), prefix);
}

export type RunLevyRunInput = {
  companyId: string;
  associationId: string;
  periodStart: Date;
  createdById?: string | null;
};

export type LevyRunResult = {
  /** CREATED: this call issued the period's Levies. RESUMED: it finished an interrupted run. EXISTS: nothing written. */
  status: "CREATED" | "RESUMED" | "EXISTS";
  run: Prisma.LevyRunGetPayload<object>;
  levies: Prisma.LevyGetPayload<object>[];
};

/** A LevyRun is ISSUING from the moment it claims its period until its last planned Levy is posted. */
export const LEVY_RUN_STATUS = { ISSUING: "ISSUING", ISSUED: "ISSUED" } as const;

/** One planned Levy, stored on the run so an interrupted run resumes with exactly the same plan. */
type StoredPlannedLevy = {
  unitId: string;
  personId: string;
  amountMinor: number;
  residualMinor: number;
  basisPoints: number;
  ownerWeight: number;
};

type RunContext = {
  companyId: string;
  associationId: string;
  associationName: string;
  createdById: string | null;
};

const leviesOf = (db: Db, levyRunId: string) => db.levy.findMany({ where: { levyRunId }, orderBy: { levyNumber: "asc" } });

/**
 * Issue one planned Levy: number it, create it and post it, in ONE transaction
 * (a Levy never exists without its Journal Entry). A Levy already issued for
 * the run, Unit and Person is skipped, so a resumed run never issues one twice.
 */
async function issueLevy(
  ctx: RunContext & { run: Prisma.LevyRunGetPayload<object>; accounts: { leviesReceivableId: string; fundId: string; bookRef: string } },
  planned: StoredPlannedLevy,
  options: { client?: TransactionRunner },
): Promise<void> {
  const { companyId, associationId, run } = ctx;
  const year4 = String(run.periodStart.getFullYear());
  const issue = () => withCashAndBankTransaction(async (tx) => {
    const done = await tx.levy.findFirst({
      where: { levyRunId: run.id, unitId: planned.unitId, personId: planned.personId },
      select: { id: true },
    });
    if (done) return;
    const levyNumber = await nextDocumentNumber(tx, {
      companyId,
      kind: LEVY_NUMBER_KIND,
      period: levyNumberPeriod(associationId, year4),
      floor: () => levyNumberFloor(companyId, associationId, year4),
      format: (seq) => formatLevyNumber(year4, seq),
      isTaken: async (candidate) =>
        !!(await tx.levy.findFirst({ where: { companyId, associationId, levyNumber: candidate }, select: { id: true } })),
    });
    const levy = await tx.levy.create({
      data: {
        companyId,
        associationId,
        levyRunId: run.id,
        unitId: planned.unitId,
        personId: planned.personId,
        levyNumber,
        amountMinor: planned.amountMinor,
        residualMinor: planned.residualMinor,
        basisPoints: planned.basisPoints,
        ownerWeight: planned.ownerWeight,
        dueDate: run.dueDate,
        periodStart: run.periodStart,
        periodEnd: run.periodEnd,
      },
    });
    await postJournalEntry(
      tx,
      {
        companyId,
        date: run.periodStart,
        source: { type: JOURNAL_SOURCE.ASSOC_LEVY, id: levy.id },
        memo: `Levy ${levyNumber}: ${ctx.associationName}`,
        lines: planLevyJournal({
          amountMinor: levy.amountMinor,
          leviesReceivableId: ctx.accounts.leviesReceivableId,
          fundId: ctx.accounts.fundId,
          unitId: levy.unitId,
        })!,
        createdById: ctx.createdById,
        // A7: into the association's Book, never the Company's (ADR-009).
        bookRef: ctx.accounts.bookRef,
      },
      { strict: true },
    );
  }, options);
  try {
    await issue();
  } catch (err) {
    // Another caller issuing the same run at the same moment won the unique
    // index (levyRunId, unitId, personId): that Levy is issued, with its entry.
    if (!isUniqueViolation(err)) throw err;
  }
}

/** Issue every planned Levy of the run not yet issued, then mark the run ISSUED. */
async function completeRun(db: Db, run: Prisma.LevyRunGetPayload<object>, ctx: RunContext, options: { client?: TransactionRunner }) {
  const accounts = await ensureAssociationAccounts(db, { companyId: ctx.companyId, associationId: ctx.associationId });
  for (const planned of run.plannedLevies as unknown as StoredPlannedLevy[]) {
    await issueLevy({ ...ctx, run, accounts }, planned, options);
  }
  return db.levyRun.update({ where: { id: run.id }, data: { status: LEVY_RUN_STATUS.ISSUED } });
}

/**
 * Turn the period's budget into one Levy per Owner per Unit, number them and
 * post each one. A second call for the same association and period returns
 * the first run (EXISTS) and writes nothing.
 *
 * How it stays exact and idempotent without one long transaction (a single
 * transaction for every Levy ran past the 20 s transaction timeout at 42
 * Levies on a loaded machine):
 *   1. The plan is computed (pure) and stored on a new LevyRun, which claims
 *      the period: LevyRun is unique on (associationId, periodStart).
 *   2. Each planned Levy is numbered, created and posted in its own
 *      transaction (issueLevy). The run is then ISSUED.
 *   3. If 2 is interrupted, the next call finds the run ISSUING and issues
 *      only the Levies still missing, from the stored plan (RESUMED).
 *
 * Refused, with nothing written, when: there is no budget for the period; the
 * quotas in force do not sum to 10000; a Unit has no Owner; or the books
 * cannot take the postings (no Books Start Date, or the period starts before
 * it). All are checked before the run claims its period.
 */
export async function runLevyRun(input: RunLevyRunInput, options: { client?: TransactionRunner } = {}): Promise<LevyRunResult> {
  const db = prisma as unknown as Db;
  const { companyId, associationId } = input;
  const periodStart = startOfLocalDay(input.periodStart);
  const association = await findAssociation(db, companyId, associationId);
  const ctx: RunContext = { companyId, associationId, associationName: association.name, createdById: input.createdById ?? null };

  const already = await db.levyRun.findFirst({ where: { associationId, periodStart } });
  if (already) {
    if (already.status === LEVY_RUN_STATUS.ISSUED) return { status: "EXISTS", run: already, levies: await leviesOf(db, already.id) };
    const resumed = await completeRun(db, already, ctx, options);
    return { status: "RESUMED", run: resumed, levies: await leviesOf(db, resumed.id) };
  }

  const budget = await db.assocBudget.findFirst({ where: { companyId, associationId, periodStart } });
  if (!budget) throw new NotFoundError("No budget for this association and period");

  const units = await loadUnitsAndOwners(db, {
    companyId,
    associationId,
    periodStart,
    periodEnd: budget.periodEnd,
    mode: association.periodApportionment as PeriodApportionment,
  });
  const previous = await db.levyRun.findFirst({
    where: { associationId, periodStart: { lt: periodStart } },
    orderBy: { periodStart: "desc" },
    select: { residualHistory: true },
  });
  const plan = planLevies({
    totalMinor: budget.totalMinor,
    units,
    history: (previous?.residualHistory as ResidualHistory | undefined) ?? null,
  });
  const quotaOf = new Map(plan.units.map((u) => [u.unitId, u.basisPoints]));
  const weightOf = new Map(units.flatMap((u) => u.owners.map((o) => [`${u.unitId}:${o.personId}`, o.weight] as const)));
  const planned: StoredPlannedLevy[] = plan.levies
    .filter((l) => l.amountMinor > 0)
    .map((l) => ({ ...l, basisPoints: quotaOf.get(l.unitId)!, ownerWeight: weightOf.get(`${l.unitId}:${l.personId}`)! }));

  // Every posting is strict; the books must be able to take them before the run claims its period.
  if (planned.length) {
    const gate = booksGate(periodStart, await getBooksStartDate(db, companyId));
    if (!gate.post) {
      throw new JournalRuleError(
        gate.reason === "BOOKS_NOT_STARTED"
          ? "Set the Books Start Date before issuing Levies"
          : "The period starts before the Books Start Date",
      );
    }
  }

  const settings = await db.companySettings.findFirst({ where: { companyId }, select: { invoiceDueDay: true } });
  const dueDate = periodDueDate({ periodMonth: periodStart, dueDay: settings?.invoiceDueDay });

  let run: Prisma.LevyRunGetPayload<object>;
  try {
    run = await db.levyRun.create({
      data: {
        companyId,
        associationId,
        budgetId: budget.id,
        periodStart,
        periodEnd: budget.periodEnd,
        totalMinor: budget.totalMinor,
        levyCount: planned.length,
        dueDate,
        status: planned.length ? LEVY_RUN_STATUS.ISSUING : LEVY_RUN_STATUS.ISSUED,
        plannedLevies: planned as unknown as Prisma.InputJsonValue,
        residualHistory: plan.residualHistory as unknown as Prisma.InputJsonValue,
        unitAllocations: plan.units as unknown as Prisma.InputJsonValue,
        createdById: input.createdById ?? null,
      },
    });
  } catch (err) {
    // Two runs at once: the loser's insert hits the unique index and writes nothing.
    if (isUniqueViolation(err)) {
      const won = await db.levyRun.findFirst({ where: { associationId, periodStart } });
      if (won) return { status: "EXISTS", run: won, levies: await leviesOf(db, won.id) };
    }
    throw err;
  }
  if (planned.length) run = await completeRun(db, run, ctx, options);
  return { status: "CREATED", run, levies: await leviesOf(db, run.id) };
}

// ---------------------------------------------------------------- reads

export async function listLevies(
  filter: { companyId: string; associationId: string; periodStart?: Date; personId?: string; unitId?: string },
  db: Db = prisma as unknown as Db,
) {
  return db.levy.findMany({
    where: {
      companyId: filter.companyId,
      associationId: filter.associationId,
      ...(filter.periodStart ? { periodStart: startOfLocalDay(filter.periodStart) } : {}),
      ...(filter.personId ? { personId: filter.personId } : {}),
      ...(filter.unitId ? { unitId: filter.unitId } : {}),
    },
    orderBy: [{ periodStart: "asc" }, { levyNumber: "asc" }],
  });
}
