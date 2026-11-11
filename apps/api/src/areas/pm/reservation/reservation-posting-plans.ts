/**
 * What each Reservation transition posts (pure, no Prisma). Brief 14 D, round 10 R10-D5 (b). Every
 * plan is the books' held-deposit plan (src/services/books/deposit-posting-plans.ts, the one PM's
 * Security Deposit and the sales deposit already use), addressed to the PM holding liability
 * (src/services/books/holding-deposit-accounts.ts):
 *
 *   create (HELD)        Dr Cash & Bank              / Cr Holding Deposits Held
 *   HELD -> REFUNDED     Dr Holding Deposits Held    / Cr Cash & Bank            (refund)
 *
 * No plan here can credit an income account: the deposit is a liability while held. What it becomes
 * on conversion (R10-D6) or forfeit (R10-D7) is not decided, so no plan exists for either.
 */
import { planHeldDepositReceiptJournal, planHeldDepositRefundJournal } from "@/services/books/deposit-posting-plans";
import type { JournalLineInput } from "@/services/books/posting-plans";
import type { HoldingDepositLedger } from "@/services/books/holding-deposit-accounts";
import { minorToMajor } from "./reservation-rules";

type Common = { ledger: HoldingDepositLedger; amountMinor: number; unitId: string; buildingId?: string | null; accountId: string };

const held = (ledger: HoldingDepositLedger) => ({ ledgerAccountId: ledger.holdingDepositsHeldId });
const dims = (p: Common) => ({ unitId: p.unitId, ...(p.buildingId ? { buildingId: p.buildingId } : {}) });

export function planHoldingDepositReceipt(p: Common): JournalLineInput[] | null {
  return planHeldDepositReceiptJournal({ held: held(p.ledger), accountId: p.accountId, amount: minorToMajor(p.amountMinor), dims: dims(p) });
}

export function planHoldingDepositRefund(p: Common): JournalLineInput[] | null {
  return planHeldDepositRefundJournal({ held: held(p.ledger), accountId: p.accountId, amount: minorToMajor(p.amountMinor), dims: dims(p) });
}
