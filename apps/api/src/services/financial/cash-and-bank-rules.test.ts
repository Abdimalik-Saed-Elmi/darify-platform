import { describe, expect, it } from "vitest";
import {
  CashAndBankRuleError,
  expenseOverBalanceRule,
  overBalanceRefusalMessage,
  isRetryableWriteConflict,
  orderStatementTransactions,
  planAdvanceCancellationEntries,
  planAdvanceDisbursementEntries,
  planExpenseAccountEntries,
  planOpeningBalance,
  planOwnerInvoicePaymentCancellationEntries,
  planOwnerInvoicePaymentEntries,
  planOwnerPayoutEntries,
  planOwnerTopUpEntries,
  planPaymentEntries,
  planPaymentReversalEntries,
  planSalaryPaymentEntries,
  planSecurityDepositRefundEntries,
  planTransferEntries,
} from "./cash-and-bank-rules";

describe("salary advance entries", () => {
  it("debits the pay-from Cash & Bank Account when an advance is disbursed", () => {
    expect(planAdvanceDisbursementEntries({ accountId: "a1", amount: 200 })).toEqual([
      { accountId: "a1", type: "DEBIT", amount: 200 },
    ]);
  });

  it("credits back only the unrepaid part when a disbursed advance is cancelled", () => {
    expect(
      planAdvanceCancellationEntries({
        accountId: "a1",
        remainingBalance: 150,
        disbursedAmount: 200,
      }),
    ).toEqual([{ accountId: "a1", type: "CREDIT", amount: 150 }]);
  });

  it("credits nothing for an advance that never left a Cash & Bank Account or is fully repaid", () => {
    expect(
      planAdvanceCancellationEntries({
        accountId: "a1",
        remainingBalance: 200,
        disbursedAmount: 0,
      }),
    ).toEqual([]);
    expect(
      planAdvanceCancellationEntries({
        accountId: "a1",
        remainingBalance: 0,
        disbursedAmount: 200,
      }),
    ).toEqual([]);
  });
});

describe("planExpenseAccountEntries", () => {
  it("debits the Cash & Bank Account when an Expense is created", () => {
    expect(
      planExpenseAccountEntries(null, { accountId: "a1", amount: 100 }),
    ).toEqual([{ accountId: "a1", type: "DEBIT", amount: 100 }]);
  });

  it("credits the Cash & Bank Account back when an Expense is deleted", () => {
    expect(
      planExpenseAccountEntries({ accountId: "a1", amount: 100 }, null),
    ).toEqual([{ accountId: "a1", type: "CREDIT", amount: 100 }]);
  });

  it("posts only the extra amount when an Expense grows", () => {
    expect(
      planExpenseAccountEntries(
        { accountId: "a1", amount: 100 },
        { accountId: "a1", amount: 130 },
      ),
    ).toEqual([{ accountId: "a1", type: "DEBIT", amount: 30 }]);
  });

  it("credits the difference when an Expense shrinks", () => {
    expect(
      planExpenseAccountEntries(
        { accountId: "a1", amount: 100 },
        { accountId: "a1", amount: 75.5 },
      ),
    ).toEqual([{ accountId: "a1", type: "CREDIT", amount: 24.5 }]);
  });

  it("posts nothing when amount and Cash & Bank Account are unchanged", () => {
    expect(
      planExpenseAccountEntries(
        { accountId: "a1", amount: 100 },
        { accountId: "a1", amount: 100 },
      ),
    ).toEqual([]);
  });

  it("reverses on the old Cash & Bank Account and reposts on the new one when the account changes", () => {
    expect(
      planExpenseAccountEntries(
        { accountId: "a1", amount: 100 },
        { accountId: "a2", amount: 120 },
      ),
    ).toEqual([
      { accountId: "a1", type: "CREDIT", amount: 100 },
      { accountId: "a2", type: "DEBIT", amount: 120 },
    ]);
  });

  it("handles adding or removing the Cash & Bank Account", () => {
    expect(
      planExpenseAccountEntries(
        { accountId: null, amount: 100 },
        { accountId: "a2", amount: 100 },
      ),
    ).toEqual([{ accountId: "a2", type: "DEBIT", amount: 100 }]);
    expect(
      planExpenseAccountEntries(
        { accountId: "a1", amount: 100 },
        { accountId: null, amount: 100 },
      ),
    ).toEqual([{ accountId: "a1", type: "CREDIT", amount: 100 }]);
  });

  it("ignores floating-point noise and zero amounts", () => {
    expect(
      planExpenseAccountEntries(
        { accountId: "a1", amount: 0.1 + 0.2 },
        { accountId: "a1", amount: 0.3 },
      ),
    ).toEqual([]);
    expect(planExpenseAccountEntries(null, { accountId: "a1", amount: 0 })).toEqual([]);
  });
});

