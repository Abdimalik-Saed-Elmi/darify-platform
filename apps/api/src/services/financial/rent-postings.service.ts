import { companyTimeZone } from "@/areas/platform/company-time-zone";
import type { Prisma } from "@prisma/client";
import logger from "@/utils/logger";
import {
  postCashAndBank,
  withCashAndBankTransaction,
} from "@/services/financial/cash-and-bank-posting.service";
import {
  CASH_AND_BANK_REFERENCE,
  planPaymentReversalEntries,
  type CashAndBankEntry,
} from "@/services/financial/cash-and-bank-rules";
import { invoiceChargeAmounts, overpaidCharges, type ChargeAmounts } from "@/services/financial/charges";
import { invoiceRentPeriods } from "@/services/financial/rent-periods";
import { recomputeInvoiceTotals } from "@/services/financial/invoice.service";
import { findActiveUnitOwnerId } from "@/services/owner-charge.service";
import {
  collectionOf,
  postOwnerLedgerEntry,
  postOwnerRentCollection,
  reverseOwnerRentCollection,
} from "@/services/owner-ledger.service";
import {
  assertBooksOpenFor,
  businessDay,
  ensureSystemLedgerAccount,
  findActiveJournalEntry,
  postJournalEntry,
  reverseJournalEntry,
  syncJournalEntry,
} from "@/services/books/books.service";
import { JournalRuleError } from "@/services/books/journal-rules";
import { assertPaymentUtilityShareUnpaid } from "@/services/supplier/supplier-bill.service";
import { dayOwnerAcrossHandover, handoverAfterDay } from "@/areas/core/ownership-handover";
import { invoiceSupplierSharesFor, paymentSupplierCollectionsFor } from "./supplier-utility.service";
import { JOURNAL_SOURCE } from "@/services/books/posting-plans";
import { ensureHoldingDepositAccount } from "@/services/books/holding-deposit-accounts";
import { POSTING_FAILURE_OPERATION, raisePostingFailure } from "@/services/books/posting-failure.service";
import {
  planDepositSettlementJournal,
  planInvoiceJournal,
  planPaymentJournal,
  planRefundKeptJournal,
  planSecurityDepositRefundJournal,
  type InvoiceRentSide,
} from "@/services/books/rent-posting-plans";

/**
 * Rent money into the books (ticket 12): Invoices, Payments (with the Owner
 * side of rent), refunds and cancellations, Security Deposit settlement and
 * refund. Every function runs inside the caller's `withCashAndBankTransaction`,
 * so the record, its Cash & Bank movement, the Owner Ledger and the Journal
 * Entry commit together or not at all.
 */

type Db = Prisma.TransactionClient;

/** referenceType of Owner Ledger rows posted for a Payment's rent share. */
export const PAYMENT_OWNER_LEDGER_REFERENCE = "FINANCIAL_PAYMENT";

/**
 * referenceType of the Owner Ledger rows for what a PARTLY REFUNDED Payment kept (the owner,
 * 18 November 2026, 10:00: "the owner is owed the 700, less the fee on it"). Its own type, so the
 * kept collection is told apart from the original one it follows - and so the catch-up can read it.
 */
export const PAYMENT_REFUND_KEPT_OWNER_LEDGER_REFERENCE = "FINANCIAL_PAYMENT_REFUND_KEPT";

/** referenceType of the damage deduction posted at move-out (referenceId = Lease.id). */
export const DEPOSIT_SETTLEMENT_REFERENCE = "DEPOSIT_SETTLEMENT";

// ---------------------------------------------------------------- Invoice

/**
 * Where the Invoice's active Journal Entry put its rent: held for an Owner
 * (Uncollected Owner Rent) or Company income. Null when it has not posted
 * (before the Books Start Date, or no rent on it).
 */
export async function invoicePostedRentSide(
  db: Db,
  companyId: string,
  invoiceId: string,
): Promise<{ side: InvoiceRentSide; ownerId: string | null } | null> {
  const entry = await findActiveJournalEntry(db, companyId, { type: JOURNAL_SOURCE.INVOICE, id: invoiceId });
  if (!entry) return null;
  const [uncollected, rentIncome] = await Promise.all([
    ensureSystemLedgerAccount(db, companyId, "UNCOLLECTED_OWNER_RENT"),
    ensureSystemLedgerAccount(db, companyId, "RENT_INCOME"),
  ]);
  const lines = await db.journalLine.findMany({ where: { journalEntryId: entry.id } });
  const owner = lines.find((l) => l.ledgerAccountId === uncollected.id && l.credit > 0);
  if (owner) return { side: "OWNER", ownerId: owner.ownerId ?? null };
  if (lines.some((l) => l.ledgerAccountId === rentIncome.id && l.credit > 0)) {
    return { side: "COMPANY", ownerId: null };
  }
  return null;
}

// ----- brief 9 B1 (ledger review I: D7, and D1's standing check) -----

/**
 * The Owner an Invoice's rent is held for when it is FIRST posted (issued, healed, or by the
 * catch-up). Today: the Unit's live Owner (known-bugs row 9, fixed in Phase 1). Brief 9 B1: when a
 * handover lies after the Invoice period's first business day, the period is the seller's
 * (ADR-046 M6-Q1, WHOLE_PERIOD under M6-Q3), so the Owner who held that day, read from core; if that
 * is not exactly one whole Ownership, posting is refused rather than guessed. With no handover in
 * between, the behaviour is today's exactly (the golden master has no handover).
 */
export async function invoiceOwnerForPosting(
  db: Db,
  companyId: string,
  invoice: { unitId: string; periodStartDate: Date; invoiceNumber?: string | null },
): Promise<string | null> {
  const tz = await companyTimeZone(db, companyId);
  const across = await dayOwnerAcrossHandover(db, { companyId, unitId: invoice.unitId, day: businessDay(invoice.periodStartDate, tz) });
  if (!across) return findActiveUnitOwnerId(db, companyId, invoice.unitId);
  if (!across.ownerId) {
    throw new JournalRuleError(
      `Invoice ${invoice.invoiceNumber ?? ""} is for a period before the Unit was sold (handover on ${across.handover.transferDate.slice(0, 10)}), and no single Owner held the Unit on its first day, so its rent cannot be posted to an Owner. Correct the Ownership dates first.`,
    );
  }
  return across.ownerId;
}

