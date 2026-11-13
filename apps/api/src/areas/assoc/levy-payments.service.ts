import type { LevyAllocation, LevyPayment, Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { applyOldestFirst, isOverpaymentRefused, overAppliedNoExemption, APPLICATION_ORDER } from "@/utils/payment-application";
import { assertBooksOpenFor, postJournalEntry, reverseJournalEntry, type PostJournalEntryInput } from "@/services/books/books.service";
import { associationAccounts } from "./association-books";
import { nextDocumentNumber } from "@/services/books/document-numbering";
import { POSTING_FAILURE_OPERATION, raisePostingFailure } from "@/services/books/posting-failure.service";
import { postCashAndBank, withCashAndBankTransaction, type TransactionRunner } from "@/services/financial/cash-and-bank-posting.service";
import { CASH_AND_BANK_REFERENCE, planPaymentEntries, planPaymentReversalEntries } from "@/services/financial/cash-and-bank-rules";
import { LEVY_JOURNAL_SOURCE, planLevyPaymentJournal } from "./levy-posting-plans";
import { assertInAssociationScope, recordNotInScope } from "./record-scope";

/**
 * Levy payments (brief 8, section D). A levy payment is a payment: it reuses
 * PM's receipt counter (through section C's lifted `nextDocumentNumber`), the
 * Cash & Bank posting (`postCashAndBank`), the books posting service
 * (`postJournalEntry` / `reverseJournalEntry`), the PostingFailure alarm and
 * the lifted M1 / C5 rules (`src/utils/payment-application.ts`). The only new
 * thing is what it is applied to: an owner's open levies in one association,
 * OLDEST DUE FIRST (`APPLICATION_ORDER`), each step stored as a LevyAllocation
 * with its `sequence`, so the owner's statement shows the order.
 *
 * Money is integer minor units (ADR-010). Nothing is ever deleted: a
 * correction cancels the payment by a Reversal (cash and journal), keeps it and
 * its allocations listed, and may record a replacement in the same transaction.
 */

type Db = Prisma.TransactionClient;

/**
 * Amendment A7: the posting goes into the association's Book because its lines'
 * Ledger Accounts are the association's (E's `writeEntry` stamps the Book from
 * them). On this branch alone, without E's books change, they are in the
 * Company's Book (stated in the report).
 */

/** Amendment A6: RECEIPT is PM's; the period key is `<associationId>:<year>`, so each association numbers its own. */
export const LEVY_RECEIPT_KIND = "ASSOC_RECEIPT";
export const formatLevyReceiptNumber = (year4: string, seq: number) => `LRC-${year4}-${String(seq).padStart(5, "0")}`;

/**
 * PM's tolerance (0.02) absorbs Float noise on 2-decimal amounts only. Levy
 * money is integer minor units, so there is no noise to absorb and the M1 and
 * C5 checks compare exactly (RUN-DECISION in the section D report).
 */
export const LEVY_TOLERANCE_MINOR = 0;

/** A rule the user broke: the controller answers with `status`. */
export class LevyPaymentError extends Error {
  constructor(message: string, readonly status = 400, readonly code?: string) {
    super(message);
    this.name = "LevyPaymentError";
  }
}

const money = (minor: number) => (minor / 100).toFixed(2);

export type RecordLevyPaymentInput = {
  companyId: string;
  associationId: string;
  personId: string;
  amountMinor: number;
  paidAt: Date;
  /** The Cash & Bank Account it landed in; defaults to the association's own. */
  accountId?: string | null;
  paymentMethodId?: string | null;
  /** Only these levies (still oldest first among them). Default: every open levy of the owner. */
  levyIds?: string[] | null;
  /** Set when a gateway already took the money (M1: only then may it exceed what is owed). */
  gatewayReference?: string | null;
  notes?: string | null;
  recordedById?: string | null;
  replacesLevyPaymentId?: string | null;
  now?: Date;
  /**
   * brief 9 AS (A2 E-6): the earliest instant the payment may count in the books. A correction's
   * replacement passes the cancellation's instant, so a back-dated replacement is posted no earlier
   * than the reversal of the payment it replaces (the receipt keeps its own `paidAt`).
   */
  notBefore?: Date | null;
};

export type RecordedLevyPayment = {
  payment: LevyPayment;
  allocations: LevyAllocation[];
  fit: "PART" | "EXACT" | "OVER";
  owedBeforeMinor: number;
  created: boolean;
};

/** What each levy has been paid, counting only payments that are not cancelled. */
export async function paidByLevy(db: Db, companyId: string, levyIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>(levyIds.map((id) => [id, 0]));
  if (!levyIds.length) return out;
  const rows = await db.levyAllocation.findMany({ where: { companyId, levyId: { in: levyIds } } });
  if (!rows.length) return out;
  const live = new Set(
    (
      await db.levyPayment.findMany({
        where: { companyId, id: { in: [...new Set(rows.map((r) => r.levyPaymentId))] }, status: "PAID" },
        select: { id: true },
      })
    ).map((p) => p.id),
  );
  for (const r of rows) if (live.has(r.levyPaymentId)) out.set(r.levyId, (out.get(r.levyId) ?? 0) + r.amountMinor);
  return out;
}

/** The owner's levies in the association with what each still owes. */
export async function ownerLevyBalances(
  db: Db,
  input: { companyId: string; associationId: string; personId?: string; levyIds?: string[] | null },
) {
  const levies = await db.levy.findMany({
    where: {
      companyId: input.companyId,
      associationId: input.associationId,
      ...(input.personId ? { personId: input.personId } : {}),
      ...(input.levyIds?.length ? { id: { in: input.levyIds } } : {}),
    },
  });
  const paid = await paidByLevy(db, input.companyId, levies.map((l) => l.id));
  return levies.map((levy) => {
    const paidMinor = paid.get(levy.id) ?? 0;
    return { levy, paidMinor, remainingMinor: levy.amountMinor - paidMinor };
  });
}

/** C5, inside the transaction and with nothing exempt: no levy may be paid more than it charged. */
async function assertNoLevyOverApplied(db: Db, companyId: string, levyIds: string[]) {
  if (!levyIds.length) return;
  const levies = await db.levy.findMany({ where: { companyId, id: { in: levyIds } } });
  const paid = await paidByLevy(db, companyId, levyIds);
  const over = overAppliedNoExemption(
    levies.map((l) => ({ key: l.levyNumber, billed: l.amountMinor, paid: paid.get(l.id) ?? 0 })),
    LEVY_TOLERANCE_MINOR,
  );
  if (over.length) {
    const o = over[0];
    throw new LevyPaymentError(`This would pay ${money(o.paid)} on levy ${o.key}, which charged only ${money(o.billed)}.`, 409, "LEVY_OVER_APPLIED");
  }
}

async function levyReceiptFloor(db: Db, companyId: string, associationId: string, year4: string): Promise<number> {
  const prefix = `LRC-${year4}-`;
  const rows = await db.levyPayment.findMany({
    where: { companyId, associationId, receiptNumber: { startsWith: prefix } },
    select: { receiptNumber: true },
  });
  let max = 0;
  for (const r of rows) {
    const tail = r.receiptNumber.slice(prefix.length);
    if (/^\d+$/.test(tail) && Number(tail) > max) max = Number(tail);
  }
  return max;
}

/**
 * Record a levy payment inside the caller's transaction (run it through
 * `withCashAndBankTransaction`): the payment, its allocations oldest due first,
 * the money into the association's Cash & Bank Account, and the journal
 * Dr Cash & Bank / Cr Levies Receivable (+ Cr Owner Credit for any excess).
 */
export async function recordLevyPayment(tx: Db, input: RecordLevyPaymentInput): Promise<RecordedLevyPayment> {
  const { companyId, associationId, personId } = input;
  if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new LevyPaymentError("The amount must be a whole number of minor units, more than zero");
  }
  const association = await tx.association.findFirst({ where: { id: associationId, companyId, isDeleted: false } });
  if (!association) throw new LevyPaymentError("Association not found", 404);
  // brief 9 AS, layer 4 (record scope): the payer is a Person of this Company.
  const payer = await tx.person.findFirst({ where: { id: personId, companyId }, select: { id: true, isCompanySelf: true } });
  if (!payer) {
    throw recordNotInScope(); // the Owner is not a Person of this Company
  }
  // brief 16 P3-A (ledger review F3): the Company's own Person owns no Unit and is levied nothing, so
  // it pays no levy. Refused before anything is written.
  if (payer.isCompanySelf === true) throw new LevyPaymentError("The company itself cannot pay a levy", 400, "PAYER_IS_COMPANY");

  const gatewayReference = input.gatewayReference?.trim() || null;
  if (gatewayReference) {
    // M1's rule for levies: at most one payment per gateway transaction.
    const existing = await tx.levyPayment.findFirst({ where: { companyId, gatewayReference } });
    if (existing) {
      const allocations = await tx.levyAllocation.findMany({ where: { levyPaymentId: existing.id }, orderBy: { sequence: "asc" } });
      return { payment: existing, allocations, fit: existing.overpaymentMinor > 0 ? "OVER" : "PART", owedBeforeMinor: 0, created: false };
    }
  }

  // Ledger review D-2: E's caller reads the Association and moves its bank into the association's Book.
  const accounts = await associationAccounts(tx, { companyId, associationId });
  // Ledger review D-1: no home account, no levy; and never any other account (never the Company's bank).
  const home = accounts.moneyAccountId ?? null;
  if (!home || !accounts.bankAccountId) throw new LevyPaymentError("This association has no Cash & Bank Account to receive levies");
  const accountId = input.accountId?.trim() || home;
  if (accountId !== home) {
    throw new LevyPaymentError("A levy payment goes into the association's own Cash & Bank Account");
  }
  const bankLedgerAccountId = accounts.bankAccountId;
  if (input.paymentMethodId) {
    const method = await tx.paymentMethod.findFirst({ where: { id: input.paymentMethodId, companyId, isDeleted: false, isActive: true } });
    if (!method) throw new LevyPaymentError("Payment method not found");
  }
  await assertBooksOpenFor(tx, companyId, input.paidAt, "The payment date");

  const balances = await ownerLevyBalances(tx, { companyId, associationId, personId, levyIds: input.levyIds });
  if (input.levyIds?.length) {
    const found = new Set(balances.map((b) => b.levy.id));
    if (input.levyIds.some((id) => !found.has(id))) throw new LevyPaymentError("Levy not found for this owner", 404);
    const settled = balances.find((b) => b.remainingMinor <= 0);
    if (settled) throw new LevyPaymentError(`Cannot record payment on a fully paid levy (${settled.levy.levyNumber})`);
  }

  const applied = applyOldestFirst(
    input.amountMinor,
    balances.map((b) => ({ key: b.levy.id, owedMinor: Math.max(0, b.remainingMinor), dueDate: b.levy.dueDate, periodStart: b.levy.periodStart })),
  );
  // M1, unchanged: only money already taken (a gateway payment being recorded) may exceed what is owed.
  if (isOverpaymentRefused({ amount: input.amountMinor, owed: applied.owedMinor, tolerance: LEVY_TOLERANCE_MINOR, moneyAlreadyTaken: !!gatewayReference })) {
    throw new LevyPaymentError(`Payment exceeds what the levies still owe (${money(applied.owedMinor)})`);
  }

  // brief 9 AS (A1 C-8): the receipt year is the UTC year, as the levy number's is.
  const year4 = String((input.now ?? new Date()).getUTCFullYear());
  const receiptNumber = await nextDocumentNumber(tx, {
    companyId,
    kind: LEVY_RECEIPT_KIND,
    period: `${associationId}:${year4}`,
    floor: () => levyReceiptFloor(prisma as unknown as Db, companyId, associationId, year4),
    format: (seq) => formatLevyReceiptNumber(year4, seq),
    isTaken: async (candidate) => !!(await tx.levyPayment.findFirst({ where: { companyId, associationId, receiptNumber: candidate }, select: { id: true } })),
  });

  const payment = await tx.levyPayment.create({
    data: {
      companyId,
      associationId,
      personId,
      amountMinor: input.amountMinor,
      appliedMinor: applied.appliedMinor,
      overpaymentMinor: applied.overpaymentMinor,
      receiptNumber,
      paidAt: input.paidAt,
      accountId,
      paymentMethodId: input.paymentMethodId ?? null,
      gatewayReference,
      applicationOrder: APPLICATION_ORDER,
      status: "PAID",
      notes: input.notes ?? null,
      recordedById: input.recordedById ?? null,
      replacesLevyPaymentId: input.replacesLevyPaymentId ?? null,
    },
  });
  const allocations: LevyAllocation[] = [];
  for (const a of applied.allocations) {
    allocations.push(
      await tx.levyAllocation.create({
        data: { companyId, levyPaymentId: payment.id, levyId: a.key, amountMinor: a.amountMinor, sequence: a.sequence },
      }),
    );
  }

  await postCashAndBank(tx, {
    companyId,
    entries: planPaymentEntries({ accountId, amount: input.amountMinor / 100 }),
    description: `Levy payment ${receiptNumber}`,
    referenceType: CASH_AND_BANK_REFERENCE.LEVY_PAYMENT,
    referenceId: payment.id,
    requireActive: true,
  });
  const lines = planLevyPaymentJournal({
    amountMinor: input.amountMinor,
    appliedMinor: applied.appliedMinor,
    overpaymentMinor: applied.overpaymentMinor,
    bankLedgerAccountId,
    leviesReceivableId: accounts.leviesReceivableId,
    ownerCreditId: accounts.ownerCreditId,
    memo: `Levy payment ${receiptNumber}`,
    fundRef: accounts.fundRef, // brief 9 AS (A1 C-6)
  });
  if (lines) {
    // E stamps the Book from the lines' Ledger Accounts (and refuses mixed Books).
    // brief 9 AS (A2 E-6): never before the reversal of the payment this one replaces.
    const bookedAt = input.notBefore && input.notBefore.getTime() > input.paidAt.getTime() ? input.notBefore : input.paidAt;
    const entry: PostJournalEntryInput = {
      companyId,
      date: bookedAt,
      source: { type: LEVY_JOURNAL_SOURCE.LEVY_PAYMENT, id: payment.id },
      memo: `Levy payment ${receiptNumber}`,
      lines,
      createdById: input.recordedById,
    };
    await postJournalEntry(tx, entry);
  }

  // Checked here, after the writes, so a second submit that raced this one sees it (as assertNotOverpaid).
  await assertNoLevyOverApplied(tx, companyId, applied.allocations.map((a) => a.key));
  return { payment, allocations, fit: applied.fit, owedBeforeMinor: applied.owedMinor, created: true };
}