describe("Payment entries", () => {
  it("credits the receiving Cash & Bank Account", () => {
    expect(planPaymentEntries({ accountId: "a1", amount: 250 })).toEqual([
      { accountId: "a1", type: "CREDIT", amount: 250 },
    ]);
  });

  it("moves no money for a Security Deposit applied to rent", () => {
    expect(
      planPaymentEntries({ accountId: "a1", amount: 250, fromSecurityDeposit: true }),
    ).toEqual([]);
  });

  it("takes the money back out when a Payment is refunded or deleted", () => {
    expect(planPaymentReversalEntries({ accountId: "a1", amount: 250 })).toEqual([
      { accountId: "a1", type: "DEBIT", amount: 250 },
    ]);
  });

  it("does not reverse twice for an already-refunded Payment or a deposit application", () => {
    expect(
      planPaymentReversalEntries({ accountId: "a1", amount: 250, alreadyRefunded: true }),
    ).toEqual([]);
    expect(
      planPaymentReversalEntries({ accountId: "a1", amount: 250, fromSecurityDeposit: true }),
    ).toEqual([]);
  });
});

describe("Transfer entries", () => {
  it("moves money out of the source and into the destination", () => {
    expect(
      planTransferEntries({ fromAccountId: "cash", toAccountId: "bank", amount: 900 }),
    ).toEqual([
      { accountId: "bank", type: "CREDIT", amount: 900 },
      { accountId: "cash", type: "DEBIT", amount: 900 },
    ]);
  });

  it("only credits the destination when there is no source", () => {
    expect(
      planTransferEntries({ fromAccountId: null, toAccountId: "bank", amount: 900 }),
    ).toEqual([{ accountId: "bank", type: "CREDIT", amount: 900 }]);
  });

  it("rejects a Transfer into the account it leaves", () => {
    expect(() =>
      planTransferEntries({ fromAccountId: "bank", toAccountId: "bank", amount: 900 }),
    ).toThrow(CashAndBankRuleError);
  });
});

describe("salary payment entries", () => {
  it("debits the pay-from Cash & Bank Account by the net salary", () => {
    expect(planSalaryPaymentEntries({ accountId: "a1", netAmount: 480 })).toEqual([
      { accountId: "a1", type: "DEBIT", amount: 480 },
    ]);
  });
});

describe("Owner Top-up and Owner Payout entries", () => {
  it("an Owner Top-up moves money into the chosen Cash & Bank Account", () => {
    expect(planOwnerTopUpEntries({ accountId: "a1", amount: 300 })).toEqual([
      { accountId: "a1", type: "CREDIT", amount: 300 },
    ]);
  });

  it("an Owner Payout moves money out of the chosen Cash & Bank Account", () => {
    expect(planOwnerPayoutEntries({ accountId: "a1", amount: 300 })).toEqual([
      { accountId: "a1", type: "DEBIT", amount: 300 },
    ]);
  });

  it("both require a Cash & Bank Account", () => {
    expect(() => planOwnerTopUpEntries({ accountId: null, amount: 300 })).toThrow(
      /Cash & Bank Account/,
    );
    expect(() => planOwnerPayoutEntries({ accountId: "", amount: 300 })).toThrow(
      CashAndBankRuleError,
    );
  });
});