/**
 * D1's standing check, at the money: rent on an Invoice for a period before a handover, collected
 * after it, would be credited by postOwnerRentCollection to the live Owner (the buyer). It belongs
 * to the seller (M6-Q1), and crediting the seller from here would change pm's collection code, so it
 * is refused (the round 6 policy for late pre-transfer money paths: record a correction).
 */
export async function assertInvoiceRentGoesToLiveOwner(
  tx: Db,
  companyId: string,
  invoice: { unitId: string; periodStartDate: Date; invoiceNumber: string },
): Promise<void> {
  const tz = await companyTimeZone(tx, companyId);
  const across = await dayOwnerAcrossHandover(tx, { companyId, unitId: invoice.unitId, day: businessDay(invoice.periodStartDate, tz) });
  if (!across) return;
  if (across.ownerId && across.ownerId === (await findActiveUnitOwnerId(tx, companyId, invoice.unitId))) return;
  throw new JournalRuleError(
    `Rent on Invoice ${invoice.invoiceNumber} is for a period before the Unit was sold (handover on ${across.handover.transferDate.slice(0, 10)}): it belongs to the seller, and recorded now it would be credited to the new Owner. Record it as a correction.`,
  );
}

// ----- brief 11 S11 (round 7, R7-B1-1(c)) -----
/**
 * Whether the system would refuse to collect rent on this Invoice (assertInvoiceRentGoesToLiveOwner,
 * the same rule WaafiPay asks before calling the provider): a pre-handover period whose Owner is not
 * the live Owner. The tenant portal hides such an Invoice rather than listing it and answering 409
 * at "Pay" (round 7 R7-B1-1(c)); the refusal itself stays as built. An Invoice with no rent, no Unit
 * or no period is never refused on this ground, as at the money.
 */
export async function invoiceCollectionRefusedAfterHandover(
  db: Db,
  companyId: string,
  invoice: { unitId: string | null; periodStartDate: Date | null; invoiceNumber: string | null; rentAmount: number | null },
): Promise<boolean> {
  if (!invoice.unitId || !invoice.periodStartDate || !((invoice.rentAmount ?? 0) > 0)) return false;
  try {
    await assertInvoiceRentGoesToLiveOwner(db, companyId, { unitId: invoice.unitId, periodStartDate: invoice.periodStartDate, invoiceNumber: invoice.invoiceNumber ?? "" });
    return false;
  } catch (err) {
    if (err instanceof JournalRuleError) return true;
    throw err;
  }
}
// ----- end brief 11 S11 -----

// ----- end brief 9 B1 -----

/**
 * Bring an Invoice's Journal Entry in line with it: issued → posted per its
 * charges; edited → reversed and re-posted when its charges changed; cancelled
 * or deleted → reversed. Once posted, the Invoice keeps the side (Owner /
 * Company) it was issued on, even if the Unit's ownership changes later.
 */
export async function syncInvoiceBooks(
  db: Db,
  input: { companyId: string; invoiceId: string; createdById?: string | null; reason?: string | null; now?: Date },
): Promise<void> {
  const { companyId, invoiceId } = input;
  const invoice = await db.invoice.findFirst({ where: { id: invoiceId, companyId } });
  const live = invoice && !invoice.isDeleted && invoice.status !== "CANCELLED";
  if (!live) {
    await reverseJournalEntry(db, {
      companyId,
      source: { type: JOURNAL_SOURCE.INVOICE, id: invoiceId },
      reason: input.reason ?? (invoice?.status === "CANCELLED" ? "Invoice cancelled" : "Invoice deleted"),
      createdById: input.createdById,
      now: input.now,
    });
    return;
  }
  const posted = await invoicePostedRentSide(db, companyId, invoiceId);
  const ownerId = posted
    ? posted.ownerId
    : await invoiceOwnerForPosting(db, companyId, invoice);
  await syncJournalEntry(db, {
    companyId,
    date: invoice.invoiceDate,
    source: { type: JOURNAL_SOURCE.INVOICE, id: invoiceId },
    memo: `Invoice ${invoice.invoiceNumber}`,
    lines: planInvoiceJournal({
      charges: invoiceChargeAmounts(invoice),
      ownerId: posted?.side === "COMPANY" ? null : ownerId,
      unitId: invoice.unitId,
      buildingId: invoice.buildingId,
      supplierShares: await invoiceSupplierSharesFor(db, companyId, invoice),
    }),
    createdById: input.createdById,
    now: input.now,
  });
}

/**
 * `syncInvoiceBooks` in its own transaction, for the many paths that build an
 * Invoice in several steps (create, utility charges, bulk generation). Never
 * fails the caller: the entry is reconciled again on the Invoice's next change
 * or Payment. A failure raises the M4 alarm (tagged log + PostingFailure row).
 */
export async function syncInvoiceBooksNow(
  companyId: string,
  invoiceId: string,
  options: { createdById?: string | null; reason?: string | null } = {},
): Promise<void> {
  try {
    await withCashAndBankTransaction((tx) => syncInvoiceBooks(tx, { companyId, invoiceId, ...options }));
  } catch (err) {
    logger.error(`Invoice ${invoiceId} could not be posted to the books (will retry on its next change):`, err);
    await raisePostingFailure({
      companyId,
      operation: POSTING_FAILURE_OPERATION.INVOICE_SYNC,
      sourceType: JOURNAL_SOURCE.INVOICE,
      sourceId: invoiceId,
      error: err,
    });
  }
}

/**
 * Refuse a Payment on an Invoice that is cancelled (or deleted), in the Payment's own transaction: the
 * Invoice is read where the Payment is written. Every Payment path but the gateway's
 * passes here (recordPaymentInBooks). The words are the Payment screen's own.
 */
