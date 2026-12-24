/**
 * The association's budget and levy run (BRIEF-8 §C). PM's invoice run with a
 * different basis: the period, due date, number, idempotency and posting all
 * come from the same machinery PM uses, lifted where it sat in pm:
 *
 *   period      src/utils/calendar-period.ts   (lifted from utils/lease-period.ts), in UTC days (./utc-period.ts)
 *   due date    src/utils/due-date.ts          (lifted from financial/invoice-dates.ts), in UTC days
 *   number      services/books/document-numbering.ts (lifted from financial/account-ledger.service.ts)
 *   owners      src/business/core/ownership-period.ts `ownersForPeriod` (ADR-046: core APPLIES the
 *               period rule; assoc RESOLVES the setting, from Association.periodApportionment)
 *   split       src/utils/apportion.ts         (largest remainder with rotation, ADR-004 as amended)
 *   posting     services/books/books.service.ts postJournalEntry, in
 *               withCashAndBankTransaction (the retrying runner), with the plan
 *               in services/books/levy-posting-plans.ts
 *
 * A run is idempotent per association per period: LevyRun is unique on
 * (associationId, periodStart), and a second run creates and posts nothing.
 * Each Levy is issued with its posting in its own transaction (runLevyRun).
 *
 * Brief 9 AS changes (each named where it is made): the owners come from core (A1 C-2, the period
 * rule has one implementation); budgets may not overlap (C-3); a run is ISSUED only when its plan is
 * issued in full (C-4); each Levy carries its whole basis (C-7); periods are UTC days (C-8); an
 * unfinished run is never reported as EXISTS and its failure raises the alarm (C-9); an unowned Unit
 * may be excluded for one period by a recorded, attributed exclusion shown on the run (R6-B-1).
 */
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { ConflictError, NotFoundError, ValidationError } from "@/utils/errors";
import { nullOrUnsetArms } from "@/utils/mongo-filters";
import { highestSequence, nextDocumentNumber } from "@/services/books/document-numbering";
import { activePostingKey, getBooksStartDate, postJournalEntry } from "@/services/books/books.service";
import { booksGate, JournalRuleError } from "@/services/books/journal-rules";
import { JOURNAL_SOURCE } from "@/services/books/posting-plans";
import { planLevyJournal } from "@/services/books/levy-posting-plans";
import { ensureAssociationAccounts } from "@/services/books/association-accounts";
import { POSTING_FAILURE_OPERATION, raisePostingFailure } from "@/services/books/posting-failure.service";
import { withCashAndBankTransaction, type TransactionRunner } from "@/services/financial/cash-and-bank-posting.service";
import { isRetryableWriteConflict } from "@/services/financial/cash-and-bank-rules"; // brief 11 S11 (ledger D2)
import { ownersForPeriod, type PeriodApportionmentMode, type PeriodOwnershipIssue } from "@/business/core/ownership-period";
import { LevyPlanError, planLevies, type ResidualHistory } from "./levy-apportionment";
import { monthsOfPeriod, utcDay, utcPeriodContainingMonths, utcPeriodDueDate } from "./utc-period";

type Db = Prisma.TransactionClient;

/**
 * DocumentNumberCounter kind of Levy numbers, module-prefixed (amendment A6:
 * RECEIPT and INVOICE are PM's). Stored on rows: never rename it. The period
 * key is "<associationId>:<year>", so each association numbers its own Levies.
 */
export const LEVY_NUMBER_KIND = "ASSOC_LEVY";
export const levyNumberPeriod = (associationId: string, year4: string) => `${associationId}:${year4}`;
export const formatLevyNumber = (year4: string, seq: number) => `LVY-${year4}-${String(seq).padStart(5, "0")}`;

const isUniqueViolation = (err: unknown) =>
  !!err && typeof err === "object" && (err as { code?: unknown }).code === "P2002";

const dayKey = (d: Date) => d.toISOString().slice(0, 10);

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
  /** First day of the period, a UTC day. Must start a calendar period of `periodMonths` (1st of the month, quarter…). */
  periodStart: Date;
  periodMonths?: number;
  totalMinor: number;
  memo?: string | null;
  createdById?: string | null;
};

/**
 * One budget per association per period; the period is PM's calendar billing window, in UTC days.
 * brief 9 AS (A1 C-3): no two budgets of an association may cover the same day. The budget claims
 * each calendar month it covers (AssocBudgetMonth, unique per association and month) in the same
 * transaction, so two overlapping budgets created at the same moment cannot both commit.
 */
