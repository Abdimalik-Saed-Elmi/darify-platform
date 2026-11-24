/**
 * A held deposit, module-neutral (pure, no Prisma). Lifted out of
 * rent-posting-plans.ts in brief 8 (section G) so any Module can post one:
 * PM's Security Deposit and sales' reservation deposit go through these three
 * functions, and there is still one implementation.
 *
 * Money a Company takes and holds for someone else is a LIABILITY while it is
 * held. It is never income (the same principle as an Owner's rent, ADR-046).
 * It moves in three ways only:
 *   received   Dr Cash & Bank            / Cr <held>
 *   refunded   Dr <held>                 / Cr Cash & Bank
 *   released   Dr <held> (the total)     / Cr each destination the caller names
 * "Released" is the only movement out of the held liability that is not cash
 * back to the payer, and the caller names every destination explicitly
 * (PM: the Owner and Other Income at move-out; sales: Owed to Sellers).
 *
 * The held side is one Ledger Account reference. A built-in key must be a
 * LIABILITY, so a held deposit can never be credited to an income account.
 */
import { builtInAccount } from "./chart-of-accounts";
import { JournalRuleError, roundMoney } from "./journal-rules";
import type { JournalLineInput } from "./posting-plans";

/** The Ledger Account the deposit is held in: a built-in key or a Ledger Account id. */
export type HeldDepositAccount = Pick<JournalLineInput, "accountKey" | "ledgerAccountId">;

/** Report dimensions carried on the held-side and cash lines. */
export type DepositDims = Pick<JournalLineInput, "buildingId" | "unitId" | "ownerId">;

const amt = (n: number | null | undefined) => roundMoney(Math.max(0, n ?? 0));

function heldRef(held: HeldDepositAccount): HeldDepositAccount {
  const refs = [held.accountKey, held.ledgerAccountId].filter(Boolean);
  if (refs.length !== 1) throw new JournalRuleError("A held deposit needs exactly one Ledger Account");
  if (held.accountKey) {
    const builtIn = builtInAccount(held.accountKey);
    if (!builtIn || builtIn.kind !== "LIABILITY") {
      throw new JournalRuleError(`A held deposit must sit in a liability account, not ${held.accountKey}`);
    }
    return { accountKey: held.accountKey };
  }
  return { ledgerAccountId: held.ledgerAccountId };
}

const dimsOf = (d: DepositDims | undefined) => ({
  ...(d?.buildingId ? { buildingId: d.buildingId } : {}),
  ...(d?.unitId ? { unitId: d.unitId } : {}),
  ...(d?.ownerId ? { ownerId: d.ownerId } : {}),
});

/** A deposit received into a Cash & Bank Account: cash in, held as a liability. */
export function planHeldDepositReceiptJournal(r: {
  held: HeldDepositAccount;
  accountId: string;
  amount: number;
  dims?: DepositDims;
}): JournalLineInput[] | null {
  const held = heldRef(r.held);
  const amount = amt(r.amount);
  if (amount <= 0) return null;
  const d = dimsOf(r.dims);
  return [
    { cashAndBankAccountId: r.accountId, debit: amount, ...d },
    { ...held, credit: amount, ...d },
  ];
}

/** A held deposit paid back out of a Cash & Bank Account: the liability down, cash out. */
export function planHeldDepositRefundJournal(r: {
  held: HeldDepositAccount;
  accountId: string;
  amount: number;
  dims?: DepositDims;
}): JournalLineInput[] | null {
  const held = heldRef(r.held);
  const amount = amt(r.amount);
  if (amount <= 0) return null;
  const d = dimsOf(r.dims);
  return [
    { ...held, debit: amount, ...d },
    { cashAndBankAccountId: r.accountId, credit: amount, ...d },
  ];
}

/**
 * A held deposit released (kept, forfeited or applied) without cash moving:
 * the liability is debited by the total of the credits, and each credit says
 * where that part goes. Zero credits are dropped; nothing positive, nothing
 * posted. An amount that is not a number makes the whole release post nothing,
 * exactly as PM's settlement plan did before the lift (the oracle test).
 */
export function planHeldDepositReleaseJournal(r: {
  held: HeldDepositAccount;
  credits: JournalLineInput[];
  dims?: DepositDims;
}): JournalLineInput[] | null {
  const held = heldRef(r.held);
  if (r.credits.some((c) => amt(c.debit) > 0)) {
    throw new JournalRuleError("A deposit release names where each part goes, as credits only");
  }
  const total = roundMoney(r.credits.reduce((s, c) => s + amt(c.credit), 0));
  if (total <= 0) return null;
  const lines = [{ ...held, debit: total, ...dimsOf(r.dims) }, ...r.credits].filter((l) => amt(l.debit) > 0 || amt(l.credit) > 0);
  return lines.some((l) => amt(l.debit) > 0) && lines.some((l) => amt(l.credit) > 0) ? lines : null;
}
