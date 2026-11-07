import type { AssocReconciliation, Prisma, PrismaClient } from "@prisma/client";
import prisma from "@/lib/prisma";
import { toCents } from "@/services/books/journal-rules";
import { POSTING_FAILURE_OPERATION, raisePostingFailure } from "@/services/books/posting-failure.service";
import { associationAccounts } from "./association-books";
import { ownerRegisterAsOf } from "./owner-balances";
import { reconcile, type ReconciliationResult } from "./reconciliation-rules";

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

/** The sides of the reconciliation (reads only). */
export async function reconciliationSides(
  db: Prisma.TransactionClient,
  input: { companyId: string; associationId: string; periodEnd: Date },
) {
  const { companyId, associationId, periodEnd } = input;
  const accounts = await associationAccounts(db, { companyId, associationId });

  // Books: every line of the association's Book, each in exact cents (never a float _sum).
  const lines = await db.journalLine.findMany({
    where: { companyId, bookRef: accounts.bookRef, date: { lte: periodEnd } },
    select: { ledgerAccountId: true, debit: true, credit: true },
  });
  const net = new Map<string, number>(); // debit - credit, in cents
  let bookNetMinor = 0;
  for (const l of lines) {
    const d = toCents(l.debit) - toCents(l.credit);
    net.set(l.ledgerAccountId, (net.get(l.ledgerAccountId) ?? 0) + d);
    bookNetMinor += d;
  }
  const dr = (id?: string) => (id ? (net.get(id) ?? 0) : 0);

  // Source documents: the owners' register.
  const [levies, payments] = await Promise.all([
    db.levy.findMany({
      where: { companyId, associationId },
      select: { id: true, personId: true, levyNumber: true, amountMinor: true, periodStart: true, dueDate: true },
    }),
    db.levyPayment.findMany({
      where: { companyId, associationId },
      select: { id: true, personId: true, amountMinor: true, receiptNumber: true, paidAt: true },
    }),
  ]);
  const allocations = payments.length
    ? await db.levyAllocation.findMany({
        where: { companyId, levyPaymentId: { in: payments.map((p) => p.id) } },
        select: { id: true, levyPaymentId: true, levyId: true, amountMinor: true, sequence: true },
      })
    : [];
  const register = ownerRegisterAsOf(levies, payments, allocations, periodEnd);

  return {
    accounts,
    register,
    sides: {
      bankMinor: dr(accounts.bankAccountId),
      fundMinor: -dr(accounts.fundId),
      arrearsMinor: register.totals.arrearsMinor,
      ownerCreditMinor: register.totals.creditMinor,
      booksReceivableMinor: dr(accounts.leviesReceivableId),
      booksOwnerCreditMinor: -dr(accounts.ownerCreditId),
      bookNetMinor,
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