export async function createAssocBudget(input: CreateBudgetInput, options: { client?: TransactionRunner } = {}) {
  const db = prisma as unknown as Db;
  await findAssociation(db, input.companyId, input.associationId);
  if (!Number.isSafeInteger(input.totalMinor) || input.totalMinor < 0) {
    throw new ValidationError("totalMinor must be a whole number of minor units, 0 or more");
  }
  const months = input.periodMonths ?? 1;
  const bounds = utcPeriodContainingMonths(input.periodStart, months);
  if (!bounds) throw new ValidationError("periodMonths must be a whole number of months, 1 or more");
  if (bounds.periodStart.getTime() !== input.periodStart.getTime()) {
    throw new ValidationError("periodStart must be the first day of a billing period (a UTC day)");
  }
  // brief 11 S11 (R7-AS-6): a cancelled budget claims nothing; its months were released.
  const cancelledIds = (await db.assocBudgetCancellation.findMany({ where: { associationId: input.associationId }, select: { budgetId: true } })).map((c) => c.budgetId);
  const overlapping = await db.assocBudget.findFirst({
    where: { associationId: input.associationId, id: { notIn: cancelledIds }, periodStart: { lte: bounds.periodEnd }, periodEnd: { gte: bounds.periodStart } },
    select: { periodStart: true, periodEnd: true },
  });
  if (overlapping) {
    throw new ConflictError(
      `This budget's period overlaps the association's budget for ${dayKey(overlapping.periodStart)} to ${dayKey(overlapping.periodEnd)}; owners would be billed twice for the same days`,
    );
  }
  try {
    return await withCashAndBankTransaction(async (tx) => {
      const budget = await tx.assocBudget.create({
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
      for (const month of monthsOfPeriod(bounds.periodStart, bounds.periodEnd)) {
        await tx.assocBudgetMonth.create({ data: { companyId: input.companyId, associationId: input.associationId, month, budgetId: budget.id } });
      }
      return budget;
    }, options);
  } catch (err) {
    if (isUniqueViolation(err)) throw new ConflictError("This association already has a budget covering part of this period");
    throw err;
  }
}

/** Each budget with its cancellation, when it has one (brief 11 S11, R7-AS-6). */
export async function listAssocBudgets(companyId: string, associationId: string, db: Db = prisma as unknown as Db) {
  const [budgets, cancellations] = await Promise.all([
    db.assocBudget.findMany({ where: { companyId, associationId }, orderBy: { periodStart: "asc" } }),
    db.assocBudgetCancellation.findMany({ where: { companyId, associationId } }),
  ]);
  const byBudget = new Map(cancellations.map((c) => [c.budgetId, c]));
  return budgets.map((b) => ({ ...b, cancellation: byBudget.get(b.id) ?? null }));
}

// ----- brief 11 S11 (round 7, R7-AS-6): a budget must be cancellable -----

/** Shortest reason a cancellation must give: it says what was wrong (as the exclusion's, R6-B-1). */
export const BUDGET_CANCELLATION_REASON_MIN = 10;

/**
 * The one live budget of a period: a cancelled budget is no budget, and the run and the exclusion
 * say so by name. (AssocBudget is no longer unique on the period: a cancelled row stays, append-only,
 * beside the budget that replaced it; the month claims keep one live budget per period.)
 *
 * Ledger review D3: with the period's uniqueness gone, the month claims are the only guard, so if
 * two live budgets ever start the same period (a claim row lost or written by hand) this REFUSES
 * rather than picking one: levying or excluding on a budget nobody chose would be a silent guess.
 */
async function liveBudgetFor(db: Db, companyId: string, associationId: string, periodStart: Date) {
  const budgets = await db.assocBudget.findMany({ where: { companyId, associationId, periodStart }, orderBy: { createdAt: "asc" } });
  if (!budgets.length) throw new NotFoundError("No budget for this association and period");
  const cancellations = await db.assocBudgetCancellation.findMany({ where: { budgetId: { in: budgets.map((b) => b.id) } }, orderBy: { cancelledAt: "asc" } });
  const cancelled = new Set(cancellations.map((c) => c.budgetId));
  const live = budgets.filter((b) => !cancelled.has(b.id));
  if (!live.length) {
    const last = cancellations[cancellations.length - 1];
    throw new NotFoundError(`No budget for this association and period: its budget was cancelled on ${dayKey(last.cancelledAt)}`);
  }
  if (live.length > 1) {
    throw new ConflictError(
      `This association has ${live.length} live budgets for the period starting ${dayKey(periodStart)} (${live.map((b) => b.id).join(", ")}); the period cannot be levied or excluded until all but one are cancelled`,
    );
  }
  return live[0];
}

export type CancelBudgetInput = {
  companyId: string;
  associationId: string;
  budgetId: string;
  reason: string;
  cancelledById: string | null | undefined;
};

/**
 * Cancels a budget keyed to the wrong period through one append-only record (AssocBudgetCancellation:
 * who, when, why), releasing the months it claimed (its AssocBudgetMonth rows are deleted in the
 * same transaction) so they can be budgeted again. The budget row is never edited. Refused once a
 * LevyRun exists against the budget: owners have been billed from it, and money has a trail to keep.
 * Refused a second time (the record is unique per budget), without a reason, or unattributed.
 */
export async function cancelAssocBudget(input: CancelBudgetInput, options: { client?: TransactionRunner } = {}) {
  const db = prisma as unknown as Db;
  const { companyId, associationId, budgetId } = input;
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < BUDGET_CANCELLATION_REASON_MIN) {
    throw new ValidationError(`Say why the budget is cancelled (at least ${BUDGET_CANCELLATION_REASON_MIN} characters)`);
  }
  if (!input.cancelledById) throw new ValidationError("A budget cancellation must be made by a signed-in user");
  await findAssociation(db, companyId, associationId);
  const budget = await db.assocBudget.findFirst({ where: { id: budgetId, companyId, associationId } });
  if (!budget) throw new NotFoundError("Budget not found");
  const refuse = async (tx: Db) => {
    const already = await tx.assocBudgetCancellation.findFirst({ where: { budgetId } });
    if (already) throw new ConflictError(`This budget was already cancelled on ${already.cancelledAt.toISOString().slice(0, 10)}`);
    const run = await tx.levyRun.findFirst({ where: { budgetId }, select: { periodStart: true, periodEnd: true, status: true } });
    if (run) {
      throw new ConflictError(
        `Levies were issued against this budget (the run for ${dayKey(run.periodStart)} to ${dayKey(run.periodEnd)}, ${run.status}): it can no longer be cancelled`,
      );
    }
  };
  await refuse(db);
  try {
    return await withCashAndBankTransaction(async (tx) => {
      await refuse(tx);
      const cancellation = await tx.assocBudgetCancellation.create({
        data: {
          companyId,
          associationId,
          budgetId,
          periodStart: budget.periodStart,
          periodEnd: budget.periodEnd,
          totalMinor: budget.totalMinor,
          reason,
          cancelledById: input.cancelledById!,
        },
      });
      // Ledger review D2: a run claims the budget by writing these same rows (levyRunId) in its own
      // transaction, so a run and a cancellation of one budget cannot both commit: MongoDB aborts
      // one with a write conflict, the runner re-runs it, and the re-run's `refuse` sees the other.
      const released = await tx.assocBudgetMonth.deleteMany({ where: { budgetId } });
      return { cancellation, releasedMonths: released.count };
    }, options);
  } catch (err) {
    if (isUniqueViolation(err)) throw new ConflictError("This budget was already cancelled");
    if (isRetryableWriteConflict(err)) throw new ConflictError("A levy run is claiming this budget at this moment: it cannot be cancelled now; look at the run");
    throw err;
  }
}
// ----- end brief 11 S11 -----

// ---------------------------------------------------------------- the run's inputs

type LoadedUnit = {
  unitId: string;
  basisPoints: number;
  owners: { personId: string; weight: number }[];
  /** Weight of the days with no Owner (UNOWNED); excluded only under a recorded exclusion. 0 otherwise. */
  unownedWeight: number;
  issues: PeriodOwnershipIssue[];
};

/**
 * Units in the association on the period's first day, with the quota in force that day, and each
 * Unit's Owners for the period from core `ownersForPeriod` (A1 C-2). The setting is resolved here,
 * from the Association, and passed in (ADR-046 as amended: core applies, the Module resolves).
 */
async function loadUnitsAndOwners(
  db: Db,
  input: { companyId: string; associationId: string; periodStart: Date; periodEnd: Date; mode: PeriodApportionmentMode },
): Promise<LoadedUnit[]> {
  const { companyId, associationId, periodStart, periodEnd } = input;
  // An open end is null OR never written: on MongoDB `{ x: null }` does not match an unset field (books.service.ts:259).
  const openOrAfter = (to: string, day: Date) => [...nullOrUnsetArms(to, ["AssocUnit", "ParticipationQuota"]), { [to]: { gt: day } }];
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

  // Ownership is core (ADR-004). personId and ownerShare are hidden by the ADR-018 shim unless
  // selected by name. Every row of the Units: ownersForPeriod decides which rows cover which days
  // (an inactive row with no end date covers nothing; a soft-deleted row covers nothing).
  const ownerships = await db.ownership.findMany({
    where: { companyId, unitId: { in: unitIds } },
    select: { id: true, unitId: true, personId: true, ownerShare: true, startDate: true, endDate: true, isActive: true, isDeleted: true },
  });
  return unitIds.map((unitId) => {
    const result = ownersForPeriod(
      ownerships
        .filter((o) => o.unitId === unitId)
        .map((o) => ({ ...o, endDate: o.endDate ?? null, isActive: o.isActive ?? true, isDeleted: o.isDeleted ?? false })),
      { start: periodStart, end: periodEnd },
      input.mode,
    );
    const onlyUnowned = result.issues.length > 0 && result.issues.every((i) => i.kind === "UNOWNED");
    return {
      unitId,
      basisPoints: quotaByUnit.get(unitId)!,
      owners: result.owners.map((o) => ({ personId: o.personId, weight: o.weight })),
      // When UNOWNED is the only issue, the unassigned weight is exactly the unowned days'.
      unownedWeight: onlyUnowned ? result.unassignedWeight : 0,
      issues: result.issues,
    };
  });
}

const describeIssues = (units: LoadedUnit[], kinds: string[]) =>
  units
    .flatMap((u) => u.issues.filter((i) => kinds.includes(i.kind)).map((i) => `${u.unitId} ${i.kind} ${i.fromDay}..${i.toDay} (shares ${i.shareSum} bp)`))
    .join("; ");

// ------------------------------------------------- exclusions (R6-B-1)

export type RecordExclusionInput = {
  companyId: string;
  associationId: string;
  /** The period's first day (a UTC day): the period of the association's budget. */
  periodStart: Date;
  unitIds: string[];
  reason: string;
  /** The user recording it. Required: an exclusion is attributed (R6-B-1). */
  excludedById: string | null | undefined;
};

/** The smallest reason accepted (RUN-DECISION: 10 characters; sales' hold note asks for 20). */
export const EXCLUSION_REASON_MIN = 10;

/**
 * brief 9 AS (R6-B-1): exclude named Units from ONE period's levy run, with a reason and an
 * attribution. Only a Unit that has no Owner on some day of the period may be excluded, and only
 * those days are excluded: under PRO_RATA a Unit unowned for 10 of 31 days still bills its Owners
 * for their 21 days. A Unit whose shares do not sum to 100% (SHARES_NOT_WHOLE) or whose Owner has
 * no Person (NO_PERSON) cannot be excluded: that is wrong data, and the run refuses until it is
 * fixed. Refused once the period's run exists. Never edited or deleted.
 */
export async function recordLevyExclusion(input: RecordExclusionInput) {
  const db = prisma as unknown as Db;
  const { companyId, associationId } = input;
  const association = await findAssociation(db, companyId, associationId);
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < EXCLUSION_REASON_MIN) throw new ValidationError(`Give a reason for the exclusion (at least ${EXCLUSION_REASON_MIN} characters)`);
  if (!input.excludedById) throw new ValidationError("An exclusion must be attributed to the user recording it");
  const unitIds = [...new Set(input.unitIds ?? [])];
  if (!unitIds.length) throw new ValidationError("Name the Units to exclude");
  const periodStart = utcDay(input.periodStart);
  const budget = await liveBudgetFor(db, companyId, associationId, periodStart); // brief 11 S11 (R7-AS-6)
  if (await db.levyRun.findFirst({ where: { associationId, periodStart }, select: { id: true } })) {
    throw new ConflictError("This period's levies have already been run; an exclusion can only be recorded before the run");
  }
  const loaded = await loadUnitsAndOwners(db, {
    companyId,
    associationId,
    periodStart,
    periodEnd: budget.periodEnd,
    mode: association.periodApportionment as PeriodApportionmentMode,
  });
  const byUnit = new Map(loaded.map((u) => [u.unitId, u]));
  for (const unitId of unitIds) {
    const u = byUnit.get(unitId);
    if (!u) throw new ValidationError(`Unit ${unitId} is not in the association on the period's first day`);
    const kinds = new Set(u.issues.map((i) => i.kind));
    if (!kinds.has("UNOWNED")) throw new ValidationError(`Unit ${unitId} has an Owner on every day of the period; only a Unit with no Owner can be excluded`);
    if (kinds.size > 1) {
      throw new ValidationError(`Unit ${unitId} also has ${[...kinds].filter((k) => k !== "UNOWNED").join(", ")} for this period: fix the Ownership; it cannot be excluded`);
    }
  }
  const created: Prisma.AssocLevyExclusionGetPayload<object>[] = [];
  for (const unitId of unitIds) {
    try {
      created.push(
        await db.assocLevyExclusion.create({
          data: { companyId, associationId, unitId, periodStart, reason, excludedById: input.excludedById },
        }),
      );
    } catch (err) {
      if (isUniqueViolation(err)) throw new ConflictError(`Unit ${unitId} is already excluded for this period`);
      throw err;
    }
  }
  return created;
}

