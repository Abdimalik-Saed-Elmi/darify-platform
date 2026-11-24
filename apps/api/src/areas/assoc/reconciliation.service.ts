import type { AssocReconciliation, Prisma, PrismaClient } from "@prisma/client";
import prisma from "@/lib/prisma";
import { toCents } from "@/services/books/journal-rules";
import { POSTING_FAILURE_OPERATION, raisePostingFailure } from "@/services/books/posting-failure.service";
import { findAssociationAccounts } from "@/services/books/association-accounts";
import { CASH_AND_BANK_REFERENCE, isEmptyOpeningLine } from "@/services/financial/cash-and-bank-rules";
import { ConflictError, NotFoundError, ValidationError } from "@/utils/errors";
import { overAppliedAsOf, ownerRegisterAsOf, paymentCountsAt } from "./owner-balances";
import { reconcile, type ReconciliationResult } from "./reconciliation-rules";
import { assertInAssociationScope } from "./record-scope";
import { LEVY_NUMBER_KIND, levyNumberPeriod } from "./levy-run.service";

/**
 * Control 4 of ADR-001 / ADR-045: the three-way reconciliation of one
 * association for one period, as at `periodEnd` (inclusive). The rules and
 * exactly what each side is computed from are in `reconciliation-rules.ts`.
 *
 * - The sides are read inside one transaction (a consistent snapshot), so a
 *   payment committing mid-run cannot produce a false mismatch.
 * - Every run writes an `AssocReconciliation` row; rows are never edited.
 * - A MISMATCH raises the existing books alarm (`raisePostingFailure`): the
 *   `[BOOKS_POSTING_FAILED]` error log line and a durable `PostingFailure` row,
 *   operation ASSOC_RECONCILIATION_MISMATCH, sourceId = the reconciliation row.
 *   It is never only a log line.
 */

export class AssocReconciliationMismatch extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AssocReconciliationMismatch";
  }
}

type Client = Pick<PrismaClient, "$transaction"> & Prisma.TransactionClient;

export type AssocReconciliationRun = { row: AssocReconciliation; result: ReconciliationResult };

/**
 * Cash & Bank movements a levy document writes (E-2). Any other on the association's Accounts is FOREIGN_CASH,
 * but for one row that is not a movement (brief 16 P3-B): the Opening Balance line of 0 that creating the
 * account wrote (`isEmptyOpeningLine`). It adds nothing to the CASH sum, and an Opening Balance of one cent is
 * still foreign.
 */
const LEVY_CASH_REFERENCES: string[] = [CASH_AND_BANK_REFERENCE.LEVY_PAYMENT, CASH_AND_BANK_REFERENCE.LEVY_PAYMENT_CANCEL];

/**
 * The sides of the reconciliation. READS ONLY (brief 9 AS, A2 E-9): the accounts are looked up,
 * never created or moved, and a missing account has a balance of 0.
 */
