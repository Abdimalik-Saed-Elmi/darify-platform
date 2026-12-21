import type { AccountType } from "@prisma/client";
import { JournalRuleError } from "@/services/books/journal-rules";
import { usePostgres } from "@/lib/db-provider";
/**
 * Pure Cash & Bank posting rules (no Prisma). A Cash & Bank Account's balance
 * only ever changes through an AccountTransaction, so every money-moving
 * business event is turned into the entries below and handed to
 * `postCashAndBank` (cash-and-bank-posting.service.ts).
 */

export type CashAndBankEntry = {
  accountId: string;
  type: "CREDIT" | "DEBIT";
  amount: number;
};

export type MoneyOutState = {
  accountId: string | null;
  amount: number;
};

/**
 * `AccountTransaction.referenceType` of each business event that moves money.
 * Values are stored on existing rows — never rename one.
 */
export const CASH_AND_BANK_REFERENCE = {
  OPENING_BALANCE: "OPENING_BALANCE",
  PAYMENT: "PAYMENT",
  PAYMENT_DELETE: "PAYMENT_DELETE",
  PAYMENT_REFUND: "PAYMENT_REFUND",
  EXPENSE: "EXPENSE",
  TRANSFER: "BANK_DEPOSIT",
  TRANSFER_REVERSAL: "BANK_DEPOSIT_REVERSAL",
  PAYROLL_LINE: "PAYROLL_LINE",
  SALARY_ADVANCE: "SALARY_ADVANCE",
  OWNER_TOP_UP: "OWNER_TOP_UP",
  OWNER_PAYOUT: "OWNER_PAYOUT",
  SECURITY_DEPOSIT_REFUND: "SECURITY_DEPOSIT_REFUND",
  OWNER_INVOICE_PAYMENT: "OWNER_INVOICE_PAYMENT",
  OWNER_INVOICE_PAYMENT_CANCEL: "OWNER_INVOICE_PAYMENT_CANCEL",
  /** Paying for a Stock In; referenceId is the Stock Batch id. */
  STOCK_IN: "STOCK_IN",
  /** The amount paid on a Shop sale; referenceId is the PosSale id. */
  SHOP_SALE: "SHOP_SALE",
  /** A voided Shop sale: its amount paid taken out again (DEBIT); referenceId is the PosSale id. */
  SHOP_SALE_VOID: "SHOP_SALE_VOID",
  /** A Shop Account payment (CREDIT); referenceId is the PosTenantPayment id. */
  SHOP_ACCOUNT_PAYMENT: "SHOP_ACCOUNT_PAYMENT",
  /** A Manual Journal line on a Cash & Bank Account's Ledger Account; referenceId is the JournalEntry id. */
  MANUAL_JOURNAL: "MANUAL_JOURNAL",
  /** A reversed Manual Journal's cash taken back; referenceId is the original JournalEntry id. */
  MANUAL_JOURNAL_REVERSAL: "MANUAL_JOURNAL_REVERSAL",
  /** Paying a Supplier Bill (DEBIT); referenceId is the SupplierPayment id. */
  SUPPLIER_PAYMENT: "SUPPLIER_PAYMENT",
  /** A cancelled Supplier payment put back (CREDIT); referenceId is the SupplierPayment id. */
  SUPPLIER_PAYMENT_CANCEL: "SUPPLIER_PAYMENT_CANCEL",
  /** Paying a Bulk Utility Bill (DEBIT); referenceId is the BulkUtilityBillPayment id. */
  BULK_UTILITY_BILL_PAYMENT: "BULK_UTILITY_BILL_PAYMENT",
  /** A cancelled Bulk Utility Bill payment put back (CREDIT); referenceId is the BulkUtilityBillPayment id. */
  BULK_UTILITY_BILL_PAYMENT_CANCEL: "BULK_UTILITY_BILL_PAYMENT_CANCEL",
  /** A levy payment into an association's account (CREDIT); referenceId is the LevyPayment id (brief 8 D). */
  LEVY_PAYMENT: "LEVY_PAYMENT",
  /** A cancelled levy payment taken back out (DEBIT); referenceId is the LevyPayment id. */
  LEVY_PAYMENT_CANCEL: "LEVY_PAYMENT_CANCEL",
  /** A sales reservation deposit received (CREDIT); referenceId is the Deal id. Brief 8 G. */
  SALES_DEPOSIT: "SALES_DEPOSIT",
  /** A sales reservation deposit refunded to the buyer (DEBIT); referenceId is the Deal id. */
  SALES_DEPOSIT_REFUND: "SALES_DEPOSIT_REFUND",
  // ----- brief 9 SA -----
  /** A sales deposit's recorded amount corrected: CREDIT when up, DEBIT when down; referenceId is the Deal id. */
  SALES_DEPOSIT_CORRECTION: "SALES_DEPOSIT_CORRECTION",
  // ----- end brief 9 SA -----
  // ----- brief 14 D -----
  /** A PM holding deposit received (CREDIT); referenceId is the Reservation id. R10-D5. */
  HOLDING_DEPOSIT: "HOLDING_DEPOSIT",
  /** A PM holding deposit refunded to the prospective tenant (DEBIT); referenceId is the Reservation id. */
  HOLDING_DEPOSIT_REFUND: "HOLDING_DEPOSIT_REFUND",
  // ----- end brief 14 D -----
} as const;