export type CancelLevyPaymentInput = {
  companyId: string;
  /** brief 9 AS, layer 4 (record scope): the association the request names; the payment must be in it. */
  associationId: string;
  levyPaymentId: string;
  reason: string;
  cancelledById?: string | null;
  now?: Date;
};

/**
 * Cancel a levy payment by a Reversal, inside the caller's transaction. It is
 * never erased: it stays listed as CANCELLED with the reason, its allocations
 * stay (they no longer count), its money leaves the Cash & Bank Account and its
 * journal entry is reversed. A gateway payment is refused, as PM refuses one.
 */
export async function cancelLevyPayment(tx: Db, input: CancelLevyPaymentInput): Promise<LevyPayment> {
  const reason = input.reason?.trim();
  if (!reason) throw new LevyPaymentError("Give a reason for cancelling this payment", 400, "REASON_REQUIRED");
  const payment = assertInAssociationScope(
    await tx.levyPayment.findFirst({ where: { id: input.levyPaymentId, companyId: input.companyId } }),
    { companyId: input.companyId, associationId: input.associationId },
    "Levy payment",
  );
  if (payment.status === "CANCELLED") throw new LevyPaymentError("This levy payment is already cancelled", 409, "ALREADY_CANCELLED");
  if (payment.gatewayReference) {
    throw new LevyPaymentError(
      "WaafiPay gateway payments cannot be cancelled. Use Refund WaafiPay instead so the gateway and ledger stay in sync.",
      409,
      "GATEWAY_PAYMENT_USE_REFUND",
    );
  }
  await assertBooksOpenFor(tx, input.companyId, payment.paidAt, "This Payment");
  const now = input.now ?? new Date();
  // Conditional on PAID, so two cancels can never both reverse it.
  const updated = await tx.levyPayment.updateMany({
    where: { id: payment.id, companyId: input.companyId, status: "PAID" },
    data: { status: "CANCELLED", cancelledAt: now, cancelReason: reason, cancelledById: input.cancelledById ?? null },
  });
  if (updated.count !== 1) throw new LevyPaymentError("This levy payment is already cancelled", 409, "ALREADY_CANCELLED");

  // brief 9 AS (R6-D-1 addition): every levy this payment had paid is marked reopened, with the date,
  // in the same transaction. Its allocations stay (they no longer count); nothing is re-applied.
  const allocations = await tx.levyAllocation.findMany({ where: { companyId: input.companyId, levyPaymentId: payment.id }, orderBy: { sequence: "asc" } });
  for (const a of allocations) {
    await tx.levyReopening.create({
      data: {
        companyId: input.companyId,
        associationId: payment.associationId,
        levyId: a.levyId,
        levyPaymentId: payment.id,
        receiptNumber: payment.receiptNumber,
        amountMinor: a.amountMinor,
        reopenedAt: now,
        reason,
      },
    });
  }

  await postCashAndBank(tx, {
    companyId: input.companyId,
    entries: planPaymentReversalEntries({ accountId: payment.accountId, amount: payment.amountMinor / 100 }),
    description: `Levy payment cancelled ${payment.receiptNumber}`,
    referenceType: CASH_AND_BANK_REFERENCE.LEVY_PAYMENT_CANCEL,
    referenceId: payment.id,
  });
  await reverseJournalEntry(tx, {
    companyId: input.companyId,
    source: { type: LEVY_JOURNAL_SOURCE.LEVY_PAYMENT, id: payment.id },
    reason,
    createdById: input.cancelledById,
    now,
  });
  return (await tx.levyPayment.findFirst({ where: { id: payment.id } }))!;
}