export async function reconciliationSides(
  db: Prisma.TransactionClient,
  input: { companyId: string; associationId: string; periodEnd: Date },
) {
  const { companyId, associationId, periodEnd } = input;
  const association = await db.association.findFirst({ where: { id: associationId, companyId, isDeleted: false }, select: { id: true } });
  if (!association) throw new NotFoundError("Association not found");
  const accounts = await findAssociationAccounts(db, { companyId, associationId });

  // Books: every line of the association's Book, each in exact cents (never a float _sum).
  const lines = await db.journalLine.findMany({
    where: { companyId, bookRef: accounts.bookRef },
    select: { ledgerAccountId: true, debit: true, credit: true, date: true },
  });
  const net = new Map<string, number>(); // debit - credit, in cents, as at periodEnd
  let bookNetMinor = 0;
  const bankIds = new Set(accounts.bankLedgerAccountIds);
  let booksBankNowMinor = 0; // every date (E-2's CASH tie is a tie of now with now)
  for (const l of lines) {
    const d = toCents(l.debit) - toCents(l.credit);
    if (bankIds.has(l.ledgerAccountId)) booksBankNowMinor += d;
    if (l.date.getTime() > periodEnd.getTime()) continue;
    net.set(l.ledgerAccountId, (net.get(l.ledgerAccountId) ?? 0) + d);
    bookNetMinor += d;
  }
  const dr = (id?: string) => (id ? (net.get(id) ?? 0) : 0);
  // E-5: the bank is every Cash & Bank Ledger Account of the Book, so a change of moneyAccountId keeps the old bank's lines.
  const bankMinor = accounts.bankLedgerAccountIds.reduce((sum, id) => sum + dr(id), 0);

  // Source documents: the owners' register.
  const [levies, payments, runs] = await Promise.all([
    db.levy.findMany({
      where: { companyId, associationId },
      select: { id: true, personId: true, levyNumber: true, amountMinor: true, periodStart: true, dueDate: true, levyRunId: true },
    }),
    db.levyPayment.findMany({
      where: { companyId, associationId },
      // E-1: the status dates, so a cancelled payment stops counting when it was cancelled.
      select: { id: true, personId: true, amountMinor: true, receiptNumber: true, paidAt: true, cancelledAt: true, replacesLevyPaymentId: true },
    }),
    db.levyRun.findMany({
      where: { companyId, associationId, periodStart: { lte: periodEnd } },
      select: { id: true, periodStart: true, totalMinor: true, levyCount: true, excludedMinor: true, status: true },
    }),
  ]);
  const allocations = payments.length
    ? await db.levyAllocation.findMany({
        where: { companyId, levyPaymentId: { in: payments.map((p) => p.id) } },
        select: { id: true, levyPaymentId: true, levyId: true, amountMinor: true, sequence: true },
      })
    : [];
  const register = ownerRegisterAsOf(levies, payments, allocations, periodEnd);

  // E-3: the fund and the bank tied to the documents, and each run to its budget.
  const leviedMinor = levies.filter((l) => l.periodStart.getTime() <= periodEnd.getTime()).reduce((s, l) => s + l.amountMinor, 0);
  const byId = new Map(payments.map((p) => [p.id, p]));
  const receivedMinor = payments.filter((p) => paymentCountsAt(p, periodEnd, byId)).reduce((s, p) => s + p.amountMinor, 0);
  const runTotalProblems: string[] = [];
  for (const r of runs) {
    const mine = levies.filter((l) => l.levyRunId === r.id);
    const sum = mine.reduce((s, l) => s + l.amountMinor, 0);
    const excluded = r.excludedMinor ?? 0;
    if (r.status !== "ISSUED") runTotalProblems.push(`run ${r.periodStart.toISOString().slice(0, 10)} is ${r.status}, not ISSUED`);
    else if (sum + excluded !== r.totalMinor || mine.length !== r.levyCount) {
      runTotalProblems.push(
        `run ${r.periodStart.toISOString().slice(0, 10)}: ${mine.length} of ${r.levyCount} Levies, ${sum} + excluded ${excluded} != budget ${r.totalMinor} (minor units)`,
      );
    }
  }
  // ----- brief 9 AS (re-check A2 NEW-1, NEW-2) -----
  // NEW-1: the tie runs both ways. Every counted Levy stands on one of the counted runs; a Levy that
  // no run issued (an extra charge posted with its journal) is named.
  const runIds = new Set(runs.map((r) => r.id));
  for (const l of levies) {
    if (l.periodStart.getTime() > periodEnd.getTime() || runIds.has(l.levyRunId)) continue;
    runTotalProblems.push(`levy ${l.levyNumber} (${l.periodStart.toISOString().slice(0, 10)}, ${l.amountMinor} minor units) stands on no issued levy run`);
  }
  // NEW-2: the levy-number counters, one per year, against the Levies that exist (every date: a
  // counter is a record of now). `lastNumber` moves only inside a Levy's own transaction and is never
  // decremented, so for each counter the Levies LVY-<year>-… must be exactly 1..lastNumber, each once.
  const counters = await db.documentNumberCounter.findMany({
    where: { companyId, kind: LEVY_NUMBER_KIND, period: { startsWith: levyNumberPeriod(associationId, "") } },
    select: { period: true, lastNumber: true },
  });
  const levyNumberProblems: string[] = [];
  for (const c of counters) {
    const year4 = c.period.slice(levyNumberPeriod(associationId, "").length);
    const prefix = `LVY-${year4}-`;
    const held = levies.map((l) => l.levyNumber).filter((n) => n.startsWith(prefix) && /^\d+$/.test(n.slice(prefix.length)));
    const seqs = new Set(held.map((n) => Number(n.slice(prefix.length))));
    const missing: number[] = [];
    for (let i = 1; i <= c.lastNumber; i++) if (!seqs.has(i)) missing.push(i);
    const beyond = [...seqs].filter((n) => n > c.lastNumber).sort((a, b) => a - b);
    if (missing.length || beyond.length || held.length !== seqs.size) {
      const show = (xs: number[]) => xs.slice(0, 5).map((n) => `${prefix}${String(n).padStart(5, "0")}`).join(", ") + (xs.length > 5 ? ", …" : "");
      levyNumberProblems.push(
        `${year4}: counter at ${c.lastNumber}, ${held.length} Levies` +
          (missing.length ? `; missing ${missing.length} (${show(missing)})` : "") +
          (beyond.length ? `; ${beyond.length} beyond the counter (${show(beyond)})` : "") +
          (held.length !== seqs.size ? `; ${held.length - seqs.size} duplicate number(s)` : ""),
      );
    }
  }
  // ----- end brief 9 AS -----
  // E-2: the Cash & Bank record of the association's Accounts, every row, and anything a levy did not write.
  const cash = accounts.moneyAccountIds.length
    ? await db.accountTransaction.findMany({
        where: { companyId, accountId: { in: accounts.moneyAccountIds } },
        select: { amount: true, type: true, referenceType: true },
      })
    : [];
  const cashRecordMinor = cash.reduce((s, t) => s + (t.type === "CREDIT" ? 1 : -1) * toCents(t.amount), 0);
  const foreignCashCount = cash.filter((t) => !LEVY_CASH_REFERENCES.includes(t.referenceType ?? "") && !isEmptyOpeningLine(t)).length;
  const overApplied = overAppliedAsOf(levies, payments, allocations, periodEnd);

  return {
    accounts,
    register,
    sides: {
      bankMinor,
      fundMinor: -dr(accounts.fundId),
      arrearsMinor: register.totals.arrearsMinor,
      ownerCreditMinor: register.totals.creditMinor,
      booksReceivableMinor: dr(accounts.leviesReceivableId),
      booksOwnerCreditMinor: -dr(accounts.ownerCreditId),
      bookNetMinor,
      independent: {
        leviedMinor,
        receivedMinor,
        cashRecordMinor,
        booksBankNowMinor,
        foreignCashCount,
        overAppliedMinor: overApplied.totalMinor,
        runTotalProblems,
        levyNumberProblems,
      },
    },
  };
}