describe("Owner Invoice Payment entries", () => {
  it("a payment into a Cash & Bank Account credits that account", () => {
    expect(
      planOwnerInvoicePaymentEntries({ source: "ACCOUNT", accountId: "a1", amount: 120 }),
    ).toEqual([{ accountId: "a1", type: "CREDIT", amount: 120 }]);
  });

  it("a payment from the Owner's balance never touches Cash & Bank", () => {
    expect(
      planOwnerInvoicePaymentEntries({ source: "OWNER_BALANCE", accountId: "a1", amount: 120 }),
    ).toEqual([]);
  });

  it("a payment into Cash & Bank requires an account", () => {
    expect(() =>
      planOwnerInvoicePaymentEntries({ source: "ACCOUNT", accountId: null, amount: 120 }),
    ).toThrow(CashAndBankRuleError);
  });

  it("cancelling takes the money back out of the same account", () => {
    expect(
      planOwnerInvoicePaymentCancellationEntries({
        source: "ACCOUNT",
        accountId: "a1",
        amount: 120,
      }),
    ).toEqual([{ accountId: "a1", type: "DEBIT", amount: 120 }]);
  });

  it("cancelling a balance payment or a legacy payment without an account posts nothing", () => {
    expect(
      planOwnerInvoicePaymentCancellationEntries({
        source: "OWNER_BALANCE",
        accountId: null,
        amount: 120,
      }),
    ).toEqual([]);
    expect(
      planOwnerInvoicePaymentCancellationEntries({ source: "ACCOUNT", accountId: null, amount: 120 }),
    ).toEqual([]);
  });
});

describe("Security Deposit refund entries", () => {
  it("a refund paid to the Tenant moves money out of the chosen account", () => {
    expect(
      planSecurityDepositRefundEntries({
        refundStatus: "REFUNDED",
        refundAmount: 400,
        accountId: "a1",
      }),
    ).toEqual([{ accountId: "a1", type: "DEBIT", amount: 400 }]);
  });

  it("a refund paid to the Tenant requires a Cash & Bank Account", () => {
    expect(() =>
      planSecurityDepositRefundEntries({ refundStatus: "REFUNDED", refundAmount: 400 }),
    ).toThrow(/Cash & Bank Account/);
  });

  it("moves nothing while the refund is pending or forfeited, or when nothing is due", () => {
    for (const refundStatus of ["PENDING", "FORFEITED", undefined]) {
      expect(planSecurityDepositRefundEntries({ refundStatus, refundAmount: 400 })).toEqual(
        [],
      );
    }
    expect(
      planSecurityDepositRefundEntries({ refundStatus: "REFUNDED", refundAmount: 0 }),
    ).toEqual([]);
  });
});