/**
 * A correction: cancel the payment by a Reversal and, optionally, record the
 * right one in its place, in one transaction. The replacement is applied
 * oldest due first again, so it may land on different levies.
 */
export async function correctLevyPayment(
  tx: Db,
  input: CancelLevyPaymentInput & {
    replacement?: Pick<RecordLevyPaymentInput, "amountMinor" | "paidAt" | "accountId" | "paymentMethodId" | "levyIds" | "notes"> | null;
  },
) {
  const cancelled = await cancelLevyPayment(tx, input);
  const replacement = input.replacement
    ? await recordLevyPayment(tx, {
        ...input.replacement,
        companyId: input.companyId,
        associationId: cancelled.associationId,
        personId: cancelled.personId,
        recordedById: input.cancelledById,
        replacesLevyPaymentId: cancelled.id,
        now: input.now,
        notBefore: cancelled.cancelledAt,
      })
    : null;
  return { cancelled, replacement };
}

// ------------------------------------------------------------- runners

type RunOptions = { client?: TransactionRunner };

export function recordLevyPaymentNow(input: RecordLevyPaymentInput, options: RunOptions = {}) {
  return withCashAndBankTransaction((tx) => recordLevyPayment(tx, input), options);
}

export function correctLevyPaymentNow(input: Parameters<typeof correctLevyPayment>[1], options: RunOptions = {}) {
  return withCashAndBankTransaction((tx) => correctLevyPayment(tx, input), options);
}