export async function assertInvoiceStillPayable(tx: Db, companyId: string, invoiceId: string): Promise<void> {
  const invoice = await tx.invoice.findFirst({ where: { id: invoiceId, companyId }, select: { status: true, isDeleted: true } });
  if (invoice && (invoice.status === "CANCELLED" || invoice.isDeleted)) {
    throw new JournalRuleError("Cannot record payment on cancelled or fully paid invoice");
  }
}

/** Refuse cancelling an Invoice that still has counted Payments (cancel them first). */
export async function assertInvoiceCancellable(db: Db, companyId: string, invoiceId: string): Promise<void> {
  const active = await db.financialPayment.count({
    where: { companyId, invoiceId, isDeleted: false, status: { not: "REFUNDED" } },
  });
  if (active > 0) {
    throw new JournalRuleError(
      "This Invoice has Payments. Cancel its Payments first, then cancel the Invoice.",
    );
  }
}

// ---------------------------------------------------------------- Payment

export type RecordedPayment = {
  id: string;
  amount: number;
  accountId: string;
  paidAt: Date;
  receiptNumber: string;
  invoiceId: string | null;
  unitId: string | null;
  fromSecurityDeposit?: boolean | null;
  /** Brief 15 C (R10-R4 (a)): a reservation's holding deposit transferred onto the Lease's deposit Invoice. */
  fromHoldingDeposit?: boolean | null;
  /** Set on a WaafiPay payment (its transaction's referenceId). */
  gatewayReference?: string | null;
};

// ----- brief 15 C -----
/**
 * The ids, among `paymentIds`, of Payments that are holding deposits transferred from a Reservation
 * (fromHoldingDeposit, R10-R4 (a)). The flag is hidden from whole-row reads (ADR-018 omit), so every
 * reader that re-posts or reverses Payments asks for it here, by a filter, rather than trusting a row.
 */
export async function holdingDepositPaymentIds(tx: Db, companyId: string, paymentIds: readonly string[]): Promise<Set<string>> {
  if (!paymentIds.length) return new Set();
  const rows = await tx.financialPayment.findMany({ where: { companyId, id: { in: [...paymentIds] }, fromHoldingDeposit: true }, select: { id: true } });
  return new Set(rows.map((r) => r.id));
}

/** The Holding Deposits Held Ledger Account a transferred Payment is debited to, or null for any other Payment. */
export async function holdingDepositAccountFor(tx: Db, companyId: string, fromHoldingDeposit: boolean | null | undefined): Promise<string | null> {
  return fromHoldingDeposit ? (await ensureHoldingDepositAccount(tx, { companyId })).holdingDepositsHeldId : null;
}

/** The Payment memo, naming where a non-cash Payment came from. */
export function paymentMemo(p: { receiptNumber: string | null; fromSecurityDeposit?: boolean | null; fromHoldingDeposit?: boolean | null }): string {
  return `Payment ${p.receiptNumber}${p.fromSecurityDeposit ? " (from Security Deposit)" : p.fromHoldingDeposit ? " (from Holding Deposit)" : ""}`;
}

/**
 * A transferred holding deposit is the Reservation's conversion, recorded once (R10-R4 (a)). Cancelling
 * it here would put the money back in Holding Deposits Held under a Reservation that is CONVERTED, and
 * its cash reversal would take money out of an Account it never came into. Refused; correcting a wrong
 * conversion needs its own reversing document, which is not built.
 */
export async function assertNotHoldingDepositTransfer(tx: Db, companyId: string, paymentId: string): Promise<void> {
  if ((await holdingDepositPaymentIds(tx, companyId, [paymentId])).size) {
    throw new JournalRuleError("This Payment is a reservation's holding deposit transferred to the lease; it cannot be cancelled or re-split here");
  }
}
// ----- end brief 15 C -----

/**
 * Everything a recorded Payment does besides its own row and cash (which the
 * caller writes in the same transaction): refresh its Invoice, credit the Owner
 * with the rent share (less fees) and post the Journal Entry. Refuses a Payment
 * dated before the Books Start Date.
 */
