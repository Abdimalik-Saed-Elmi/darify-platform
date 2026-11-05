import { OwnerLedgerType, type Prisma } from "@prisma/client";
import { postCashAndBank } from "@/services/financial/cash-and-bank-posting.service";
import {
  CASH_AND_BANK_REFERENCE,
  planOwnerPayoutEntries,
  planOwnerTopUpEntries,
} from "@/services/financial/cash-and-bank-rules";
import { postOwnerLedgerEntry } from "@/services/owner-ledger.service";
import { postJournalEntry, reverseJournalEntry } from "./books.service";
import { JOURNAL_SOURCE } from "./posting-plans";
import {
  planOwnerInvoiceJournal,
  planOwnerInvoicePaymentJournal,
  planOwnerPayoutJournal,
  planOwnerTopUpJournal,
} from "./rent-posting-plans";

/**
 * Owner money into the books (ticket 12): Owner Top-up and Payout (record +
 * Owner Ledger + cash + Journal Entry), and the books side of Owner Invoices
 * and Owner Invoice Payments. Each runs inside the caller's transaction.
 */

type Db = Prisma.TransactionClient;

type OwnerMoneyInput = {
  companyId: string;
  ownerId: string;
  ownerName: string;
  accountId: string;
  amount: number;
  note: string;
  recordedById?: string | null;
  now?: Date;
};

/** Owner Top-up: Owner Ledger credit, money into the Cash & Bank Account, Owner Funds Payable up. */
export async function recordOwnerTopUp(tx: Db, input: OwnerMoneyInput) {
  const entry = await postOwnerLedgerEntry(
    {
      companyId: input.companyId,
      ownerId: input.ownerId,
      type: OwnerLedgerType.OWNER_TOP_UP,
      amount: input.amount,
      note: input.note,
      referenceType: CASH_AND_BANK_REFERENCE.OWNER_TOP_UP,
      recordedById: input.recordedById,
    },
    tx,
  );
  await postCashAndBank(tx, {
    companyId: input.companyId,
    entries: planOwnerTopUpEntries(input),
    description: `Owner Top-up: ${input.ownerName}`,
    referenceType: CASH_AND_BANK_REFERENCE.OWNER_TOP_UP,
    referenceId: entry.id,
    requireActive: true,
  });
  const lines = planOwnerTopUpJournal(input);
  if (lines) {
    await postJournalEntry(tx, {
      companyId: input.companyId,
      date: input.now ?? new Date(),
      source: { type: JOURNAL_SOURCE.OWNER_TOP_UP, id: entry.id },
      memo: `Owner Top-up: ${input.ownerName}`,
      lines,
      createdById: input.recordedById,
    });
  }
  return entry;
}

/** Owner Payout: Owner Ledger debit, money out of the Cash & Bank Account (never overdrawn), Owner Funds Payable down. */
export async function recordOwnerPayout(tx: Db, input: OwnerMoneyInput) {
  const entry = await postOwnerLedgerEntry(
    {
      companyId: input.companyId,
      ownerId: input.ownerId,
      type: OwnerLedgerType.OWNER_PAYOUT,
      amount: input.amount,
      note: input.note,
      referenceType: CASH_AND_BANK_REFERENCE.OWNER_PAYOUT,
      recordedById: input.recordedById,
    },
    tx,
  );
  await postCashAndBank(tx, {
    companyId: input.companyId,
    entries: planOwnerPayoutEntries(input),
    description: `Owner Payout: ${input.ownerName}`,
    referenceType: CASH_AND_BANK_REFERENCE.OWNER_PAYOUT,
    referenceId: entry.id,
    requireActive: true,
    requireFunds: true,
  });
  const lines = planOwnerPayoutJournal(input);
  if (lines) {
    await postJournalEntry(tx, {
      companyId: input.companyId,
      date: input.now ?? new Date(),
      source: { type: JOURNAL_SOURCE.OWNER_PAYOUT, id: entry.id },
      memo: `Owner Payout: ${input.ownerName}`,
      lines,
      createdById: input.recordedById,
    });
  }
  return entry;
}

// --------------------------------------------------------- Owner Invoice

/** Issuing an Owner Invoice: Owner Receivable against Owner Service Charge Income. */
export async function postOwnerInvoiceIssued(
  tx: Db,
  input: {
    companyId: string;
    invoice: { id: string; invoiceNumber: string; ownerId: string; invoiceDate: Date };
    lines: { amount: number; unitId?: string | null; buildingId?: string | null }[];
    createdById?: string | null;
  },
): Promise<void> {
  const lines = planOwnerInvoiceJournal({ ownerId: input.invoice.ownerId, lines: input.lines });
  if (!lines) return;
  await postJournalEntry(tx, {
    companyId: input.companyId,
    date: input.invoice.invoiceDate,
    source: { type: JOURNAL_SOURCE.OWNER_INVOICE, id: input.invoice.id },
    memo: `Owner Invoice ${input.invoice.invoiceNumber}`,
    lines,
    createdById: input.createdById,
  });
}

/** Cancelling an Owner Invoice reverses its entry (the invoice stays, marked Cancelled). */
export async function reverseOwnerInvoiceIssued(
  tx: Db,
  input: { companyId: string; invoiceId: string; reason: string; userId?: string | null; now?: Date },
): Promise<void> {
  await reverseJournalEntry(tx, {
    companyId: input.companyId,
    source: { type: JOURNAL_SOURCE.OWNER_INVOICE, id: input.invoiceId },
    reason: input.reason,
    createdById: input.userId,
    now: input.now,
  });
}

/** An Owner Invoice Payment clears Owner Receivable from cash or from the Owner's balance. */
export async function postOwnerInvoicePaymentBooks(
  tx: Db,
  input: {
    companyId: string;
    payment: {
      id: string;
      receiptNumber: string;
      source: "ACCOUNT" | "OWNER_BALANCE";
      accountId?: string | null;
      ownerId: string;
      amount: number;
      paidAt: Date;
    };
    invoiceNumber: string;
    recordedById?: string | null;
  },
): Promise<void> {
  const { payment } = input;
  const lines = planOwnerInvoicePaymentJournal(payment);
  if (!lines) return;
  await postJournalEntry(tx, {
    companyId: input.companyId,
    date: payment.paidAt,
    source: { type: JOURNAL_SOURCE.OWNER_INVOICE_PAYMENT, id: payment.id },
    memo: `Owner Invoice Payment ${payment.receiptNumber} (${input.invoiceNumber})${
      payment.source === "OWNER_BALANCE" ? " from Owner balance" : ""
    }`,
    lines,
    createdById: input.recordedById,
  });
}

export async function reverseOwnerInvoicePaymentBooks(
  tx: Db,
  input: { companyId: string; paymentId: string; reason: string; userId?: string | null; now?: Date },
): Promise<void> {
  await reverseJournalEntry(tx, {
    companyId: input.companyId,
    source: { type: JOURNAL_SOURCE.OWNER_INVOICE_PAYMENT, id: input.paymentId },
    reason: input.reason,
    createdById: input.userId,
    now: input.now,
  });
}