const WAAFI_OVERPAYMENT_TAG = "[WAAFI_OVERPAYMENT]";
/**
 * Ledger review D-3: a levy alarm row is told apart from a rent one by a field,
 * not only by its text. sourceId is the gateway reference. A levy has no
 * WaafiPayTransaction and nothing retries it, so its rows never promise a retry.
 */
export const LEVY_GATEWAY_SOURCE_TYPE = "LEVY_GATEWAY_PAYMENT";

/**
 * THE GATEWAY INTERFACE (not wired tonight; see the section D report). What a
 * WaafiPay levy flow calls once the provider has approved, so the money is
 * already taken. It writes the same PostingFailure rows a WaafiPay rent payment
 * writes: WAAFI_APPROVED_NOT_RECORDED (FINALIZE_FAILED) when the payment and its
 * posting could not be saved, and WAAFI_OVERPAYMENT (OVERPAYMENT) when more
 * was taken than the levies owed. The excess is Owner Credit, a liability.
 */
export async function recordGatewayLevyPayment(
  input: RecordLevyPaymentInput & { gatewayReference: string },
  options: RunOptions & { alarmDb?: Parameters<typeof raisePostingFailure>[0]["db"] } = {},
): Promise<RecordedLevyPayment> {
  let outcome: RecordedLevyPayment;
  try {
    outcome = await recordLevyPaymentNow(input, options);
  } catch (err) {
    await raisePostingFailure({
      companyId: input.companyId,
      operation: POSTING_FAILURE_OPERATION.WAAFI_APPROVED_NOT_RECORDED,
      sourceType: LEVY_GATEWAY_SOURCE_TYPE,
      sourceId: input.gatewayReference,
      error: Object.assign(
        new Error(
          `WaafiPay took ${money(input.amountMinor)} for a levy payment that could not be recorded: ${err instanceof Error ? err.message : String(err)}. ` +
            `Nothing retries a levy payment: reconcile it with the provider by this gateway reference and, once the cause is fixed, record it by hand.`,
        ),
        { name: "FINALIZE_FAILED" },
      ),
      db: options.alarmDb,
    });
    throw err;
  }
  if (outcome.created && outcome.payment.overpaymentMinor > 0) {
    const p = outcome.payment;
    logger.error(`${WAAFI_OVERPAYMENT_TAG} ${input.gatewayReference}: ${money(p.amountMinor)} taken for levy payment ${p.receiptNumber}, whose levies owed ${money(outcome.owedBeforeMinor)}`);
    await raisePostingFailure({
      companyId: input.companyId,
      operation: POSTING_FAILURE_OPERATION.WAAFI_OVERPAYMENT,
      sourceType: LEVY_GATEWAY_SOURCE_TYPE,
      sourceId: input.gatewayReference,
      error: Object.assign(
        new Error(
          `WaafiPay took ${money(p.amountMinor)} for levy payment ${p.receiptNumber}, whose levies owed ${money(outcome.owedBeforeMinor)}. ` +
            `The payment was recorded with the excess ${money(p.overpaymentMinor)} held as Owner Credit (a liability). ` +
            `Settle the excess outside the system or hold it as credit; do not use the in-system WaafiPay refund until Phase 1.`,
        ),
        { name: "OVERPAYMENT" },
      ),
      db: options.alarmDb,
    });
  }
  return outcome;
}