export async function runAssocReconciliation(
  input: { companyId: string; associationId: string; periodStart: Date; periodEnd: Date },
  client: Client = prisma as unknown as Client,
): Promise<AssocReconciliationRun> {
  const { sides, accounts } = await client.$transaction((tx) => reconciliationSides(tx, input));
  const result = reconcile(sides);
  const row = await client.assocReconciliation.create({
    data: {
      companyId: input.companyId,
      associationId: input.associationId,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      bankMinor: result.bankMinor,
      fundMinor: result.fundMinor,
      ownersMinor: result.ownersMinor,
      arrearsMinor: result.arrearsMinor,
      ownerCreditMinor: result.ownerCreditMinor,
      booksReceivableMinor: result.booksReceivableMinor,
      booksOwnerCreditMinor: result.booksOwnerCreditMinor,
      bookRef: accounts.bookRef,
      bookNetMinor: result.bookNetMinor,
      differenceMinor: result.differenceMinor,
      status: result.status,
      mismatches: result.mismatches,
      // brief 9 AS: the further ties and every check's printed line (R6-C-2: all four terms, always).
      leviedMinor: result.independent?.leviedMinor ?? null,
      receivedMinor: result.independent?.receivedMinor ?? null,
      cashRecordMinor: result.independent?.cashRecordMinor ?? null,
      booksBankNowMinor: result.independent?.booksBankNowMinor ?? null,
      foreignCashCount: result.independent?.foreignCashCount ?? null,
      overAppliedMinor: result.independent?.overAppliedMinor ?? null,
      checks: [{ check: "IDENTITY", ok: result.differenceMinor === 0, line: result.identity }, ...result.checks] as unknown as Prisma.InputJsonValue,
    },
  });
  if (result.status === "MISMATCH") {
    await raisePostingFailure({
      companyId: input.companyId,
      operation: POSTING_FAILURE_OPERATION.ASSOC_RECONCILIATION_MISMATCH,
      sourceType: "ASSOC_RECONCILIATION",
      sourceId: row.id,
      error: new AssocReconciliationMismatch(
        `association ${input.associationId} period ${input.periodStart.toISOString().slice(0, 10)}..${input.periodEnd.toISOString().slice(0, 10)}: ${result.mismatches.join(" | ")}`,
      ),
      db: client,
    });
  }
  return { row, result };
}