export async function listLevyExclusions(companyId: string, associationId: string, periodStart?: Date, db: Db = prisma as unknown as Db) {
  return db.assocLevyExclusion.findMany({
    where: { companyId, associationId, ...(periodStart ? { periodStart: utcDay(periodStart) } : {}) },
    orderBy: [{ periodStart: "asc" }, { unitId: "asc" }],
  });
}

// ---------------------------------------------------------------- the run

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
  /** The period's first day, a UTC day. */
  periodStart: Date;
  createdById?: string | null;
};

export type LevyRunResult = {
  /**
   * CREATED: this call issued the period's Levies. RESUMED: it finished an interrupted run.
   * EXISTS: the period's run is ISSUED; nothing written. IN_PROGRESS (brief 9 AS, C-9): another
   * caller claimed the period and has not finished; nothing written by this call.
   */
  status: "CREATED" | "RESUMED" | "EXISTS" | "IN_PROGRESS";
  run: Prisma.LevyRunGetPayload<object>;
  levies: Prisma.LevyGetPayload<object>[];
};

/** A LevyRun is ISSUING from the moment it claims its period until its last planned Levy is posted; then ISSUED. */
export const LEVY_RUN_STATUS = { ISSUING: "ISSUING", ISSUED: "ISSUED" } as const;

