import { describe, expect, it } from "vitest";
import { normalizeJournalLines } from "./journal-rules";
import {
  planAdvanceCancellationJournal,
  planAdvanceDisbursementJournal,
  planAdvanceRecoveryJournal,
  planCashAndBankOpeningJournal,
  planExpenseJournal,
  planManualJournal,
  planManualJournalCashEntries,
  planSalaryPaymentJournal,
  planTransferJournal,
  type JournalLineInput,
} from "./posting-plans";

const balanced = (lines: JournalLineInput[]) => normalizeJournalLines(lines).total;

describe("planExpenseJournal", () => {
  const expense = {
    amount: 120,
    expenseCategoryId: "cat1",
    accountId: "cash",
    buildingId: "b1",
    unitId: "u1",
    chargedOwnerId: null,
  };
  it("debits the category's expense Ledger Account and credits the Cash & Bank Account", () => {
    const lines = planExpenseJournal(expense)!;
    expect(lines).toEqual([
      { expenseCategoryId: "cat1", debit: 120, buildingId: "b1", unitId: "u1" },
      { cashAndBankAccountId: "cash", credit: 120, buildingId: "b1" },
    ]);
    expect(balanced(lines)).toBe(120);
  });
  it("an Owner Charge debits Owner Funds Payable for that Owner instead", () => {
    const lines = planExpenseJournal({ ...expense, chargedOwnerId: "o1" })!;
    expect(lines[0]).toEqual({
      accountKey: "OWNER_FUNDS_PAYABLE",
      debit: 120,
      ownerId: "o1",
      buildingId: "b1",
      unitId: "u1",
    });
    expect(balanced(lines)).toBe(120);
  });
  it("nothing to post for $0 or a legacy Expense with no Cash & Bank Account", () => {
    expect(planExpenseJournal({ ...expense, amount: 0 })).toBeNull();
    expect(planExpenseJournal({ ...expense, accountId: null })).toBeNull();
  });
});

describe("payroll and salary advances", () => {
  it("paying a payroll line: Salaries against the Cash & Bank Account (net pay)", () => {
    const lines = planSalaryPaymentJournal({ netAmount: 450, accountId: "bank" })!;
    expect(lines).toEqual([
      { accountKey: "SALARIES", debit: 450 },
      { cashAndBankAccountId: "bank", credit: 450 },
    ]);
    expect(planSalaryPaymentJournal({ netAmount: 0, accountId: "bank" })).toBeNull();
  });
  it("paying out an advance: Salary Advances (asset) against cash", () => {
    const lines = planAdvanceDisbursementJournal({ amount: 100, accountId: "cash" })!;
    expect(lines).toEqual([
      { accountKey: "SALARY_ADVANCES", debit: 100 },
      { cashAndBankAccountId: "cash", credit: 100 },
    ]);
    expect(balanced(lines)).toBe(100);
  });
  it("recovering it through payroll turns the advance into salary cost", () => {
    expect(planAdvanceRecoveryJournal({ amount: 100 })).toEqual([
      { accountKey: "SALARIES", debit: 100 },
      { accountKey: "SALARY_ADVANCES", credit: 100 },
    ]);
    expect(planAdvanceRecoveryJournal({ amount: 0 })).toBeNull();
  });
  it("cancelling it returns the unrecovered part to cash", () => {
    expect(planAdvanceCancellationJournal({ amountReturned: 60, accountId: "cash" })).toEqual([
      { cashAndBankAccountId: "cash", debit: 60 },
      { accountKey: "SALARY_ADVANCES", credit: 60 },
    ]);
    expect(planAdvanceCancellationJournal({ amountReturned: 0, accountId: "cash" })).toBeNull();
  });
});

describe("planTransferJournal", () => {
  it("debits the receiving account and credits the paying one", () => {
    expect(planTransferJournal({ fromAccountId: "box", toAccountId: "bank", amount: 300 })).toEqual([
      { cashAndBankAccountId: "bank", debit: 300 },
      { cashAndBankAccountId: "box", credit: 300 },
    ]);
  });
  it("needs two different Cash & Bank Accounts", () => {
    expect(() => planTransferJournal({ fromAccountId: null, toAccountId: "bank", amount: 1 })).toThrow(
      /from/,
    );
    expect(() => planTransferJournal({ fromAccountId: "a", toAccountId: "a", amount: 1 })).toThrow(
      /different/,
    );
  });
});

describe("planCashAndBankOpeningJournal", () => {
  it("money already in a new account is an Opening Balance (equity)", () => {
    expect(planCashAndBankOpeningJournal({ accountId: "evc", amount: 250 })).toEqual([
      { cashAndBankAccountId: "evc", debit: 250 },
      { accountKey: "OPENING_BALANCES", credit: 250 },
    ]);
  });
  it("a downward adjustment swaps sides; zero posts nothing", () => {
    expect(planCashAndBankOpeningJournal({ accountId: "evc", amount: -5 })).toEqual([
      { cashAndBankAccountId: "evc", credit: 5 },
      { accountKey: "OPENING_BALANCES", debit: 5 },
    ]);
    expect(planCashAndBankOpeningJournal({ accountId: "evc", amount: 0 })).toBeNull();
  });
});

describe("planManualJournal", () => {
  const input = {
    date: "2026-10-03",
    memo: "Loan received from Salaam Bank",
    lines: [
      { ledgerAccountId: "bank", debit: "5000", credit: "" },
      { ledgerAccountId: "loans", debit: 0, credit: 5000 },
      { ledgerAccountId: "", debit: "", credit: "" },
    ],
  };
  it("parses the form: date, memo and lines (blank rows dropped)", () => {
    const plan = planManualJournal(input);
    expect(plan.memo).toBe("Loan received from Salaam Bank");
    expect(plan.date.toISOString()).toBe("2026-10-03T00:00:00.000Z");
    expect(plan.lines).toEqual([
      { ledgerAccountId: "bank", debit: 5000, credit: 0, memo: undefined },
      { ledgerAccountId: "loans", debit: 0, credit: 5000, memo: undefined },
    ]);
  });
  it("must balance", () => {
    expect(() =>
      planManualJournal({ ...input, lines: [input.lines[0], { ...input.lines[1], credit: 4000 }] }),
    ).toThrow(/does not balance/);
  });
  it("needs a memo and a date", () => {
    expect(() => planManualJournal({ ...input, memo: " " })).toThrow(/memo/);
    expect(() => planManualJournal({ ...input, date: "" })).toThrow(/date/);
  });
  it("needs an account on every line with an amount", () => {
    expect(() =>
      planManualJournal({ ...input, lines: [{ ledgerAccountId: "", debit: 5, credit: 0 }, input.lines[1]] }),
    ).toThrow(/Ledger Account/);
  });
  it("refuses a future date", () => {
    expect(() =>
      planManualJournal({ ...input, date: "2999-01-01" }, { now: new Date("2026-10-07") }),
    ).toThrow(/future/);
  });
});

describe("planManualJournalCashEntries", () => {
  it("a debit to a Cash & Bank Ledger Account is money in; a credit money out; others nothing", () => {
    expect(
      planManualJournalCashEntries([
        { cashAndBankAccountId: "bank", debit: 5000, credit: 0 },
        { cashAndBankAccountId: null, debit: 0, credit: 5000 },
        { cashAndBankAccountId: "cash", debit: 0, credit: 20.005 },
      ]),
    ).toEqual([
      { accountId: "bank", type: "CREDIT", amount: 5000 },
      { accountId: "cash", type: "DEBIT", amount: 20.01 },
    ]);
  });
});
