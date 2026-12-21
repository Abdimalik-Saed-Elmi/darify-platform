/**
 * Posting plans: each business event turned into Journal Entry lines (pure, no
 * Prisma). A plan returns null when the event moves no money (nothing to post).
 * `postJournalEntry` / `syncJournalEntry` (books.service.ts) resolve the
 * account references, validate balance and write the entry.
 */
import { JournalRuleError, normalizeJournalLines, roundMoney } from "./journal-rules";
import type { SystemAccountKey } from "./chart-of-accounts";
import type { CashAndBankEntry } from "@/services/financial/cash-and-bank-rules";

/**
 * One line of a Journal Entry to post. Address the Ledger Account with exactly
 * one of: `accountKey` (built-in, e.g. "RENT_RECEIVABLE"), `cashAndBankAccountId`
 * (the Cash & Bank Account's own Ledger Account), `expenseCategoryId` (the
 * category's expense Ledger Account) or `ledgerAccountId`.
 */
export type JournalLineInput = {
  accountKey?: SystemAccountKey;
  cashAndBankAccountId?: string;
  expenseCategoryId?: string;
  ledgerAccountId?: string;
  debit?: number;
  credit?: number;
  memo?: string;
  /** Dimensions for reports (Expenses by Building, Owner detail…). */
  buildingId?: string | null;
  unitId?: string | null;
  ownerId?: string | null;
  /** The Supplier the line belongs to (supplier utility share, Owed to Suppliers). */
  supplierId?: string | null;
  /** brief 9 AS (A1 C-6): the Fund the line belongs to (association Books only; never on the Company's). */
  fundRef?: string | null;
};

/**
 * `JournalEntry.sourceType` of each event that posts. Stored on rows — never
 * rename a value. Tickets 12–16 add theirs here (INVOICE, PAYMENT, OWNER_PAYOUT,
 * BULK_UTILITY_BILL, STOCK_IN, SHOP_SALE, OPENING_BALANCES…).
 */