export type CashAndBankReference =
  (typeof CASH_AND_BANK_REFERENCE)[keyof typeof CASH_AND_BANK_REFERENCE];

// ----- brief 16 P3-B -----
/**
 * The first statement line of an account opened at nothing: the Opening Balance row of amount 0 that
 * creating a Cash & Bank Account always writes (the Cash & Bank create (ServiceCashAndBankBooks.openAccount, #205)). It records that the
 * account began empty; it moves no money. Exactly that and nothing else: any other reference, or an
 * Opening Balance of any amount at all (0.004 is not 0: ledger review F6), is money. One definition, used by the rule that lets an association
 * take an account as its own (books: association-accounts.ts) and by the control that checks the
 * association's cash afterwards (assoc: reconciliation.service.ts), so the two cannot disagree.
 */
export function isEmptyOpeningLine(row: { amount: number; referenceType?: string | null }): boolean {
  return row.referenceType === CASH_AND_BANK_REFERENCE.OPENING_BALANCE && row.amount === 0;
}
// ----- end brief 16 P3-B -----

/** A rule the user broke (shown to them as a 400). */
export class CashAndBankRuleError extends Error {
  readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = "CashAndBankRuleError";
  }
}

/** The user-facing message when `err` is a broken Cash & Bank rule (respond 400), else null. */
/** User-facing message of a broken money rule (Cash & Bank or books), else null. */
export function cashAndBankRuleMessage(err: unknown): string | null {
  return err instanceof CashAndBankRuleError || err instanceof JournalRuleError ? err.message : null;
}

const round = (n: number) => Math.round(n * 100) / 100;

/** Signed change an entry makes to its account's balance. */
export function balanceDelta(entry: CashAndBankEntry): number {
  return entry.type === "CREDIT" ? entry.amount : -entry.amount;
}

function entry(
  accountId: string | null | undefined,
  type: "CREDIT" | "DEBIT",
  amount: number,
): CashAndBankEntry[] {
  const rounded = round(Math.abs(amount));
  return accountId && rounded > 0 ? [{ accountId, type, amount: rounded }] : [];
}

/** Money received into an account. */
export const moneyIn = (accountId: string | null | undefined, amount: number) =>
  entry(accountId, "CREDIT", amount);

/** Money paid out of an account. */
export const moneyOut = (accountId: string | null | undefined, amount: number) =>
  entry(accountId, "DEBIT", amount);

/** The entries that exactly undo `entries`. */
export function reverseEntries(entries: CashAndBankEntry[]): CashAndBankEntry[] {
  return entries.map((e) => ({
    ...e,
    type: e.type === "CREDIT" ? ("DEBIT" as const) : ("CREDIT" as const),
  }));
}

function requireAccount(accountId: string | null | undefined, what: string): string {
  if (!accountId) {
    throw new CashAndBankRuleError(`Choose the Cash & Bank Account for the ${what}`);
  }
  return accountId;
}