// ---------------------------------------------------------------- reads

/** Levy payments with their allocations in application order (newest payment first). */
export async function listLevyPayments(
  db: Db,
  input: { companyId: string; associationId?: string; personId?: string; includeCancelled?: boolean },
) {
  const payments = await db.levyPayment.findMany({
    where: {
      companyId: input.companyId,
      ...(input.associationId ? { associationId: input.associationId } : {}),
      ...(input.personId ? { personId: input.personId } : {}),
      ...(input.includeCancelled === false ? { status: "PAID" as const } : {}),
    },
    orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
  });
  const allocations = payments.length
    ? await db.levyAllocation.findMany({ where: { companyId: input.companyId, levyPaymentId: { in: payments.map((p) => p.id) } } })
    : [];
  const levies = allocations.length
    ? await db.levy.findMany({ where: { companyId: input.companyId, id: { in: [...new Set(allocations.map((a) => a.levyId))] } } })
    : [];
  const levyById = new Map(levies.map((l) => [l.id, l]));
  return payments.map((p) => ({
    ...p,
    allocations: allocations
      .filter((a) => a.levyPaymentId === p.id)
      .sort((a, b) => a.sequence - b.sequence)
      .map((a) => {
        const levy = levyById.get(a.levyId);
        return { ...a, levyNumber: levy?.levyNumber ?? null, dueDate: levy?.dueDate ?? null, periodStart: levy?.periodStart ?? null };
      }),
  }));
}
