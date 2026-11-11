/**
 * What each Reservation transition posts (pure, no Prisma). Brief 14 D, round 10 R10-D5 (b); brief 15 C,
 * R10-R4 to R6. Every plan is one of the books' held-deposit plans (src/services/books/deposit-posting-plans.ts,
 * the ones PM's Security Deposit and the sales deposit already use), addressed to the PM holding
 * liabilities (src/services/books/holding-deposit-accounts.ts):
 *
 *   create (HELD)         Dr Cash & Bank              / Cr Holding Deposits Held                       (receipt)
 *   HELD -> REFUNDED      Dr Holding Deposits Held    / Cr Cash & Bank                                 (refund)
 *   HELD -> FORFEITED     Dr Holding Deposits Held    / Cr Forfeited Holding Deposits, owed to owners  (release)
 *   HELD -> CONVERTED     the transfer is a PAYMENT on the Lease's deposit Invoice, posted by the rent
 *                         books (rent-posting-plans.ts planPaymentJournal, fromHoldingDeposit):
 *                           Dr Holding Deposits Held / Cr Rent Receivable
 *                         and any excess is the refund above.
 *
 * No plan here can credit an income account: the deposit is a liability while held, and a forfeit is
 * owed to the owners (R10-R6 (a)), never the Company's income.
 */
import {
  planHeldDepositReceiptJournal,
  planHeldDepositRefundJournal,
  planHeldDepositReleaseJournal,
} from "@/services/books/deposit-posting-plans";
import type { JournalLineInput } from "@/services/books/posting-plans";
import type { ForfeitedHoldingDepositLedger, HoldingDepositLedger } from "@/services/books/holding-deposit-accounts";
import { minorToMajor } from "./reservation-rules";

type Common = { ledger: HoldingDepositLedger; amountMinor: number; unitId: string; buildingId?: string | null; accountId: string };

const held = (ledger: HoldingDepositLedger) => ({ ledgerAccountId: ledger.holdingDepositsHeldId });
const dims = (p: { unitId: string; buildingId?: string | null }) => ({ unitId: p.unitId, ...(p.buildingId ? { buildingId: p.buildingId } : {}) });

export function planHoldingDepositReceipt(p: Common): JournalLineInput[] | null {
  return planHeldDepositReceiptJournal({ held: held(p.ledger), accountId: p.accountId, amount: minorToMajor(p.amountMinor), dims: dims(p) });
}

export function planHoldingDepositRefund(p: Common): JournalLineInput[] | null {
  return planHeldDepositRefundJournal({ held: held(p.ledger), accountId: p.accountId, amount: minorToMajor(p.amountMinor), dims: dims(p) });
}

/**
 * R10-R6 (a): the held deposit released, without cash, to the pooled owners' liability. The credit
 * carries the Unit (and Building) dimension, which is how 2080 says which Unit's owners it is owed to.
 */
export function planHoldingDepositForfeit(p: {
  ledger: HoldingDepositLedger;
  forfeited: ForfeitedHoldingDepositLedger;
  amountMinor: number;
  unitId: string;
  buildingId?: string | null;
}): JournalLineInput[] | null {
  return planHeldDepositReleaseJournal({
    held: held(p.ledger),
    credits: [{ ledgerAccountId: p.forfeited.forfeitedOwedToOwnersId, credit: minorToMajor(p.amountMinor), ...dims(p) }],
    dims: dims(p),
  });
}