/** One planned Levy, stored on the run so an interrupted run resumes with exactly the same plan. */
type StoredPlannedLevy = {
  unitId: string;
  personId: string;
  amountMinor: number;
  residualMinor: number;
  basisPoints: number;
  ownerWeight: number;
  /** brief 9 AS (C-7). Absent on a plan stored before brief 9; the Unit's figures are then read from the run's unitAllocations. */
  unitAmountMinor?: number;
  unitResidualMinor?: number;
  ownerWeightTotal?: number;
};

/** brief 9 AS (R6-B-1): an exclusion as applied, copied onto the run's own record. */
export type AppliedExclusion = {
  exclusionId: string;
  unitId: string;
  reason: string;
  excludedById: string;
  excludedAt: string;
  /** The days with no Owner that were excluded. */
  days: { fromDay: string; toDay: string }[];
  /** Those days' share of the Unit's amount: levied on nobody. */
  amountMinor: number;
};

/** brief 9 AS (C-4): a run that did not issue its plan. It stays ISSUING; the alarm is raised. */
export class LevyRunIncompleteError extends Error {
  readonly statusCode = 409;
  constructor(message: string) {
    super(message);
    this.name = "LevyRunIncompleteError";
  }
}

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
  ctx: RunContext & { run: Prisma.LevyRunGetPayload<object>; accounts: { leviesReceivableId: string; fundId: string; bookRef: string; fundRef: string } },
  planned: StoredPlannedLevy,
  options: { client?: TransactionRunner },
): Promise<void> {
  const { companyId, associationId, run } = ctx;
  // brief 9 AS (C-8): the number's year is the period's UTC year.
  const year4 = String(run.periodStart.getUTCFullYear());
  const basis = (run.unitAllocations as unknown as { unitId: string; amountMinor: number; residualMinor: number }[]).find((u) => u.unitId === planned.unitId);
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
        // brief 9 AS (C-7): the charge carries its whole basis.
        unitAmountMinor: planned.unitAmountMinor ?? basis?.amountMinor ?? null,
        unitResidualMinor: planned.unitResidualMinor ?? basis?.residualMinor ?? null,
        ownerWeightTotal: planned.ownerWeightTotal ?? null,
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
          fundRef: ctx.accounts.fundRef, // brief 9 AS (A1 C-6)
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
    if (!isUniqueViolation(err)) throw err;
    // brief 9 AS (C-4): only the unique index (levyRunId, unitId, personId) means "another caller
    // issued this Levy at the same moment". Any other unique violation is a failure to issue it.
    const issued = await prisma.levy.findFirst({
      where: { levyRunId: run.id, unitId: planned.unitId, personId: planned.personId },
      select: { id: true },
    });
    if (!issued) throw err;
  }
}

