/**
 * Posting plan for an association Levy (pure, no Prisma), in the
 * posting-plans.ts pattern: postJournalEntry (books.service.ts) resolves,
 * validates the balance and writes it.
 *
 *   Levy issued   Dr Levies Receivable (the association's) / Cr the association's Fund
 *
 * A Levy is never Company income (contract §3; the same rule as an Owner's
 * rent, ADR-046 / R5-A2-1a): no REVENUE account appears. Both accounts are the
 * association's own, from ensureAssociationAccounts (section E). Amounts are
 * integer minor units on the Levy and leave as major units here, exactly
 * (n / 100 of an integer is exact to the cent after roundMoney).
 */
import { roundMoney } from "./journal-rules";
import type { JournalLineInput } from "./posting-plans";
import { fromMinor } from "@/lib/money-minor";

export function minorToMajor(amountMinor: number): number {
  // The books insist on a whole number before converting, and that stays: an inexact amount reaching
  // a journal line is a fault, not something to round away. The conversion itself is the kernel's.
  if (!Number.isSafeInteger(amountMinor)) throw new Error("A minor-unit amount must be an integer");
  return roundMoney(fromMinor(amountMinor));
}

export function planLevyJournal(levy: {
  amountMinor: number;
  leviesReceivableId: string;
  fundId: string;
  unitId?: string | null;
  memo?: string;
  /** brief 9 AS (A1 C-6): the association's Fund, on both lines. */
  fundRef?: string;
}): JournalLineInput[] | null {
  if (levy.amountMinor <= 0) return null;
  const amount = minorToMajor(levy.amountMinor);
  const dims = { ...(levy.unitId ? { unitId: levy.unitId } : {}), ...(levy.fundRef ? { fundRef: levy.fundRef } : {}) };
  const memo = levy.memo ? { memo: levy.memo } : {};
  return [
    { ledgerAccountId: levy.leviesReceivableId, debit: amount, ...dims, ...memo },
    { ledgerAccountId: levy.fundId, credit: amount, ...dims, ...memo },
  ];
}