export async function recordPaymentInBooks(
  tx: Db,
  input: {
    companyId: string;
    payment: RecordedPayment;
    allocation: ChargeAmounts;
    recordedById?: string | null;
  },
) {
  const { companyId, payment, allocation } = input;
  await assertBooksOpenFor(tx, companyId, payment.paidAt, "The payment date");
  if (payment.invoiceId) {
    // Money a gateway has already taken is recorded whatever became of the Invoice; its caller raises the staff alarm.
    if (!payment.gatewayReference) await assertInvoiceStillPayable(tx, companyId, payment.invoiceId);
    await assertNotOverpaid(tx, companyId, payment.invoiceId, { allowRentOver: !!payment.gatewayReference });
  }

  const invoice = payment.invoiceId ? await recomputeInvoiceTotals(tx, payment.invoiceId) : null;
  if (invoice) {
    // Heal an Invoice whose entry did not post when it was issued.
    await syncInvoiceBooks(tx, { companyId, invoiceId: invoice.id, createdById: input.recordedById });
  }
  const unitId = payment.unitId ?? invoice?.unitId ?? null;
  // Brief 8 I, ledger review D3: rent with no Invoice, for a month the seller owned, must not be
  // credited to the buyer of a handed-over Unit (the lookup below takes the live Owner, known-bugs
  // row 9). Checked when a handover lies after the month (Brief 9 B1, N1 and N2).
  if (!payment.invoiceId && unitId && allocation.RENT > 0) await assertRentMonthAfterHandover(tx, { companyId, unitId, paymentId: payment.id });
  // Brief 9 B1 (D1's standing check): the same, for rent on an Invoice of a pre-handover period.
  if (invoice && allocation.RENT > 0) await assertInvoiceRentGoesToLiveOwner(tx, companyId, invoice);

  const owner =
    unitId && allocation.RENT > 0
      ? await postOwnerRentCollection(tx, {
          companyId,
          unitId,
          rentAmount: allocation.RENT,
          referenceType: PAYMENT_OWNER_LEDGER_REFERENCE,
          referenceId: payment.id,
          recordedById: input.recordedById,
          note: `Rent payment ${payment.receiptNumber}`,
          // Ruling K: the invoice's own RENT PERIODS, each with the rent it bills — not its span.
          // The bulk run puts back rent and the current month on one invoice, and judging the span
          // forfeited the fee on the months the company did manage (ledger review of ruling K).
          feePeriods: invoice ? invoiceRentPeriods(invoice).map((p) => ({ start: p.periodStart, end: p.periodEnd, amount: p.amount })) : null,
        })
      : null;

  const posted = invoice ? await invoicePostedRentSide(tx, companyId, invoice.id) : null;
  // An Invoice from before the Books Start Date never posted: its rent sits in
  // the Opening Balances on the side of the Unit's current ownership.
  const side: InvoiceRentSide = posted?.side ?? (owner ? "OWNER" : "COMPANY");

  const lines = planPaymentJournal({
    amount: payment.amount,
    accountId: payment.accountId,
    fromSecurityDeposit: payment.fromSecurityDeposit,
    holdingDepositAccountId: await holdingDepositAccountFor(tx, companyId, payment.fromHoldingDeposit),
    rentShare: allocation.RENT,
    invoiceRentSide: side,
    ownerCollection: owner,
    unitId,
    buildingId: invoice?.buildingId ?? null,
    supplierCollections: invoice
      ? await paymentSupplierCollectionsFor(tx, companyId, {
          invoice,
          paymentId: payment.id,
          paidAt: payment.paidAt,
          paidNow: allocation,
        })
      : [],
  });
  if (lines) {
    await postJournalEntry(tx, {
      companyId,
      date: payment.paidAt,
      source: { type: JOURNAL_SOURCE.PAYMENT, id: payment.id },
      memo: paymentMemo(payment),
      lines,
      createdById: input.recordedById,
    });
  }
  return { invoice, ownerCollection: owner };
}

const CHARGE_NAME: Record<string, string> = {
  RENT: "rent",
  SECURITY_DEPOSIT: "Security Deposit",
  WATER: "water",
  ELECTRICITY: "electricity",
  WASTE: "waste",
};

/**
 * Inside the Payment's transaction: the Invoice's payments (this one included)
 * may not pay any charge more than it billed — e.g. two payments both put on
 * the deposit. Checked here, not only before, so two submits of the same
 * payment cannot both pass (the second one's retry sees the first).
 */
export async function assertNotOverpaid(
  tx: Db,
  companyId: string,
  invoiceId: string,
  options: { allowRentOver?: boolean } = {},
): Promise<void> {
  const invoice = await tx.invoice.findFirst({ where: { id: invoiceId, companyId } });
  if (!invoice) return;
  const payments = (
    await tx.financialPayment.findMany({ where: { companyId, invoiceId, isDeleted: false, status: { not: "REFUNDED" } } })
  ).sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime() || a.createdAt.getTime() - b.createdAt.getTime());
  const over = overpaidCharges(invoiceChargeAmounts(invoice), payments, {
    // M1: only the gateway payment being recorded (money already taken) may put
    // its excess on rent. Before, ONE gateway payment on the Invoice exempted
    // every later payment on it, a duplicate WaafiPay payment included.
    allowRentOver: options.allowRentOver === true,
  });
  if (over.length) {
    const o = over[0];
    throw new JournalRuleError(
      `This would pay ${o.paid.toFixed(2)} of ${CHARGE_NAME[o.type]} on ${invoice.invoiceNumber}, which billed only ${o.billed.toFixed(2)}. ` +
        `Put the amount on the charges still owed (e.g. rent) instead.`,
    );
  }
}

export type CancellablePayment = RecordedPayment & {
  status: string;
  gatewayReference?: string | null;
};

/**
 * Cancel a Payment by a Reversal: it stays listed as Cancelled with the reason
 * (`listed: false` hides it, for an Invoice being deleted before the books
 * started), its money leaves the Cash & Bank Account, its rent share leaves the
 * Owner Ledger, its Journal Entry is reversed and its Invoice is refreshed.
 */
export async function cancelPaymentInBooks(
  tx: Db,
  input: {
    companyId: string;
    payment: CancellablePayment;
    reason: string;
    cancelledById?: string | null;
    listed?: boolean;
    skipInvoiceRecompute?: boolean;
    cashDescription?: string;
    now?: Date;
  },
) {
  const { companyId, payment } = input;
  const reason = input.reason.trim();
  if (!reason) throw new JournalRuleError("A reason is required to cancel a Payment");
  await assertNotHoldingDepositTransfer(tx, companyId, payment.id); // brief 15 C
  const alreadyRefunded = payment.status === "REFUNDED";
  if (!alreadyRefunded) await assertBooksOpenFor(tx, companyId, payment.paidAt, "This Payment");
  // Before the first write: a utility share already paid to its Supplier refuses the reversal (a refunded Payment's
  // entry is already reversed, so it has no share left to refuse on).
  await assertPaymentUtilityShareUnpaid(tx, { companyId, paymentId: payment.id });
  const now = input.now ?? new Date();

  const updated = await tx.financialPayment.updateMany({
    where: { id: payment.id, companyId, isDeleted: false },
    data: {
      isDeleted: true,
      ...(input.listed === false
        ? {}
        : { cancelledAt: now, cancelReason: reason, cancelledById: input.cancelledById ?? null }),
    },
  });
  if (updated.count === 0) throw new JournalRuleError("This Payment is already cancelled");

  // A refunded Payment was already reversed; a deposit applied to rent never moved cash.
  await postCashAndBank(tx, {
    companyId,
    entries: planPaymentReversalEntries({ ...payment, alreadyRefunded }),
    description: input.cashDescription ?? `Payment cancelled ${payment.receiptNumber}`,
    referenceType: CASH_AND_BANK_REFERENCE.PAYMENT_DELETE,
    referenceId: payment.id,
  });
  /*
   * SCOPED TO THE PAYMENT'S OWN COLLECTION (the review of 18 November 2026).
   *
   * Unscoped, this matched the KEPT rows of a partly refunded Payment too - and since the reversal
   * below only reverses JOURNAL_SOURCE.PAYMENT, the kept entry stood while its Owner Ledger rows
   * vanished: the books owed the Owner 630 that the statement no longer showed, which is the exact
   * invariant `expectBooksAgree` asserts. Reachable by design: a gateway Payment may be cancelled
   * once it has been refunded.
   *
   * Leaving the kept pair alone is what cancelling a refunded Payment means. The kept cash is still
   * in the bank, so its entry must stand; the money it represents is still the Owner's, so its
   * collection must stand with it. Reversing the entry instead would need the kept cash put back,
   * and this path deliberately moves no cash for an already-refunded Payment.
   */
  await reverseOwnerRentCollection(tx, {
    companyId,
    referenceId: payment.id,
    referenceType: PAYMENT_OWNER_LEDGER_REFERENCE,
  });
  await reverseJournalEntry(tx, {
    companyId,
    source: { type: JOURNAL_SOURCE.PAYMENT, id: payment.id },
    reason,
    createdById: input.cancelledById,
    now,
  });
  const invoice =
    payment.invoiceId && !input.skipInvoiceRecompute
      ? await recomputeInvoiceTotals(tx, payment.invoiceId)
      : null;
  return { invoice };
}