export const JOURNAL_SOURCE = {
  EXPENSE: "EXPENSE",
  /** Paying a payroll line (sourceId = PayrollLine.id). */
  PAYROLL_LINE: "PAYROLL_LINE",
  /** Salary advances recovered when a payroll line is processed (sourceId = PayrollLine.id). */
  ADVANCE_RECOVERY: "ADVANCE_RECOVERY",
  /** Paying out a salary advance (sourceId = SalaryAdvance.id). */
  SALARY_ADVANCE: "SALARY_ADVANCE",
  /** Cancelling a salary advance (sourceId = SalaryAdvance.id). */
  SALARY_ADVANCE_CANCEL: "SALARY_ADVANCE_CANCEL",
  /** A Transfer between Cash & Bank Accounts (sourceId = BankDeposit.id). */
  TRANSFER: "TRANSFER",
  /** A Cash & Bank Account's Opening Balance dated on/after the Books Start Date (sourceId = Account.id). */
  CASH_AND_BANK_OPENING: "CASH_AND_BANK_OPENING",
  /** An admin's Manual Journal (sourceId null). */
  MANUAL: "MANUAL",
  /** Issuing an Invoice to a Tenant (sourceId = Invoice.id); re-posted when it is edited. */
  INVOICE: "INVOICE",
  /** A Payment against an Invoice (sourceId = FinancialPayment.id); reversed when cancelled or refunded. */
  PAYMENT: "PAYMENT",
  /** What a partial refund left in the Cash & Bank Account (sourceId = FinancialPayment.id). */
  PAYMENT_REFUND_KEPT: "PAYMENT_REFUND_KEPT",
  /** An Owner Payout (sourceId = OwnerLedgerTransaction.id). */
  OWNER_PAYOUT: "OWNER_PAYOUT",
  /** An Owner Top-up (sourceId = OwnerLedgerTransaction.id). */
  OWNER_TOP_UP: "OWNER_TOP_UP",
  /** Damage / cleaning / other deductions kept from a Security Deposit at move-out (sourceId = Lease.id). */
  DEPOSIT_SETTLEMENT: "DEPOSIT_SETTLEMENT",
  /** A Security Deposit refunded to the Tenant (sourceId = Lease.id). */
  SECURITY_DEPOSIT_REFUND: "SECURITY_DEPOSIT_REFUND",
  /** Issuing an Owner Invoice (sourceId = OwnerInvoice.id); reversed when cancelled. */
  OWNER_INVOICE: "OWNER_INVOICE",
  /** An Owner Invoice Payment (sourceId = OwnerInvoicePayment.id); reversed when cancelled. */
  OWNER_INVOICE_PAYMENT: "OWNER_INVOICE_PAYMENT",
  /** A Bulk Utility Bill from an in-house utility Supplier (sourceId = BulkUtilityBill.id); reversed when cancelled. */
  BULK_UTILITY_BILL: "BULK_UTILITY_BILL",
  /** A payment of a Bulk Utility Bill (sourceId = BulkUtilityBillPayment.id); reversed when cancelled. */
  BULK_UTILITY_BILL_PAYMENT: "BULK_UTILITY_BILL_PAYMENT",
  /** A Supplier Bill bought on credit (sourceId = SupplierBill.id); reversed when cancelled. */
  SUPPLIER_BILL: "SUPPLIER_BILL",
  /** A payment to a Supplier on one of its bills (sourceId = SupplierPayment.id); reversed when cancelled. */
  SUPPLIER_PAYMENT: "SUPPLIER_PAYMENT",
  /** A paid Stock In of a Supply or Shop Product (sourceId = StockBatch.id). */
  STOCK_IN: "STOCK_IN",
  /** An item's Opening Stock batch dated on/after the Books Start Date (sourceId = StockBatch.id). */
  STOCK_OPENING: "STOCK_OPENING",
  /** Using a Supply (sourceId = InventoryUsage.id). */
  SUPPLY_USAGE: "SUPPLY_USAGE",
  /** A Shop sale (sourceId = PosSale.id); a void is its Reversal. */
  SHOP_SALE: "SHOP_SALE",
  /** A Shop Account payment (sourceId = PosTenantPayment.id). */
  SHOP_ACCOUNT_PAYMENT: "SHOP_ACCOUNT_PAYMENT",
  /** A Stock Adjustment: stock lost or a cost write-down (sourceId = StockAdjustment.id). */
  STOCK_ADJUSTMENT: "STOCK_ADJUSTMENT",
  /** An admin's opening balance for one Ledger Account with no records behind it (Loans, Capital…), at the start (sourceId = LedgerAccount.id). */
  ACCOUNT_OPENING: "ACCOUNT_OPENING",
  /** The one opening entry at the Books Start Date (sourceId = companyId); re-opened only by its Reversal. */
  OPENING_BALANCES: "OPENING_BALANCES",
  /**
   * Something from before the Books Start Date that got its value after the
   * Opening Balances were confirmed, posted against Opening Balances on the
   * start date (sourceId = "batch:<StockBatch.id>" or "cash:<Account.id>").
   */
  OPENING_CATCH_UP: "OPENING_CATCH_UP",
  /** An association Levy (sourceId = Levy.id, assoc_levies), in the association's Book (levy-posting-plans.ts). */
  ASSOC_LEVY: "ASSOC_LEVY",
  /** A sales reservation deposit received and held for the buyer (sourceId = Deal.id). Brief 8 G. */
  SALES_DEPOSIT_RECEIVED: "SALES_DEPOSIT_RECEIVED",
  /** A held sales deposit refunded to the buyer: the deal was withdrawn or fell through (sourceId = Deal.id). */
  SALES_DEPOSIT_REFUND: "SALES_DEPOSIT_REFUND",
  /** A held sales deposit forfeited by the buyer, now owed to the seller (sourceId = Deal.id). */
  SALES_DEPOSIT_FORFEIT: "SALES_DEPOSIT_FORFEIT",
  /** A held sales deposit applied to the price at closing, now owed to the seller (sourceId = Deal.id). */
  SALES_DEPOSIT_APPLIED: "SALES_DEPOSIT_APPLIED",
  // ----- brief 9 SA -----
  /**
   * A held sales deposit's recorded amount corrected, up or down, by the difference
   * (deposit-correction-posting-plans.ts; sourceId = "<Deal.id>:correction:<Deal.version>").
   */
  SALES_DEPOSIT_CORRECTION: "SALES_DEPOSIT_CORRECTION",
  // ----- end brief 9 SA -----
  // ----- brief 14 D -----
  /** A PM holding deposit received and held for a prospective tenant (sourceId = Reservation.id, pm_reservations). R10-D5. */
  HOLDING_DEPOSIT_RECEIVED: "HOLDING_DEPOSIT_RECEIVED",
  /** A held PM holding deposit refunded to the prospective tenant (sourceId = Reservation.id). R10-D5. */
  HOLDING_DEPOSIT_REFUND: "HOLDING_DEPOSIT_REFUND",
  // ----- end brief 14 D -----
  // ----- brief 15 C -----
  /**
   * A held PM holding deposit forfeited: Dr Holding Deposits Held / Cr Forfeited Holding Deposits, owed
   * to owners (sourceId = Reservation.id). R10-R6 (a). Never income. A conversion posts no source of its
   * own: its transfer is a PAYMENT (fromHoldingDeposit), its excess a HOLDING_DEPOSIT_REFUND.
   */
  HOLDING_DEPOSIT_FORFEIT: "HOLDING_DEPOSIT_FORFEIT",
  // ----- end brief 15 C -----
} as const;