// ----- expense over the balance (owner rulings, 21 Dec 2026) -----
/**
 * What an Expense does when it takes an account below zero. A CASH account (a cash box) and a MOBILE_MONEY account
 * (a wallet) cannot pay out money they do not hold, so the Expense is refused. A BANK account, and the legacy ASSET,
 * LIABILITY, INCOME and EXPENSE rows, save the Expense, and the answer carries a warning.
 *
 * The switch is exhaustive over AccountType: a new kind fails to compile here until someone decides which it is.
 */
export function expenseOverBalanceRule(accountType: AccountType): "REFUSE" | "WARN" {
  switch (accountType) {
    case "CASH":
    case "MOBILE_MONEY":
      return "REFUSE";
    case "BANK":
    case "ASSET":
    case "LIABILITY":
    case "INCOME":
    case "EXPENSE":
      return "WARN";
    default: {
      const unknownKind: never = accountType;
      void unknownKind;
      // A kind the database holds but this build does not know fails closed.
      return "REFUSE";
    }
  }
}

/** Each account kind as a refusal names it ("a mobile money account cannot pay ..."). */
const ACCOUNT_KIND_WORD: Record<AccountType, string> = {
  CASH: "cash",
  MOBILE_MONEY: "mobile money",
  BANK: "bank",
  ASSET: "asset",
  LIABILITY: "liability",
  INCOME: "income",
  EXPENSE: "expense",
};

/** "a cash", "a mobile money": a kind this build does not know (a row newer than the code) still reads as a sentence. */
const kindPhrase = (accountType: AccountType): string => {
  const word = (ACCOUNT_KIND_WORD as Partial<Record<string, string>>)[accountType];
  return word ? `a ${word}` : "this kind of";
};

/** The balance at which an account counts as below zero (the same half-cent `requireFunds` uses). */
export const isBelowZero = (balance: number) => balance < -0.005;

const money2 = (n: number) => (Math.round(n * 100) / 100).toFixed(2);

/**
 * The 400 for an account that refuses (expenseOverBalanceRule): what the account held before this posting and what the
 * posting took from it. `change: "INCREASE"` is an edit on the same account, which takes only the increase, so the
 * message names that ("this change needs 5.00 more") and not the whole expense. An account already below zero is
 * said to be so, not to "hold" a negative amount.
 */
export function overBalanceRefusalMessage(input: {
  accountName: string;
  accountType: AccountType;
  balanceAfter: number;
  taken: number;
  change: "EXPENSE" | "INCREASE";
}): string {
  const held = input.balanceAfter + input.taken;
  const holds = isBelowZero(held) ? `it is already below zero, at ${money2(held)}` : `it holds ${money2(held)}`;
  const needs = input.change === "INCREASE" ? `this change needs ${money2(input.taken)} more` : `this expense needs ${money2(input.taken)}`;
  return `Insufficient balance in ${input.accountName}: ${kindPhrase(input.accountType)} account cannot pay more than it holds (${holds}, ${needs})`;
}

/** The warning's sentence for an account that warns. */
export function bankOverBalanceMessage(accountName: string, balanceAfter: number): string {
  return `${accountName} held less than this expense. The expense is saved, and the account's balance is now ${money2(balanceAfter)}.`;
}
// ----- end expense over the balance -----

/**
 * Entries needed to move an Expense (money out of a Cash & Bank Account) from
 * `before` to `after`. `before: null` = created, `after: null` = deleted.
 * Same account → post only the difference; different account → reverse on the
 * old one and post in full on the new one.
 */
export function planExpenseAccountEntries(
  before: MoneyOutState | null,
  after: MoneyOutState | null,
): CashAndBankEntry[] {
  const beforeAccount = before?.accountId ?? null;
  const afterAccount = after?.accountId ?? null;

  if (before && after && beforeAccount && beforeAccount === afterAccount) {
    const diff = round(after.amount - before.amount);
    return diff >= 0 ? moneyOut(afterAccount, diff) : moneyIn(afterAccount, -diff);
  }

  return [
    ...(before ? moneyIn(beforeAccount, before.amount) : []),
    ...(after ? moneyOut(afterAccount, after.amount) : []),
  ];
}

/** Paying out a salary advance takes the money out of its pay-from account. */
export function planAdvanceDisbursementEntries(advance: {
  accountId: string;
  amount: number;
}): CashAndBankEntry[] {
  return planExpenseAccountEntries(null, advance);
}