/**
 * A refunded Payment (WaafiPay): marked REFUNDED, the refund leaves its Cash & Bank Account, its
 * rent share leaves the Owner Ledger, its Journal Entry is reversed — and what a partial refund
 * kept is the OWNER'S money, less the fee on it (the owner, 18 November 2026, 10:00). This comment
 * said "is Other Income" until that ruling; it is one of the places that stated the defect.
 */
export async function refundPaymentInBooks(
  tx: Db,
  input: {
    companyId: string;
    payment: CancellablePayment;
    refundAmount: number;
    notes: string;
    reason?: string | null;
    cashDescription: string;
    now?: Date;
  },
) {
  const { companyId, payment } = input;
  const now = input.now ?? new Date();
  /*
   * THE BOOKS MUST BE OPEN BEFORE THE CASH MOVES (17 November 2026, from the postJournalEntry audit).
   *
   * `cancelPaymentInBooks` forty lines above has always done this. This function did not: it set
   * REFUNDED and called `postCashAndBank` first, so refunding a Payment dated before the Books Start
   * Date took money out of a Cash & Bank account with no entry behind it and nothing refusing. The
   * same fault one route over, with the answer already written next door.
   *
   * THE DATE ASSERTED IS THE PAYMENT'S, AND THE REASON IS NOT THE ONE I FIRST WROTE. Everything this
   * function WRITES is dated today: the reversal takes max(now, original.date), the kept leg takes
   * now, and an AccountTransaction carries only createdAt. So this is not "the refund belongs to the
   * payment's period".
   *
   * `paidAt` is checked because it answers the question that decides whether this is safe: is the
   * original payment's cash already inside the Opening Balances, and is there an active entry to
   * reverse? If it is before the start, the original either never posted or was reversed when the
   * start moved - and then `reverseJournalEntry` finds nothing while `postCashAndBank` debits cash
   * today. That is the hole, and `paidAt` is what sees it coming.
   *
   * Today it is also sufficient on its own: the Books Start Date is the only date lock in the system
   * and can never be in the future, so asserting on `now` would be a no-op. IF A PERIOD LOCK IS EVER
   * ADDED (ADR-010 names one for Phase 1), this function must assert `now` as well, because `now` is
   * the date of everything it writes.
   */
  /*
   * TWO GUARDS THE SIBLING HAS AND THIS DID NOT (the review of 18 November 2026). Both are
   * route-guarded today - the refund entry points demand a gateway reference, and they refuse a
   * refund larger than the Payment - so this is the service refusing for itself rather than
   * trusting the two callers it happens to have.
   *
   * A refund larger than the Payment: the reversal would take out more cash than came in, and the
   * kept part goes negative, which nothing downstream can describe.
   */
  if (input.refundAmount > payment.amount + 0.005) {
    throw new JournalRuleError(
      `A refund of ${input.refundAmount.toFixed(2)} is more than the Payment of ${payment.amount.toFixed(2)}. Refund up to the amount paid, or cancel the Payment instead.`,
    );
  }
  /*
   * And a Payment whose money never arrived as cash - a Security Deposit applied to rent at
   * move-out, or a reservation's holding deposit transferred to the Lease. Refunding it debits a
   * Cash & Bank Account for money that account never received. `cancelPaymentInBooks` refuses the
   * holding-deposit case already (`assertNotHoldingDepositTransfer`); this refuses both.
   *
   * THE HOLDING-DEPOSIT FLAG IS ASKED FOR, NOT READ OFF THE ROW. It is in the global omit config
   * (prisma-client-options.ts), so `payment.fromHoldingDeposit` is `undefined` on every whole-row
   * read - my first version of this guard tested it and could never have fired. That is what
   * `holdingDepositPaymentIds` is for, and its own comment says so twelve lines above this one.
   */
  const fromHolding = (await holdingDepositPaymentIds(tx, companyId, [payment.id])).has(payment.id);
  if (payment.fromSecurityDeposit || fromHolding) {
    throw new JournalRuleError(
      "This Payment came from a deposit rather than from the Tenant's own money, so it cannot be refunded as cash. Settle it on the Lease instead.",
    );
  }
  await assertBooksOpenFor(tx, companyId, payment.paidAt, "This Payment");
  // Before the first write, as cancelling does: a utility share already paid to its Supplier refuses the refund.
  await assertPaymentUtilityShareUnpaid(tx, { companyId, paymentId: payment.id });
  /*
   * WHAT THE OWNER WAS CREDITED, READ BEFORE ANYTHING IS REVERSED (the owner, 18 November 2026,
   * 10:00). The reversal below soft-deletes these rows, so this is the last moment they can be read.
   */
  const collectedBefore = collectionOf(
    await tx.ownerLedgerTransaction.findMany({
      where: {
        companyId,
        referenceId: payment.id,
        referenceType: PAYMENT_OWNER_LEDGER_REFERENCE,
        type: { in: ["RENT_INCOME", "SERVICE_FEE", "OTHER_FEE"] },
        isDeleted: false,
      },
      select: { ownerId: true, type: true, amount: true },
    }),
  );
  // Refunded once: the condition is in the write, so of two refunds that both read it as paid, one records it.
  const marked = await tx.financialPayment.updateMany({
    where: { id: payment.id, status: { not: "REFUNDED" } },
    data: { status: "REFUNDED", notes: input.notes },
  });
  if (marked.count === 0) {
    const invoice = payment.invoiceId ? await tx.invoice.findUnique({ where: { id: payment.invoiceId } }) : null;
    return { invoice, alreadyRefunded: true };
  }
  await postCashAndBank(tx, {
    companyId,
    entries: planPaymentReversalEntries({ accountId: payment.accountId, amount: input.refundAmount }),
    description: input.cashDescription,
    referenceType: CASH_AND_BANK_REFERENCE.PAYMENT_REFUND,
    referenceId: payment.id,
  });
  // Scoped too: at this moment the kept rows do not exist yet, but the next reader of this function
  // should not have to know that to be safe.
  await reverseOwnerRentCollection(tx, {
    companyId,
    referenceId: payment.id,
    referenceType: PAYMENT_OWNER_LEDGER_REFERENCE,
  });
  const reversed = await reverseJournalEntry(tx, {
    companyId,
    source: { type: JOURNAL_SOURCE.PAYMENT, id: payment.id },
    reason: input.reason?.trim() || "Refunded",
    now,
  });
  /*
   * THE KEPT PART IS THE OWNER'S MONEY, LESS THE FEE (the owner, 18 November 2026, 10:00). Until
   * that ruling the whole of it was credited to Other Income, which overstated the Company's profit
   * and meant the Owner never saw money that was theirs.
   *
   * SCALED, NOT RECOMPUTED. `postOwnerRentCollection` would work the fee out again from the Unit's
   * terms, and under Ruling K the original collection may have taken NO fee, because the Property
   * Management role did not cover the Invoice's days. Recomputing could charge a fee the role test
   * had already refused; scaling the collection's own figures keeps whatever Ruling K decided, which
   * is what "the fee on it" has to mean.
   *
   * PROPORTIONALLY across what the Payment covered, because nothing records which charge was
   * refunded: on rent 800 plus water 200 with 300 refunded, the Owner's rent falls by 800 x 0.3.
   */
  const keptAmount = Math.round((payment.amount - input.refundAmount) * 100) / 100;
  const keptShare = payment.amount > 0 ? keptAmount / payment.amount : 0;
  const keptCollection =
    collectedBefore && keptAmount > 0
      ? {
          ownerId: collectedBefore.ownerId,
          /*
           * CLAMPED HERE, NOT ONLY IN THE PLAN. A stored split may exceed the Payment by up to 0.02
           * (resolveAllocation's tolerance), so the scaled rent can come out a cent above what was
           * kept. Clamping only inside the plan made the books use the clamped figure while these
           * Owner Ledger rows carried the unclamped one - and the two halves then disagreed by that
           * cent, which is what `expectInvariants` caught. One figure, used by both.
           */
          rent: Math.min(Math.round(collectedBefore.rent * keptShare * 100) / 100, keptAmount),
          fees: Math.round(collectedBefore.fees * keptShare * 100) / 100,
        }
      : null;
  /*
   * AND THE OWNER IS SHOWN IT. The books decide whose the money is; the Owner Ledger is what the
   * Owner actually sees, and "the owner never sees money that is theirs" is a statement about the
   * statement. The original collection is still soft-deleted by the reversal above - that is rule
   * 4's violation and un-record item 2, already designed - so this appends the kept collection after
   * it: the NET the Owner is owed is right today, and the HISTORY is right when item 2 lands.
   */
  if (keptCollection && keptCollection.rent > 0 && payment.unitId) {
    await postOwnerLedgerEntry(
      {
        companyId,
        ownerId: keptCollection.ownerId,
        unitId: payment.unitId,
        type: "RENT_INCOME",
        amount: keptCollection.rent,
        note: `Rent kept from partly refunded Payment ${payment.receiptNumber}`,
        referenceType: PAYMENT_REFUND_KEPT_OWNER_LEDGER_REFERENCE,
        referenceId: payment.id,
      },
      tx,
    );
    if (keptCollection.fees > 0) {
      await postOwnerLedgerEntry(
        {
          companyId,
          ownerId: keptCollection.ownerId,
          unitId: payment.unitId,
          type: "SERVICE_FEE",
          amount: keptCollection.fees,
          note: `Fee on rent kept from Payment ${payment.receiptNumber}`,
          referenceType: PAYMENT_REFUND_KEPT_OWNER_LEDGER_REFERENCE,
          referenceId: payment.id,
        },
        tx,
      );
    }
  }
  const kept = planRefundKeptJournal({
    accountId: payment.accountId,
    paymentAmount: payment.amount,
    refundAmount: input.refundAmount,
    ownerCollection: keptCollection,
    unitId: payment.unitId,
  });
  if (kept && reversed.status === "REVERSED") {
    await postJournalEntry(tx, {
      companyId,
      date: now,
      source: { type: JOURNAL_SOURCE.PAYMENT_REFUND_KEPT, id: payment.id },
      memo: `Kept from partly refunded Payment ${payment.receiptNumber}`,
      lines: kept,
    });
  }
  const invoice = payment.invoiceId ? await recomputeInvoiceTotals(tx, payment.invoiceId) : null;
  return { invoice };
}

