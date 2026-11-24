/**
 * What each Deal transition posts (pure, no Prisma). Brief 8 G. Every plan is the books' held-deposit
 * plan (src/services/books/deposit-posting-plans.ts, lifted from PM's Security Deposit), addressed
 * to the two sales liabilities (src/services/books/sales-deposit-accounts.ts):
 *
 *   OFFER -> RESERVATION        Dr Cash & Bank            / Cr Buyer Deposits Held
 *   -> WITHDRAWN/FALLEN_THROUGH Dr Buyer Deposits Held    / Cr Cash & Bank           (refund)
 *   -> FORFEITED                Dr Buyer Deposits Held    / Cr Owed to Sellers       (forfeiture)
 *   CLOSING -> CLOSED           Dr Buyer Deposits Held    / Cr Owed to Sellers       (applied to the price)
 *
 * No plan here can credit an income account: forfeiture goes to the seller as a liability payable
 * (the smallest safe default; round 6 decides seller / Company / split), and closing applies the
 * deposit to the price, which is the seller's money too.
 */
import {
  planHeldDepositReceiptJournal,
  planHeldDepositRefundJournal,
  planHeldDepositReleaseJournal,
} from "@/services/books/deposit-posting-plans";
import { planHeldDepositCorrectionJournal } from "@/services/books/deposit-correction-posting-plans";
import type { JournalLineInput } from "@/services/books/posting-plans";
import type { SalesDepositLedger } from "@/services/books/sales-deposit-accounts";
import { minorToMajor } from "./deal-rules";

type Common = { ledger: SalesDepositLedger; amountMinor: number; unitId: string };

const held = (ledger: SalesDepositLedger) => ({ ledgerAccountId: ledger.buyerDepositsHeldId });

export function planDealDepositReceipt(p: Common & { accountId: string }): JournalLineInput[] | null {
  return planHeldDepositReceiptJournal({
    held: held(p.ledger),
    accountId: p.accountId,
    amount: minorToMajor(p.amountMinor),
    dims: { unitId: p.unitId },
  });
}

export function planDealDepositRefund(p: Common & { accountId: string }): JournalLineInput[] | null {
  return planHeldDepositRefundJournal({
    held: held(p.ledger),
    accountId: p.accountId,
    amount: minorToMajor(p.amountMinor),
    dims: { unitId: p.unitId },
  });
}

function toSeller(p: Common, memo: string): JournalLineInput[] | null {
  return planHeldDepositReleaseJournal({
    held: held(p.ledger),
    dims: { unitId: p.unitId },
    credits: [{ ledgerAccountId: p.ledger.owedToSellersId, credit: minorToMajor(p.amountMinor), unitId: p.unitId, memo }],
  });
}

/** Forfeiture: out of the held liability, explicitly, into what is owed to the seller. */
export function planDealDepositForfeit(p: Common): JournalLineInput[] | null {
  return toSeller(p, "Forfeited deposit, owed to the seller");
}

/** Closing: the deposit is applied to the price, so it is now owed to the seller. */
export function planDealDepositApplied(p: Common): JournalLineInput[] | null {
  return toSeller(p, "Deposit applied to the price, owed to the seller");
}

// ----- brief 9 SA (Brief 9 B: G's deposit correction) -----
/**
 * A held deposit's recorded amount corrected (src/services/books/deposit-correction-posting-plans.ts):
 *   up    Dr Cash & Bank          / Cr Buyer Deposits Held   the difference
 *   down  Dr Buyer Deposits Held  / Cr Cash & Bank           the difference
 * Still only the held liability and the cash: the deposit stays a liability, never income.
 */
export function planDealDepositCorrection(p: { ledger: SalesDepositLedger; fromMinor: number; toMinor: number; unitId: string; accountId: string }): JournalLineInput[] | null {
  return planHeldDepositCorrectionJournal({
    held: held(p.ledger),
    accountId: p.accountId,
    fromAmount: minorToMajor(p.fromMinor),
    toAmount: minorToMajor(p.toMinor),
    dims: { unitId: p.unitId },
  });
}
// ----- end brief 9 SA -----
