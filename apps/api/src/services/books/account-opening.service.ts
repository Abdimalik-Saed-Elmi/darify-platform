import type { Prisma } from "@prisma/client";
import { getBooksStartDate, findActiveJournalEntry, syncJournalEntry } from "./books.service";
import { JournalRuleError, normalBalanceSide, roundMoney, type LedgerAccountKind } from "./journal-rules";
import { JOURNAL_SOURCE, type JournalLineInput } from "./posting-plans";

/**
 * An opening balance for one Ledger Account (admin): what it held at the
 * System Start Date before any record — a loan already owed, capital put in,
 * a Company-added asset. Posted on the start date against Opening Balances
 * equity, so the account's balance = opening balance + everything recorded.
 *
 * Only for balance-sheet accounts with no records behind them: an account
 * filled from records (Tenant Receivable, deposits, Owners, Suppliers, stock…)
 * takes its opening from those records (the Opening Balances), and a Cash &
 * Bank Account from its own Opening Balance.
 *
 * WHY THIS FILE DOES NOT CALL `assertBooksOpenFor` (the owner, 16 November 2026, 23:25).
 *
 * Thirteen files post a Journal Entry without that check, and eight of them are holes - a person can
 * post into a period the books have closed, because `writeEntry` itself does not check the lock
 * either. This file is one of the five that are NOT holes, and the exemption is written here because
 * it was nowhere in writing before tonight: anybody closing the other eight would otherwise add a
 * check here that refuses the very entry the lock is measured from.
 *
 * THE REASON HERE: an opening balance for one Ledger Account is posted **on the start date**, against
 * Opening Balances equity, exactly as the comment above says. Same as the Opening Balances: the entry
 * sits on the boundary, so the boundary cannot refuse it.
 */

type Db = Prisma.TransactionClient;

/** Built-in accounts whose balance must equal the records behind them. */
export const RECORD_BACKED_KEYS = new Set([
  "RENT_RECEIVABLE",
  "OWNER_RECEIVABLE",
  "SHOP_RECEIVABLE",
  "SALARY_ADVANCES",
  "STOCK_SUPPLIES",
  "STOCK_SHOP",
  "SECURITY_DEPOSITS_HELD",
  "OWNER_FUNDS_PAYABLE",
  "UNCOLLECTED_OWNER_RENT",
  "OWED_TO_UTILITY_PROVIDERS",
  "UNCOLLECTED_SUPPLIER_UTILITY",
  "OPENING_BALANCES",
]);

export type OpeningEligibility = { can: true } | { can: false; why: string; cashAndBankAccountId?: string };

/** Can this account take an opening balance here, and if not, why (pure). */
export function accountOpeningEligibility(account: {
  kind: LedgerAccountKind;
  systemKey: string | null;
  cashAndBankAccountId: string | null;
}): OpeningEligibility {
  if (account.cashAndBankAccountId) {
    return {
      can: false,
      why: "A Cash & Bank Account's opening balance is set on the account itself (Financial → Cash & Bank → Set Opening Balance), so the account and the books agree.",
      cashAndBankAccountId: account.cashAndBankAccountId,
    };
  }
  if (account.kind === "REVENUE" || account.kind === "EXPENSE") {
    return { can: false, why: "Income and expense accounts start each period at zero; only assets, liabilities and equity carry an opening balance." };
  }
  if (account.systemKey && RECORD_BACKED_KEYS.has(account.systemKey)) {
    return {
      can: false,
      why: "This account is filled from your records, so its opening comes from the records before the System Start Date (System Start → Balances brought forward).",
    };
  }
  return { can: true };
}

/** The account's opening-balance lines: the amount on its normal side, the difference on Opening Balances (pure). */
export function planAccountOpeningJournal(account: { id: string; kind: LedgerAccountKind }, amount: number): JournalLineInput[] | null {
  const value = roundMoney(amount);
  if (value === 0) return null;
  const normal = normalBalanceSide(account.kind);
  const side = value > 0 ? normal : normal === "DEBIT" ? "CREDIT" : "DEBIT";
  const abs = Math.abs(value);
  const other = side === "DEBIT" ? "credit" : "debit";
  return [
    { ledgerAccountId: account.id, [side === "DEBIT" ? "debit" : "credit"]: abs, memo: "Opening balance" },
    { accountKey: "OPENING_BALANCES", [other]: abs, memo: "Opening balance" },
  ];
}