// ------------------------------------------------------ Security Deposit

/**
 * Move-out deductions kept from the Security Deposit (once per Lease): the
 * damage deduction is credited to the Owner of the Unit (or kept by the
 * Company when it has none); cleaning and other deductions are the Company's.
 */
export async function postDepositSettlement(
  tx: Db,
  input: {
    companyId: string;
    leaseId: string;
    unitId: string;
    buildingId?: string | null;
    damages: number;
    retainedByCompany: number;
    date?: Date;
    recordedById?: string | null;
  },
): Promise<void> {
  const { companyId } = input;
  const settledAt = input.date ?? new Date();
  /*
   * REFUSED BEFORE ANYTHING IS WRITTEN (the review of this change, 18 November 2026).
   *
   * The entry is dated by the move-out date the user types. So a move-out typed before the Books
   * Start Date would post NOTHING - `postJournalEntry` returns SKIPPED, nobody reads it, and the
   * catch-up cannot take it either because it filters on the same date - while the Owner Ledger row
   * below credits the Owner anyway. The liability stays overstated and the Owner is owed money the
   * Book has never heard of. With the old `new Date()` the entry at least posted, so this was a
   * regression created by the fix for it.
   *
   * ABOVE the Owner Ledger write on purpose: a refusal after it would roll back inside the caller's
   * transaction today, but it would also be the same split this work exists to close, written again.
   */
  await assertBooksOpenFor(
    tx,
    companyId,
    settledAt,
    "These move-out deductions",
    "Change the move-out or termination date to one on or after it, or move the System Start Date on Accounting \u2192 System Start.",
  );
  /*
   * And not a date in the future. `terminationDate` is `z.coerce.date()` with no upper bound and
   * nothing downstream checks it - which did not matter while the entry was dated today. It matters
   * now, and worse here than for the refund: `reverseJournalEntry` dates a reversal
   * `max(requested, original.date)`, so an entry posted in 2099 can never be reversed onto a real
   * day. Nothing is edited or deleted in this system, so the typo would be permanent.
   */
  if (settledAt.getTime() > Date.now()) {
    throw new JournalRuleError(
      "Move-out deductions cannot be dated in the future. Change the move-out or termination date to today or earlier.",
    );
  }
  const damages = Math.round(Math.max(0, input.damages) * 100) / 100;
  let damagesOwnerId: string | null = null;
  if (damages > 0) {
    damagesOwnerId = await findActiveUnitOwnerId(tx, companyId, input.unitId);
    const already = await tx.ownerLedgerTransaction.findFirst({
      where: {
        companyId,
        referenceType: DEPOSIT_SETTLEMENT_REFERENCE,
        referenceId: input.leaseId,
        type: "DAMAGE_DEDUCTION",
        isDeleted: false,
      },
      select: { id: true, ownerId: true },
    });
    if (already) damagesOwnerId = already.ownerId;
    else if (damagesOwnerId) {
      await postOwnerLedgerEntry(
        {
          companyId,
          ownerId: damagesOwnerId,
          unitId: input.unitId,
          type: "DAMAGE_DEDUCTION",
          amount: damages,
          note: "Damage deducted from security deposit",
          referenceType: DEPOSIT_SETTLEMENT_REFERENCE,
          referenceId: input.leaseId,
          recordedById: input.recordedById,
        },
        tx,
      );
    }
  }
  const lines = planDepositSettlementJournal({
    damages,
    damagesOwnerId,
    retainedByCompany: input.retainedByCompany,
    unitId: input.unitId,
    buildingId: input.buildingId,
  });
  if (lines) {
    await postJournalEntry(tx, {
      companyId,
      date: settledAt,
      source: { type: JOURNAL_SOURCE.DEPOSIT_SETTLEMENT, id: input.leaseId },
      memo: "Security Deposit deductions at move-out",
      lines,
      createdById: input.recordedById,
    });
  }
}