export type JournalSourceType = (typeof JOURNAL_SOURCE)[keyof typeof JOURNAL_SOURCE] | (string & {});

const positive = (n: number | null | undefined) => roundMoney(Math.abs(n ?? 0)) > 0;

/**
 * Expense: the category's expense Ledger Account (or, when it became an Owner
 * Charge, Owner Funds Payable for that Owner) against the Cash & Bank Account.
 */
export function planExpenseJournal(expense: {
  amount: number;
  expenseCategoryId: string;
  accountId: string | null;
  buildingId?: string | null;
  unitId?: string | null;
  chargedOwnerId?: string | null;
}): JournalLineInput[] | null {
  if (!expense.accountId || !positive(expense.amount)) return null;
  const amount = roundMoney(expense.amount);
  const dims = {
    ...(expense.buildingId ? { buildingId: expense.buildingId } : {}),
    ...(expense.unitId ? { unitId: expense.unitId } : {}),
  };
  const debit: JournalLineInput = expense.chargedOwnerId
    ? { accountKey: "OWNER_FUNDS_PAYABLE", debit: amount, ownerId: expense.chargedOwnerId, ...dims }
    : { expenseCategoryId: expense.expenseCategoryId, debit: amount, ...dims };
  return [
    debit,
    {
      cashAndBankAccountId: expense.accountId,
      credit: amount,
      ...(expense.buildingId ? { buildingId: expense.buildingId } : {}),
    },
  ];
}

/** Paying a payroll line: Salaries against the Cash & Bank Account, for the net pay. */
export function planSalaryPaymentJournal(line: {
  netAmount: number;
  accountId: string;
}): JournalLineInput[] | null {
  if (!positive(line.netAmount)) return null;
  const amount = roundMoney(line.netAmount);
  return [
    { accountKey: "SALARIES", debit: amount },
    { cashAndBankAccountId: line.accountId, credit: amount },
  ];
}

/** Paying out a salary advance: it is owed back by the staff member (an asset), not a cost. */
export function planAdvanceDisbursementJournal(advance: {
  amount: number;
  accountId: string;
}): JournalLineInput[] | null {
  if (!positive(advance.amount)) return null;
  const amount = roundMoney(advance.amount);
  return [
    { accountKey: "SALARY_ADVANCES", debit: amount },
    { cashAndBankAccountId: advance.accountId, credit: amount },
  ];
}

/** Recovering advances through payroll: the advance becomes part of the salary cost. */
export function planAdvanceRecoveryJournal(recovery: { amount: number }): JournalLineInput[] | null {
  if (!positive(recovery.amount)) return null;
  const amount = roundMoney(recovery.amount);
  return [
    { accountKey: "SALARIES", debit: amount },
    { accountKey: "SALARY_ADVANCES", credit: amount },
  ];
}

/** Cancelling an advance: its unrecovered part comes back into the Cash & Bank Account. */
export function planAdvanceCancellationJournal(cancel: {
  amountReturned: number;
  accountId: string;
}): JournalLineInput[] | null {
  if (!positive(cancel.amountReturned)) return null;
  const amount = roundMoney(cancel.amountReturned);
  return [
    { cashAndBankAccountId: cancel.accountId, debit: amount },
    { accountKey: "SALARY_ADVANCES", credit: amount },
  ];
}

