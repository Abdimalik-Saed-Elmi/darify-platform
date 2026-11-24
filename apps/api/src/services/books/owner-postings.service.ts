import type { Prisma } from "@prisma/client";
import { postJournalEntry, reverseJournalEntry } from "./books.service";
import { JOURNAL_SOURCE } from "./posting-plans";
import { planOwnerInvoiceJournal, planOwnerInvoicePaymentJournal } from "./rent-posting-plans";

/**
 * The books side of Owner Invoices and Owner Invoice Payments (ticket 12).
 * Each runs inside the caller's transaction. Owner Top-up and Payout, which
 * write the Owner Ledger, live in pm (`financial/owner-money.service`) since
 * P2-1 slice 3.
 */

type Db = Prisma.TransactionClient;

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