/**
 * A SECURITY DEPOSIT REFUND: assert the books are open, move the cash, post the entry.
 *
 * The owner, 17 November 2026, 20:40, on this path: "cash leaves, no catch-up kind, and which side
 * of the line it falls on is decided by a date the user types." Two things were wrong, and both are
 * fixed here rather than twice over in the two Lease routes that call it:
 *
 *   - NOTHING ASSERTED THE BOOKS WERE OPEN. A refund dated before the Books Start Date took money
 *     out of a Cash & Bank Account with no Journal Entry behind it and nothing refusing.
 *   - THE TYPED DATE DECIDED NOTHING. The entry was dated `new Date()`, so `refundDate` - the date
 *     the user types, stored on the Lease - never reached the books.
 *
 * ON THE ORDER, HONESTLY. Asserting first reads like the WaafiPay refund fix, and it is not the
 * same thing. I planted the old order (the assertion below `postCashAndBank`) and every case stayed
 * green, because `withCashAndBankTransaction` is a REAL `$transaction`: a throw after the cash
 * write rolls the cash back. What made the WaafiPay case different is that the rail call had
 * already left the building and no rollback could reach it. So assert-first here is fail-fast and
 * protection against a future caller outside the transaction - it is NOT what makes this safe, and
 * the test says so instead of pretending the plant failed.
 *
 * `date` is the typed date. A Lease with none falls back to today, which is what the books used
 * before, so a refund with no typed date behaves exactly as it did.
 */