describe("planOpeningBalance", () => {
  const now = new Date("2026-10-04T12:00:00Z");
  const fresh = {
    now,
    alreadySet: false,
    currentBalance: 0,
    ledgerNet: 0,
    earliestTransactionAt: null,
  };

  it("a new account's Opening Balance becomes its balance", () => {
    expect(
      planOpeningBalance({
        ...fresh,
        openingBalance: 1500,
        openingDate: new Date("2026-10-01"),
      }),
    ).toEqual({ entryAmount: 1500, balanceAdjustment: 1500 });
  });

  it("an existing account keeps its history and adds the Opening Balance under it", () => {
    // History netted +200 from zero; the cash box actually started with 500.
    expect(
      planOpeningBalance({
        ...fresh,
        openingBalance: 500,
        openingDate: new Date("2026-01-01"),
        currentBalance: 200,
        ledgerNet: 200,
        earliestTransactionAt: new Date("2026-01-05"),
      }),
    ).toEqual({ entryAmount: 500, balanceAdjustment: 500 });
  });

  it("a balance its history does not explain counts towards the Opening Balance", () => {
    // Balance 700 but history only explains 200: 500 was already there.
    expect(
      planOpeningBalance({
        ...fresh,
        openingBalance: 500,
        openingDate: new Date("2026-01-01"),
        currentBalance: 700,
        ledgerNet: 200,
        earliestTransactionAt: new Date("2026-01-05"),
      }),
    ).toEqual({ entryAmount: 500, balanceAdjustment: 0 });
  });

  it("can be set only once", () => {
    expect(() =>
      planOpeningBalance({
        ...fresh,
        alreadySet: true,
        openingBalance: 500,
        openingDate: new Date("2026-01-01"),
      }),
    ).toThrow(/already/);
  });

  it("is dated on or before the account's first transaction, and never in the future", () => {
    expect(() =>
      planOpeningBalance({
        ...fresh,
        openingBalance: 500,
        openingDate: new Date("2026-02-01"),
        earliestTransactionAt: new Date("2026-01-05T10:00:00Z"),
      }),
    ).toThrow(CashAndBankRuleError);
    expect(() =>
      planOpeningBalance({
        ...fresh,
        openingBalance: 500,
        openingDate: new Date("2026-10-10"),
      }),
    ).toThrow(/future/);
  });

  it("rejects a negative Opening Balance", () => {
    expect(() =>
      planOpeningBalance({
        ...fresh,
        openingBalance: -1,
        openingDate: new Date("2026-01-01"),
      }),
    ).toThrow(CashAndBankRuleError);
  });
});

describe("orderStatementTransactions", () => {
  it("puts the Opening Balance first on its date, then the rest by time", () => {
    const at = new Date("2026-01-05T00:00:00Z");
    const rows = [
      { id: "p1", createdAt: new Date("2026-01-05T09:00:00Z"), referenceType: "PAYMENT" },
      { id: "x", createdAt: at, referenceType: "EXPENSE" },
      { id: "ob", createdAt: at, referenceType: "OPENING_BALANCE" },
    ];
    expect(orderStatementTransactions(rows).map((r) => r.id)).toEqual(["ob", "x", "p1"]);
  });
});

describe("isRetryableWriteConflict", () => {
  it("recognises Prisma and MongoDB write conflicts", () => {
    expect(isRetryableWriteConflict({ code: "P2034" })).toBe(true);
    expect(
      isRetryableWriteConflict(
        new Error("Transaction failed due to a write conflict or a deadlock"),
      ),
    ).toBe(true);
    expect(
      isRetryableWriteConflict({ message: "WriteConflict error: this operation conflicted" }),
    ).toBe(true);
  });

  it("does not retry ordinary failures", () => {
    expect(isRetryableWriteConflict(new Error("Insufficient balance"))).toBe(false);
    expect(isRetryableWriteConflict(null)).toBe(false);
    expect(isRetryableWriteConflict({ code: "P2002" })).toBe(false);
  });
});

describe("an expense over the balance (owner rulings, 21 Dec 2026)", () => {
  it("cash and mobile money refuse; a bank and the legacy kinds warn", () => {
    expect((["CASH", "MOBILE_MONEY"] as const).map(expenseOverBalanceRule)).toEqual(["REFUSE", "REFUSE"]);
    expect((["BANK", "ASSET", "LIABILITY", "INCOME", "EXPENSE"] as const).map(expenseOverBalanceRule)).toEqual(["WARN", "WARN", "WARN", "WARN", "WARN"]);
  });

  it("a kind this build does not know is refused, and the refusal still reads as a sentence", () => {
    const unknown = "CRYPTO" as never;
    expect(expenseOverBalanceRule(unknown)).toBe("REFUSE");
    expect(overBalanceRefusalMessage({ accountName: "Invented vault", accountType: unknown, balanceAfter: -5, taken: 15, change: "EXPENSE" })).toBe(
      "Insufficient balance in Invented vault: this kind of account cannot pay more than it holds (it holds 10.00, this expense needs 15.00)",
    );
  });
});