/** A Transfer: the receiving Cash & Bank Account against the paying one. */
export function planTransferJournal(transfer: {
  fromAccountId?: string | null;
  toAccountId: string;
  amount: number;
}): JournalLineInput[] | null {
  if (!transfer.fromAccountId) {
    throw new JournalRuleError("Choose the Cash & Bank Account the Transfer comes from");
  }
  if (transfer.fromAccountId === transfer.toAccountId) {
    throw new JournalRuleError("A Transfer needs two different Cash & Bank Accounts");
  }
  if (!positive(transfer.amount)) return null;
  const amount = roundMoney(transfer.amount);
  return [
    { cashAndBankAccountId: transfer.toAccountId, debit: amount },
    { cashAndBankAccountId: transfer.fromAccountId, credit: amount },
  ];
}

/**
 * Money a Cash & Bank Account already held when it was opened (on or after the
 * Books Start Date): the account against Opening Balances. A negative amount
 * (an adjustment down) swaps sides.
 */
export function planCashAndBankOpeningJournal(opening: {
  accountId: string;
  amount: number;
}): JournalLineInput[] | null {
  if (!positive(opening.amount)) return null;
  const amount = roundMoney(Math.abs(opening.amount));
  return opening.amount > 0
    ? [
        { cashAndBankAccountId: opening.accountId, debit: amount },
        { accountKey: "OPENING_BALANCES", credit: amount },
      ]
    : [
        { cashAndBankAccountId: opening.accountId, credit: amount },
        { accountKey: "OPENING_BALANCES", debit: amount },
      ];
}

const DAY_MS = 24 * 60 * 60 * 1000;

const toAmount = (v: unknown): number => {
  if (v === null || v === undefined || v === "") return 0;
  const n = typeof v === "number" ? v : Number(String(v).trim());
  if (!Number.isFinite(n)) throw new JournalRuleError("Every amount must be a number");
  // In cents, or refused: normalizeJournalLines would otherwise round 100.005 to 100.01 without a word.
  if (roundMoney(n) !== n) throw new JournalRuleError("Every amount must be a number with at most two decimals");
  return n;
};

/** An admin's Manual Journal form → a dated, balanced entry. Blank rows are ignored. */
export function planManualJournal(
  input: {
    date?: unknown;
    memo?: unknown;
    lines?: { ledgerAccountId?: unknown; debit?: unknown; credit?: unknown; memo?: unknown }[];
  },
  options: { now?: Date } = {},
): {
  date: Date;
  memo: string;
  lines: { ledgerAccountId: string; debit: number; credit: number; memo?: string }[];
} {
  const memo = typeof input.memo === "string" ? input.memo.trim() : "";
  if (!memo) throw new JournalRuleError("A Manual Journal needs a memo saying what it records");
  const rawDate = typeof input.date === "string" ? input.date.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
    throw new JournalRuleError("A Manual Journal needs a date (YYYY-MM-DD)");
  }
  const date = new Date(`${rawDate}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) throw new JournalRuleError("A Manual Journal needs a valid date");
  const now = options.now ?? new Date();
  if (date.getTime() > now.getTime() + DAY_MS) {
    throw new JournalRuleError("A Manual Journal cannot be dated in the future");
  }

  const lines = (input.lines ?? [])
    .map((l) => ({
      ledgerAccountId: typeof l.ledgerAccountId === "string" ? l.ledgerAccountId.trim() : "",
      debit: toAmount(l.debit),
      credit: toAmount(l.credit),
      memo: typeof l.memo === "string" && l.memo.trim() ? l.memo.trim() : undefined,
    }))
    .filter((l) => l.ledgerAccountId || l.debit !== 0 || l.credit !== 0);
  if (lines.some((l) => !l.ledgerAccountId)) {
    throw new JournalRuleError("Choose a Ledger Account on every line with an amount");
  }
  const normalized = normalizeJournalLines(lines);
  return { date, memo, lines: normalized.lines };
}

/**
 * The Cash & Bank side of a Manual Journal: a debit to a Cash & Bank Account's
 * Ledger Account is money into it, a credit money out — posted to the account
 * too, so its balance keeps agreeing with its Ledger Account.
 */
export function planManualJournalCashEntries(
  lines: { cashAndBankAccountId?: string | null; debit: number; credit: number }[],
): CashAndBankEntry[] {
  return lines.flatMap((l): CashAndBankEntry[] => {
    if (!l.cashAndBankAccountId) return [];
    if (l.debit > 0) return [{ accountId: l.cashAndBankAccountId, type: "CREDIT", amount: roundMoney(l.debit) }];
    if (l.credit > 0) return [{ accountId: l.cashAndBankAccountId, type: "DEBIT", amount: roundMoney(l.credit) }];
    return [];
  });
}
