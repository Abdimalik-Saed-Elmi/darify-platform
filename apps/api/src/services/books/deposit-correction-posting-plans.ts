/**
 * A correction of a held deposit's recorded amount, module-neutral (pure, no Prisma). Brief 9 SA:
 * Brief 9 B, "G's deposit correction". It sits beside deposit-posting-plans.ts and is built only
 * from that file's receipt and refund plans, which it does not change (the lift there is reviewed
 * and accepted).
 *
 * A deposit typed wrongly at receipt put the wrong amount on two records at once: the Cash & Bank
 * Account that received it, and the liability that holds it for the payer. A correction moves both
 * by the difference, so the deposit stays a LIABILITY throughout and never touches income:
 *
 *   corrected up    (recorded less than was paid)   Dr Cash & Bank   / Cr <held>        the difference
 *   corrected down  (recorded more than was paid)   Dr <held>        / Cr Cash & Bank   the difference
 *
 * No difference, nothing posted. The original receipt entry is left as it was: the correction is
 * its own dated, attributed entry, so the books show both what was typed and what was put right.
 */
import { planHeldDepositReceiptJournal, planHeldDepositRefundJournal, type DepositDims, type HeldDepositAccount } from "./deposit-posting-plans";
import { JournalRuleError, roundMoney } from "./journal-rules";
import type { JournalLineInput } from "./posting-plans";

/** Which way the correction goes, and by how much (major units, 2 decimals). */
export type HeldDepositCorrection = { direction: "UP" | "DOWN" | "NONE"; difference: number };

export function heldDepositCorrection(fromAmount: number, toAmount: number): HeldDepositCorrection {
  if (!Number.isFinite(fromAmount) || !Number.isFinite(toAmount) || fromAmount < 0 || toAmount < 0) {
    throw new JournalRuleError("A deposit correction needs two amounts of zero or more");
  }
  const difference = roundMoney(Math.abs(toAmount - fromAmount));
  if (difference <= 0) return { direction: "NONE", difference: 0 };
  return { direction: toAmount > fromAmount ? "UP" : "DOWN", difference };
}

/** The Journal lines of a held-deposit correction, or null when the amount does not change. */
export function planHeldDepositCorrectionJournal(r: {
  held: HeldDepositAccount;
  accountId: string;
  fromAmount: number;
  toAmount: number;
  dims?: DepositDims;
}): JournalLineInput[] | null {
  const c = heldDepositCorrection(r.fromAmount, r.toAmount);
  if (c.direction === "NONE") return null;
  const memo = `Deposit corrected from ${roundMoney(r.fromAmount)} to ${roundMoney(r.toAmount)}`;
  const lines =
    c.direction === "UP"
      ? planHeldDepositReceiptJournal({ held: r.held, accountId: r.accountId, amount: c.difference, dims: r.dims })
      : planHeldDepositRefundJournal({ held: r.held, accountId: r.accountId, amount: c.difference, dims: r.dims });
  return lines ? lines.map((l) => ({ ...l, memo })) : null;
}