/**
 * brief 9 AS (C-4): the run issued its plan. Every planned Levy exists, Σ Levies + Σ excluded =
 * the budget, and each Levy has its active ASSOC_LEVY entry. Read after the last issue committed.
 */
async function assertRunComplete(db: Db, run: Prisma.LevyRunGetPayload<object>): Promise<void> {
  const planned = run.plannedLevies as unknown as StoredPlannedLevy[];
  const levies = await leviesOf(db, run.id);
  const problems: string[] = [];
  if (levies.length !== planned.length) problems.push(`${levies.length} of ${planned.length} planned Levies issued`);
  const levied = levies.reduce((s, l) => s + l.amountMinor, 0);
  const excludedMinor = run.excludedMinor ?? 0;
  if (levied + excludedMinor !== run.totalMinor) problems.push(`Levies ${levied} + excluded ${excludedMinor} != budget ${run.totalMinor} (minor units)`);
  if (levies.length) {
    const keys = levies.map((l) => activePostingKey(run.companyId, { type: JOURNAL_SOURCE.ASSOC_LEVY, id: l.id }));
    const entries = await db.journalEntry.findMany({ where: { postingKey: { in: keys } }, select: { postingKey: true } });
    const posted = new Set(entries.map((e) => e.postingKey));
    const unposted = keys.filter((k) => !posted.has(k)).length;
    if (unposted) problems.push(`${unposted} Levies with no active ASSOC_LEVY entry`);
  }
  if (problems.length) throw new LevyRunIncompleteError(`Levy run ${run.id} is incomplete: ${problems.join("; ")}`);
}