/**
 * Cancelling an advance returns the unrepaid part to the Cash & Bank Account.
 * `disbursedAmount` is what was actually debited (0 for legacy advances that
 * were recorded without an AccountTransaction), so nothing is credited twice.
 */
export function planAdvanceCancellationEntries(advance: {
  accountId: string;
  remainingBalance: number;
  disbursedAmount: number;
}): CashAndBankEntry[] {
  const amount = Math.min(advance.remainingBalance, advance.disbursedAmount);
  return planExpenseAccountEntries({ accountId: advance.accountId, amount }, null);
}

/**
 * A Payment lands in its receiving account — except a Security Deposit applied
 * to rent at move-out, whose cash was already received as the deposit, and a
 * reservation's holding deposit transferred to the lease (brief 15 C), whose cash
 * arrived with the reservation.
 */
export function planPaymentEntries(payment: {
  accountId: string;
  amount: number;
  fromSecurityDeposit?: boolean | null;
  fromHoldingDeposit?: boolean | null;
}): CashAndBankEntry[] {
  return payment.fromSecurityDeposit || payment.fromHoldingDeposit ? [] : moneyIn(payment.accountId, payment.amount);
}

/**
 * Refunding or deleting a Payment takes its money back out — once: a Payment
 * already refunded (or a deposit application, which never moved cash) posts nothing.
 */
export function planPaymentReversalEntries(payment: {
  accountId: string;
  amount: number;
  fromSecurityDeposit?: boolean | null;
  fromHoldingDeposit?: boolean | null;
  alreadyRefunded?: boolean;
}): CashAndBankEntry[] {
  if (payment.alreadyRefunded) return [];
  return reverseEntries(planPaymentEntries(payment));
}

/** A Transfer moves money from one Cash & Bank Account (optional) into another. */
export function planTransferEntries(transfer: {
  fromAccountId?: string | null;
  toAccountId: string;
  amount: number;
}): CashAndBankEntry[] {
  if (transfer.fromAccountId && transfer.fromAccountId === transfer.toAccountId) {
    throw new CashAndBankRuleError("A Transfer needs two different Cash & Bank Accounts");
  }
  return [
    ...moneyIn(transfer.toAccountId, transfer.amount),
    ...moneyOut(transfer.fromAccountId, transfer.amount),
  ];
}

/** Paying a payroll line takes the net salary out of the pay-from account. */
export function planSalaryPaymentEntries(line: {
  accountId: string;
  netAmount: number;
}): CashAndBankEntry[] {
  return moneyOut(line.accountId, line.netAmount);
}

/** An Owner Top-up is money the Owner hands over: it lands in a Cash & Bank Account. */
export function planOwnerTopUpEntries(topUp: {
  accountId?: string | null;
  amount: number;
}): CashAndBankEntry[] {
  return moneyIn(requireAccount(topUp.accountId, "Owner Top-up"), topUp.amount);
}

/** An Owner Payout is paid out of a Cash & Bank Account. */
export function planOwnerPayoutEntries(payout: {
  accountId?: string | null;
  amount: number;
}): CashAndBankEntry[] {
  return moneyOut(requireAccount(payout.accountId, "Owner Payout"), payout.amount);
}

/**
 * An Owner Invoice Payment paid into a Cash & Bank Account lands there. One
 * paid from the Owner's balance moves only the Owner Ledger, never Cash & Bank.
 */
export function planOwnerInvoicePaymentEntries(payment: {
  source: "OWNER_BALANCE" | "ACCOUNT";
  accountId?: string | null;
  amount: number;
}): CashAndBankEntry[] {
  if (payment.source !== "ACCOUNT") return [];
  return moneyIn(requireAccount(payment.accountId, "Owner Invoice Payment"), payment.amount);
}

/**
 * Cancelling an Owner Invoice Payment takes back what it put into Cash & Bank.
 * A legacy ACCOUNT payment saved without an account posts nothing.
 */
export function planOwnerInvoicePaymentCancellationEntries(payment: {
  source: "OWNER_BALANCE" | "ACCOUNT";
  accountId?: string | null;
  amount: number;
}): CashAndBankEntry[] {
  if (payment.source !== "ACCOUNT" || !payment.accountId) return [];
  return reverseEntries(planOwnerInvoicePaymentEntries(payment));
}