export async function refundSecurityDepositInBooks(
  tx: Db,
  input: {
    companyId: string;
    leaseId: string;
    entries: CashAndBankEntry[];
    unitId?: string | null;
    buildingId?: string | null;
    /** The refund date the user typed (Lease.refundDate); today when there is none. */
    date?: Date | null;
    recordedById?: string | null;
  },
): Promise<void> {
  const date = input.date ?? new Date();
  // Only when money actually leaves: with no DEBIT this call records nothing, and asserting would
  // refuse a Lease edit that is not a refund at all.
  if (input.entries.some((e) => e.type === "DEBIT")) {
    /*
     * ONE REFUND PER LEASE, BECAUSE ONE LEASE CAN HOLD ONE ENTRY (review of this change, 18
     * November 2026). The journal source is (SECURITY_DEPOSIT_REFUND, leaseId) and
     * `postJournalEntry` is idempotent on it, so a second refund on the same Lease can NEVER be
     * posted, however the books stand. The reviewer paid out two refunds on one Lease and watched
     * the second 300 leave the bank with no entry and nothing reported.
     *
     * `updateLease` guards on `refundStatus !== "REFUNDED"`, but `refundStatus` is a free string
     * with no enum, so REFUNDED -> PENDING -> REFUNDED re-arms it. The cash movement is the thing
     * that cannot be talked round, so that is what this asks. The refusal names no route, because
     * there is no un-refund route - and naming one is the lie the rule of today is about.
     */
    const already = await tx.accountTransaction.findFirst({
      where: {
        companyId: input.companyId,
        referenceType: CASH_AND_BANK_REFERENCE.SECURITY_DEPOSIT_REFUND,
        referenceId: input.leaseId,
        type: "DEBIT",
      },
      select: { amount: true, createdAt: true },
    });
    if (already) {
      const when = businessDay(already.createdAt, await companyTimeZone(tx, input.companyId));
      throw new JournalRuleError(
        `The Security Deposit on this Lease has already been refunded (${already.amount.toFixed(2)} on ${when}). A second refund cannot be recorded against the same Lease.`,
      );
    }
    /*
     * AND NOT A DATE IN THE FUTURE. `refundDate` is `z.coerce.date()` with no upper bound and
     * nothing downstream checks it. Before this change it did not matter, because the entry was
     * always dated `new Date()`. Now that the typed date IS the entry date, a typo of 2099 posts a
     * Journal Entry in 2099 - which `planBooksStartDate` already refuses for the start date, for
     * this reason. Found by the review, and it is mine.
     */
    if (date.getTime() > Date.now()) {
      throw new JournalRuleError(
        "A Security Deposit refund cannot be dated in the future. Change the refund date to today or earlier.",
      );
    }
    await assertBooksOpenFor(
      tx,
      input.companyId,
      date,
      "This Security Deposit refund",
      "Change the refund date to one on or after it, or move the System Start Date on Accounting → System Start.",
    );
  }
  await postCashAndBank(tx, {
    companyId: input.companyId,
    entries: input.entries,
    description: "Security Deposit refund",
    referenceType: CASH_AND_BANK_REFERENCE.SECURITY_DEPOSIT_REFUND,
    referenceId: input.leaseId,
    requireActive: true,
  });
  await postSecurityDepositRefund(tx, { ...input, date });
}

/** Books side of a Security Deposit refund whose cash the caller just posted. */
export async function postSecurityDepositRefund(
  tx: Db,
  input: {
    companyId: string;
    leaseId: string;
    entries: CashAndBankEntry[];
    unitId?: string | null;
    buildingId?: string | null;
    date?: Date;
    recordedById?: string | null;
  },
): Promise<void> {
  const refund = input.entries.find((e) => e.type === "DEBIT");
  if (!refund) return;
  const lines = planSecurityDepositRefundJournal({
    accountId: refund.accountId,
    amount: refund.amount,
    unitId: input.unitId,
    buildingId: input.buildingId,
  });
  if (!lines) return;
  await postJournalEntry(tx, {
    companyId: input.companyId,
    date: input.date ?? new Date(),
    source: { type: JOURNAL_SOURCE.SECURITY_DEPOSIT_REFUND, id: input.leaseId },
    memo: "Security Deposit refunded to the Tenant",
    lines,
    createdById: input.recordedById,
  });
}

/**
 * Brief 8 I, ledger review D3: refuses a rent share on a Payment with no Invoice whose paymentMonth
 * is in the seller's time. Under WHOLE_PERIOD (ADR-046 M6-Q3) the month of a mid-month transfer is
 * the seller's too. Core read only.
 *
 * Brief 9 B1, ledger re-review N1 and N2: the month is parsed, not compared as a string ("March 2025"
 * got past the check), and the test is "a handover lies after the month's first day and its Owner on
 * that day is not the live Owner" (core ownership-handover.ts), not "the CURRENT Ownership came from
 * a handover" (a later old-way change of Owner let the seller's month reach the third Owner). A month
 * that cannot be read is refused only on a Unit that has a handover; elsewhere today's behaviour.
 */
async function assertRentMonthAfterHandover(tx: Db, args: { companyId: string; unitId: string; paymentId: string }): Promise<void> {
  const row = await tx.financialPayment.findFirst({ where: { id: args.paymentId }, select: { paymentMonth: true } });
  const raw = row?.paymentMonth ?? "";
  const m = /^(\d{4})-(0[1-9]|1[0-2])(?!\d)/.exec(raw);
  if (!m) {
    const any = await handoverAfterDay(tx, { companyId: args.companyId, unitId: args.unitId, day: "0001-01-01" });
    if (!any) return;
    throw new JournalRuleError(
      `Rent with no Invoice needs its month as YYYY-MM on a Unit that was sold (handover on ${any.transferDate.slice(0, 10)}): "${raw}" cannot be placed before or after the sale, so it is refused. Record it against the Invoice for that period.`,
    );
  }
  const month = `${m[1]}-${m[2]}`;
  const across = await dayOwnerAcrossHandover(tx, { companyId: args.companyId, unitId: args.unitId, day: `${month}-01` });
  if (!across) return;
  if (across.ownerId && across.ownerId === (await findActiveUnitOwnerId(tx, args.companyId, args.unitId))) return;
  throw new JournalRuleError(
    `Rent for ${month} is for a period before the Unit was sold (handover on ${across.handover.transferDate.slice(0, 10)}): it belongs to the Owner of that month, and recorded now it would be credited to the current Owner. Record it against the Invoice for that period, or as a correction.`,
  );
}