/** Every live association of a Company, for one period. */
export async function runAssocReconciliationsForPeriod(
  input: { companyId: string; periodStart: Date; periodEnd: Date },
  client: Client = prisma as unknown as Client,
): Promise<AssocReconciliationRun[]> {
  const associations = await client.association.findMany({
    where: { companyId: input.companyId, isDeleted: false },
    select: { id: true },
    orderBy: { id: "asc" },
  });
  const out: AssocReconciliationRun[] = [];
  for (const a of associations) out.push(await runAssocReconciliation({ ...input, associationId: a.id }, client));
  return out;
}

export async function listAssocReconciliations(
  input: { companyId: string; associationId: string; limit?: number },
  db: Prisma.TransactionClient = prisma,
) {
  return db.assocReconciliation.findMany({
    where: { companyId: input.companyId, associationId: input.associationId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: Math.min(Math.max(input.limit ?? 50, 1), 200),
  });
}

// ----- brief 9 AS (A2 E-10): the alarm is visible, and a mismatch is resolved on the record -----

/** MISMATCH reconciliations of the association with no resolution yet, newest first. */
export async function listUnresolvedMismatches(
  input: { companyId: string; associationId: string },
  db: Prisma.TransactionClient = prisma,
) {
  const mismatches = await db.assocReconciliation.findMany({
    where: { companyId: input.companyId, associationId: input.associationId, status: "MISMATCH" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  if (!mismatches.length) return [];
  const resolved = new Set(
    (
      await db.assocReconciliationResolution.findMany({
        where: { companyId: input.companyId, reconciliationId: { in: mismatches.map((m) => m.id) } },
        select: { reconciliationId: true },
      })
    ).map((r) => r.reconciliationId),
  );
  return mismatches.filter((m) => !resolved.has(m.id));
}

/**
 * Resolve a MISMATCH: who, why, by which correcting document, and the later MATCHED reconciliation
 * of the same association, covering at least the same period end, that shows it resolved.
 * Append-only: one resolution per mismatch, never edited.
 */
export async function resolveMismatch(
  input: {
    companyId: string;
    associationId: string;
    reconciliationId: string;
    matchedReconciliationId: string;
    reason: string;
    correctingDocument: string;
    resolvedById: string | null | undefined;
  },
  db: Prisma.TransactionClient = prisma,
) {
  const scope = { companyId: input.companyId, associationId: input.associationId };
  const reason = input.reason?.trim() ?? "";
  const correctingDocument = input.correctingDocument?.trim() ?? "";
  if (reason.length < 10) throw new ValidationError("Say why the mismatch is resolved (at least 10 characters)");
  if (!correctingDocument) throw new ValidationError("Name the correcting document");
  if (!input.resolvedById) throw new ValidationError("A resolution must be attributed to the user recording it");
  const mismatch = assertInAssociationScope(await db.assocReconciliation.findFirst({ where: { id: input.reconciliationId } }), scope, "Reconciliation");
  if (mismatch.status !== "MISMATCH") throw new ValidationError("Only a MISMATCH reconciliation is resolved");
  const matched = assertInAssociationScope(await db.assocReconciliation.findFirst({ where: { id: input.matchedReconciliationId } }), scope, "Reconciliation");
  if (matched.status !== "MATCHED") throw new ValidationError("The resolving reconciliation must be MATCHED");
  if (matched.createdAt.getTime() <= mismatch.createdAt.getTime() || matched.periodEnd.getTime() < mismatch.periodEnd.getTime()) {
    throw new ValidationError("The resolving reconciliation must be a later run, covering at least the mismatch's period end");
  }
  try {
    return await db.assocReconciliationResolution.create({
      data: {
        companyId: input.companyId,
        associationId: input.associationId,
        reconciliationId: mismatch.id,
        matchedReconciliationId: matched.id,
        reason,
        correctingDocument,
        resolvedById: input.resolvedById,
      },
    });
  } catch (err) {
    if ((err as { code?: string }).code === "P2002") throw new ConflictError("This mismatch is already resolved");
    throw err;
  }
}
// ----- end brief 9 AS -----