/**
 * A Security Deposit refund moves money out only once it is actually paid to
 * the Tenant (status REFUNDED); then it must say which account paid it.
 */
export function planSecurityDepositRefundEntries(refund: {
  refundStatus?: string | null;
  refundAmount?: number | null;
  accountId?: string | null;
}): CashAndBankEntry[] {
  const amount = round(refund.refundAmount ?? 0);
  if (refund.refundStatus !== "REFUNDED" || amount <= 0) return [];
  return moneyOut(requireAccount(refund.accountId, "Security Deposit refund"), amount);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Setting a Cash & Bank Account's Opening Balance (once). The Opening Balance
 * becomes the first statement line, dated on or before every existing
 * transaction. History is kept: afterwards balance = Opening Balance + net of
 * all other transactions. Any part of today's balance its history does not
 * explain (`currentBalance - ledgerNet`) was already there, so it counts
 * towards the Opening Balance instead of being added twice.
 */
export function planOpeningBalance(input: {
  openingBalance: number;
  openingDate: Date;
  now: Date;
  alreadySet: boolean;
  currentBalance: number;
  /** Credits − debits of the account's existing AccountTransactions. */
  ledgerNet: number;
  earliestTransactionAt: Date | null;
}): { entryAmount: number; balanceAdjustment: number } {
  if (input.alreadySet) {
    throw new CashAndBankRuleError("This Cash & Bank Account's Opening Balance is already set");
  }
  if (!Number.isFinite(input.openingBalance) || input.openingBalance < 0) {
    throw new CashAndBankRuleError("Opening Balance cannot be negative");
  }
  if (Number.isNaN(input.openingDate.getTime())) {
    throw new CashAndBankRuleError("Opening date is required");
  }
  // A day of slack: a date picked "today" in the Company's timezone may be ahead of UTC.
  if (input.openingDate.getTime() > input.now.getTime() + DAY_MS) {
    throw new CashAndBankRuleError("Opening date cannot be in the future");
  }
  if (
    input.earliestTransactionAt &&
    input.openingDate.getTime() > input.earliestTransactionAt.getTime()
  ) {
    throw new CashAndBankRuleError(
      `Opening date must be on or before the account's first transaction (${input.earliestTransactionAt
        .toISOString()
        .slice(0, 10)})`,
    );
  }
  const entryAmount = round(input.openingBalance);
  const unexplained = round(input.currentBalance - input.ledgerNet);
  return { entryAmount, balanceAdjustment: round(entryAmount - unexplained) };
}

/** Statement order: by time, the Opening Balance first on its date. */
export function orderStatementTransactions<
  T extends { createdAt: Date; referenceType?: string | null },
>(rows: T[]): T[] {
  const rank = (r: T) => (r.referenceType === CASH_AND_BANK_REFERENCE.OPENING_BALANCE ? 0 : 1);
  return [...rows].sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || rank(a) - rank(b),
  );
}

/**
 * Two transactions changing the same account at once: MongoDB aborts one with
 * a write conflict (Prisma P2034). Re-running it is safe — nothing committed.
 *
 * F2, PostgreSQL only: a serialization failure (SQLSTATE 40001) comes as P2034
 * (Prisma 6.12, measured), but a DEADLOCK (40P01) comes as a
 * PrismaClientUnknownRequestError with no code, whose message carries
 * `PostgresError { code: "40P01", message: "deadlock detected", ... }` (measured:
 * docs/docs/findings/P3-F2-pg-money-concurrency). PostgreSQL rolled the loser
 * back whole, so it is as safe to re-run as MongoDB's write conflict. Matched by
 * that exact shape only: a business refusal that merely contains "40001" (an
 * amount, an invoice or account name) must never be retried.
 */
export function isRetryableWriteConflict(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: unknown; message?: unknown };
  if (e.code === "P2034") return true;
  const message = typeof e.message === "string" ? e.message : "";
  if (usePostgres && /PostgresError \{ code: "(40P01|40001)"/.test(message)) return true;
  return /write conflict|WriteConflict|TransientTransactionError/i.test(message);
}