/** Issue every planned Levy of the run not yet issued, check it is complete, then mark the run ISSUED. */
async function completeRun(db: Db, run: Prisma.LevyRunGetPayload<object>, ctx: RunContext, options: { client?: TransactionRunner }) {
  try {
    const accounts = await ensureAssociationAccounts(db, { companyId: ctx.companyId, associationId: ctx.associationId });
    for (const planned of run.plannedLevies as unknown as StoredPlannedLevy[]) {
      await issueLevy({ ...ctx, run, accounts }, planned, options);
    }
    await assertRunComplete(db, run);
  } catch (err) {
    // brief 9 AS (C-9): an interrupted or incomplete run is never silent. It stays ISSUING (the
    // next call resumes it) and the books alarm records it, on the plain client.
    await raisePostingFailure({
      companyId: ctx.companyId,
      operation: POSTING_FAILURE_OPERATION.ASSOC_LEVY_RUN_INCOMPLETE,
      sourceType: "ASSOC_LEVY_RUN",
      sourceId: run.id,
      error: err,
    });
    throw err;
  }
  return db.levyRun.update({ where: { id: run.id }, data: { status: LEVY_RUN_STATUS.ISSUED } });
}

/** brief 9 AS (C-9): a run someone else holds is EXISTS only once it is ISSUED. */
async function existingRunResult(db: Db, run: Prisma.LevyRunGetPayload<object>): Promise<LevyRunResult> {
  return { status: run.status === LEVY_RUN_STATUS.ISSUED ? "EXISTS" : "IN_PROGRESS", run, levies: await leviesOf(db, run.id) };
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
 *      the period: LevyRun is unique on (associationId, periodStart). The
 *      claim is one transaction that also re-reads the budget's cancellation
 *      and writes the run onto the budget's month claim rows (ledger D2).
 *   2. Each planned Levy is numbered, created and posted in its own
 *      transaction (issueLevy). The run is checked complete, then ISSUED.
 *   3. If 2 is interrupted, the next call finds the run ISSUING and issues
 *      only the Levies still missing, from the stored plan (RESUMED).
 *
 * Refused, with nothing written, when: there is no budget for the period; the
 * period overlaps another run's; the quotas in force do not sum to 10000; a
 * Unit's Owner's Shares do not sum to 10000 on some day (SHARES_NOT_WHOLE) or
 * its Owner has no Person (NO_PERSON); a Unit has no Owner on some day
 * (UNOWNED) and no recorded exclusion for the period; or the books cannot take
 * the postings (no Books Start Date, or the period starts before it). All are
 * checked before the run claims its period.
 */
export async function runLevyRun(input: RunLevyRunInput, options: { client?: TransactionRunner } = {}): Promise<LevyRunResult> {
  const db = prisma as unknown as Db;
  const { companyId, associationId } = input;
  const periodStart = utcDay(input.periodStart);
  const association = await findAssociation(db, companyId, associationId);
  const ctx: RunContext = { companyId, associationId, associationName: association.name, createdById: input.createdById ?? null };

  const already = await db.levyRun.findFirst({ where: { associationId, periodStart } });
  if (already) {
    if (already.status === LEVY_RUN_STATUS.ISSUED) return { status: "EXISTS", run: already, levies: await leviesOf(db, already.id) };
    const resumed = await completeRun(db, already, ctx, options);
    return { status: "RESUMED", run: resumed, levies: await leviesOf(db, resumed.id) };
  }

  const budget = await liveBudgetFor(db, companyId, associationId, periodStart); // brief 11 S11 (R7-AS-6): a cancelled budget is no budget

  // brief 9 AS (C-3), the second line: no run of another period may cover any of these days.
  const overlappingRun = await db.levyRun.findFirst({
    where: { associationId, periodStart: { lte: budget.periodEnd, not: periodStart }, periodEnd: { gte: periodStart } },
    select: { periodStart: true, periodEnd: true },
  });
  if (overlappingRun) {
    throw new ConflictError(`This period overlaps the levy run for ${dayKey(overlappingRun.periodStart)} to ${dayKey(overlappingRun.periodEnd)}`);
  }

  const units = await loadUnitsAndOwners(db, {
    companyId,
    associationId,
    periodStart,
    periodEnd: budget.periodEnd,
    mode: association.periodApportionment as PeriodApportionmentMode,
  });

  // brief 9 AS (C-2): what core reports is never guessed past. SHARES_NOT_WHOLE and NO_PERSON are refused.
  const wrong = units.filter((u) => u.issues.some((i) => i.kind !== "UNOWNED"));
  if (wrong.length) {
    throw new LevyPlanError(
      `The Owners of some Units cannot be billed for this period: ${describeIssues(wrong, ["SHARES_NOT_WHOLE", "NO_PERSON"])}. Fix the Ownerships; nothing was issued.`,
      { unitIds: wrong.map((u) => u.unitId), issues: wrong.map((u) => ({ unitId: u.unitId, issues: u.issues })) },
    );
  }
  // R6-B-1: UNOWNED is refused unless a recorded exclusion covers the Unit for this period.
  const exclusions = await db.assocLevyExclusion.findMany({ where: { companyId, associationId, periodStart } });
  const exclusionByUnit = new Map(exclusions.map((e) => [e.unitId, e]));
  const unexcused = units.filter((u) => u.unownedWeight > 0 && !exclusionByUnit.has(u.unitId));
  if (unexcused.length) {
    throw new LevyPlanError(
      `Some Units have no Owner for this period: ${describeIssues(unexcused, ["UNOWNED"])}. Record the Owner, or record an exclusion of these Units for this period with a reason; nothing was issued.`,
      { unitIds: unexcused.map((u) => u.unitId) },
    );
  }

  const previous = await db.levyRun.findFirst({
    where: { associationId, periodStart: { lt: periodStart } },
    orderBy: { periodStart: "desc" },
    select: { residualHistory: true },
  });
  const plan = planLevies({
    totalMinor: budget.totalMinor,
    units: units.map((u) => ({ unitId: u.unitId, basisPoints: u.basisPoints, owners: u.owners, excludedWeight: u.unownedWeight })),
    history: (previous?.residualHistory as ResidualHistory | undefined) ?? null,
  });
  const quotaOf = new Map(plan.units.map((u) => [u.unitId, u.basisPoints]));
  const weightOf = new Map(units.flatMap((u) => u.owners.map((o) => [`${u.unitId}:${o.personId}`, o.weight] as const)));
  const planned: StoredPlannedLevy[] = plan.levies
    .filter((l) => l.amountMinor > 0)
    .map((l) => ({ ...l, basisPoints: quotaOf.get(l.unitId)!, ownerWeight: weightOf.get(`${l.unitId}:${l.personId}`)! }));
  const applied: AppliedExclusion[] = plan.excluded.map((x) => {
    const e = exclusionByUnit.get(x.unitId)!;
    const issues = units.find((u) => u.unitId === x.unitId)!.issues;
    return {
      exclusionId: e.id,
      unitId: x.unitId,
      reason: e.reason,
      excludedById: e.excludedById,
      excludedAt: e.createdAt.toISOString(),
      days: issues.filter((i) => i.kind === "UNOWNED").map((i) => ({ fromDay: i.fromDay, toDay: i.toDay })),
      amountMinor: x.amountMinor,
    };
  });
  const excludedMinor = applied.reduce((s, x) => s + x.amountMinor, 0);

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
  const dueDate = utcPeriodDueDate(periodStart, settings?.invoiceDueDay);

  // Ledger review D2 (R7-AS-6): the run claims its period in ONE transaction that (1) re-reads the
  // budget's cancellation, (2) creates the LevyRun and (3) writes the run onto every one of the
  // budget's AssocBudgetMonth claim rows, asserting that all of them are still there. A cancellation
  // deletes those same rows in its own transaction, so the two cannot both commit: MongoDB aborts one
  // with a write conflict, the runner re-runs it, and the re-run sees the other's record. Everything
  // read above this line was read outside a transaction and is therefore re-checked here.
  const monthsOfBudget = monthsOfPeriod(budget.periodStart, budget.periodEnd).length;
  let run: Prisma.LevyRunGetPayload<object>;
  try {
    run = await withCashAndBankTransaction(async (tx) => {
      const cancelled = await tx.assocBudgetCancellation.findFirst({ where: { budgetId: budget.id } });
      if (cancelled) {
        throw new NotFoundError(`No budget for this association and period: its budget was cancelled on ${dayKey(cancelled.cancelledAt)}, while this run was being planned; nothing was issued`);
      }
      const created = await tx.levyRun.create({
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
          exclusions: applied as unknown as Prisma.InputJsonValue,
          excludedMinor,
        },
      });
      const claimed = await tx.assocBudgetMonth.updateMany({ where: { budgetId: budget.id }, data: { levyRunId: created.id } });
      if (claimed.count !== monthsOfBudget) {
        throw new ConflictError(
          `This budget no longer claims its period (${claimed.count} of ${monthsOfBudget} months): it was cancelled while this run was being planned; nothing was issued`,
        );
      }
      return created;
    }, options);
  } catch (err) {
    // Two runs at once: the loser's insert hits the unique index and writes nothing.
    if (isUniqueViolation(err)) {
      const won = await db.levyRun.findFirst({ where: { associationId, periodStart } });
      if (won) return existingRunResult(db, won);
    }
    if (isRetryableWriteConflict(err)) throw new ConflictError("This budget is being cancelled at this moment: nothing was issued; look at the budget and try again");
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
  const levies = await db.levy.findMany({
    where: {
      companyId: filter.companyId,
      associationId: filter.associationId,
      ...(filter.periodStart ? { periodStart: utcDay(filter.periodStart) } : {}),
      ...(filter.personId ? { personId: filter.personId } : {}),
      ...(filter.unitId ? { unitId: filter.unitId } : {}),
    },
    orderBy: [{ periodStart: "asc" }, { levyNumber: "asc" }],
  });
  const reopenings = await levyReopeningsOf(db, filter.companyId, levies.map((l) => l.id));
  return levies.map((l) => ({ ...l, ...reopenedMark(reopenings.get(l.id) ?? []) }));
}

// ------------------------------------------- reopened levies (R6-D-1 addition)

export type LevyReopeningView = { reopenedAt: Date; receiptNumber: string; amountMinor: number; reason: string };

/** The LevyReopening rows of these levies, oldest first, by levy. */
export async function levyReopeningsOf(db: Db, companyId: string, levyIds: string[]): Promise<Map<string, LevyReopeningView[]>> {
  const out = new Map<string, LevyReopeningView[]>();
  if (!levyIds.length) return out;
  const rows = await db.levyReopening.findMany({ where: { companyId, levyId: { in: levyIds } }, orderBy: { reopenedAt: "asc" } });
  for (const r of rows) {
    out.set(r.levyId, [...(out.get(r.levyId) ?? []), { reopenedAt: r.reopenedAt, receiptNumber: r.receiptNumber, amountMinor: r.amountMinor, reason: r.reason }]);
  }
  return out;
}

/**
 * brief 9 AS (R6-D-1): a levy reopened by a cancelled payment is VISIBLY marked, with the date, so
 * staff do not read "January unpaid, February paid" as a bug and fix it by hand. It stays marked
 * (history) after it is paid again; `reopenedOn` is the latest reopening.
 */
export function reopenedMark(rows: LevyReopeningView[]): { reopened: boolean; reopenedOn: Date | null; reopenings: LevyReopeningView[] } {
  return { reopened: rows.length > 0, reopenedOn: rows.length ? rows[rows.length - 1].reopenedAt : null, reopenings: rows };
}
