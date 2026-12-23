import type { JournalLineInput } from "@/services/books/posting-plans";

/**
 * Levy payment posting plans (pure, no Prisma), in the shape of the books
 * `posting-plans.ts` plans. Amounts arrive in integer minor units (ADR-010) and
 * leave as the books' 2-decimal amounts, which `postJournalEntry` validates in
 * cents.
 *
 * A levy is never Company income (ADR-046, R5-A2-1a): it is the association's
 * money. Section C posts a levy as Dr Levies Receivable / Cr Fund. A payment
 * clears the receivable; anything beyond what the owner's levies owed is Owner
 * Credit, a liability held for that owner, never income.
 */

/** `JournalEntry.sourceType` and `AccountTransaction.referenceType` values. Stored on rows: never rename one. */
export const LEVY_JOURNAL_SOURCE = {
  /** A levy payment (sourceId = LevyPayment.id); reversed when the payment is cancelled. */
  LEVY_PAYMENT: "LEVY_PAYMENT",
} as const;

const major = (minor: number) => {
  if (!Number.isInteger(minor) || minor < 0) throw new Error(`Amount ${minor} is not a whole, non-negative number of minor units`);
  return minor / 100;
};

/**
 * Levy payment: Dr the Cash & Bank Account it landed in, Cr Levies Receivable
 * for what it settled, Cr Owner Credit for any excess. Null when it moves no money.
 */
export function planLevyPaymentJournal(p: {
  amountMinor: number;
  appliedMinor: number;
  overpaymentMinor: number;
  /** The bank's Ledger Account in the association's Book (E's `bankAccountId`). */
  bankLedgerAccountId: string;
  leviesReceivableId: string;
  ownerCreditId: string;
  memo?: string;
  /** brief 9 AS (A1 C-6): the association's Fund, on every line. */
  fundRef?: string;
}): JournalLineInput[] | null {
  if (p.appliedMinor + p.overpaymentMinor !== p.amountMinor) {
    throw new Error(`Applied ${p.appliedMinor} + excess ${p.overpaymentMinor} must equal the payment ${p.amountMinor} (minor units)`);
  }
  if (p.amountMinor === 0) return null;
  const fund = p.fundRef ? { fundRef: p.fundRef } : {};
  const lines: JournalLineInput[] = [{ ledgerAccountId: p.bankLedgerAccountId, debit: major(p.amountMinor), memo: p.memo, ...fund }];
  if (p.appliedMinor > 0) lines.push({ ledgerAccountId: p.leviesReceivableId, credit: major(p.appliedMinor), memo: p.memo, ...fund });
  if (p.overpaymentMinor > 0) {
    lines.push({ ledgerAccountId: p.ownerCreditId, credit: major(p.overpaymentMinor), memo: p.memo ? `${p.memo} (owner credit)` : "Owner credit", ...fund });
  }
  return lines;
}