/** The opening balance currently posted for an account (0 when none). */
export async function getAccountOpening(db: Db, companyId: string, ledgerAccountId: string): Promise<number> {
  const entry = await findActiveJournalEntry(db, companyId, { type: JOURNAL_SOURCE.ACCOUNT_OPENING, id: ledgerAccountId });
  if (!entry) return 0;
  const account = await db.ledgerAccount.findFirst({ where: { id: ledgerAccountId }, select: { kind: true } });
  const line = await db.journalLine.findFirst({ where: { journalEntryId: entry.id, ledgerAccountId } });
  if (!line || !account) return 0;
  const net = line.debit - line.credit;
  return roundMoney(normalBalanceSide(account.kind as LedgerAccountKind) === "DEBIT" ? net : -net);
}

/**
 * Set (or change, or clear with 0) an account's opening balance: its entry is
 * posted on the System Start Date; a change reverses the old one (same day)
 * and posts the new. Nothing is deleted.
 */
export async function setAccountOpening(
  tx: Db,
  companyId: string,
  ledgerAccountId: string,
  input: { amount?: unknown },
  options: { createdById?: string | null; date?: Date } = {},
) {
  const account = await tx.ledgerAccount.findFirst({ where: { id: ledgerAccountId, companyId } });
  if (!account) throw new JournalRuleError("Ledger Account not found");
  const eligible = accountOpeningEligibility({
    kind: account.kind as LedgerAccountKind,
    systemKey: account.systemKey,
    cashAndBankAccountId: account.cashAndBankAccountId,
  });
  if (!eligible.can) throw new JournalRuleError(eligible.why);
  const start = options.date ?? (await getBooksStartDate(tx, companyId));
  if (!start) throw new JournalRuleError("Set the System Start Date first: opening balances are dated on it");
  const raw = typeof input.amount === "number" ? input.amount : Number(String(input.amount ?? "").trim());
  if (!Number.isFinite(raw)) throw new JournalRuleError("The opening balance must be a number");
  // In cents, or refused before anything is written: posting would round it, so it is checked here.
  if (roundMoney(raw) !== raw) throw new JournalRuleError("The opening balance must be a number with at most two decimals");

  const result = await syncJournalEntry(tx, {
    companyId,
    date: start,
    source: { type: JOURNAL_SOURCE.ACCOUNT_OPENING, id: account.id },
    memo: `Opening balance: ${account.name}`,
    lines: planAccountOpeningJournal({ id: account.id, kind: account.kind as LedgerAccountKind }, raw),
    createdById: options.createdById,
    reverseOnOwnDate: true,
    reason: "Opening balance changed",
  });
  return { status: result.status, amount: roundMoney(raw) };
}

/**
 * The System Start Date moved: every account opening balance is re-dated to
 * the new start (reversed on its old date, posted on the new one).
 */
export async function moveAccountOpenings(tx: Db, companyId: string, newStart: Date, createdById?: string | null): Promise<number> {
  const entries = (await tx.journalEntry.findMany({ where: { companyId, sourceType: JOURNAL_SOURCE.ACCOUNT_OPENING } })).filter(
    (e) => !e.reversedAt && !e.reversalOfId && e.sourceId,
  );
  let moved = 0;
  for (const e of entries) {
    if (e.date.getTime() === newStart.getTime()) continue;
    const amount = await getAccountOpening(tx, companyId, e.sourceId!);
    const account = await tx.ledgerAccount.findFirst({ where: { id: e.sourceId!, companyId } });
    if (!account) continue;
    await syncJournalEntry(tx, {
      companyId,
      date: newStart,
      source: { type: JOURNAL_SOURCE.ACCOUNT_OPENING, id: account.id },
      memo: `Opening balance: ${account.name}`,
      lines: planAccountOpeningJournal({ id: account.id, kind: account.kind as LedgerAccountKind }, amount),
      createdById,
      reverseOnOwnDate: true,
      reason: "System Start Date changed",
    });
    moved += 1;
  }
  return moved;
}
