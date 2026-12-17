import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { ensureChartOfAccounts, getLedgerTotals } from "./books.service";
import { syncExpenseMoney, type ExpenseBooksState } from "@/services/financial/expense-money.service";
import { cancelSalaryAdvance, disburseSalaryAdvance, paySalaryLine, recoverSalaryAdvances } from "@/services/hrm/payroll-money.service";
import { postTransfer, undoTransfer, type TransferBooksState } from "./event-postings.service";

const C = "c1";
const start = new Date("2026-10-01T00:00:00Z");
const day = (d: string) => new Date(`${d}T00:00:00Z`);

async function setup(options: { started?: boolean } = {}) {
  const db = new FakePrisma();
  db.defaults.expenseCategory = { isActive: true, isDeleted: false };
  db.defaults.ownerLedgerTransaction = { isDeleted: false };
  for (const [id, name, balance] of [
    ["cash", "Cash box", 1000],
    ["bank", "Salaam Bank", 5000],
    ["evc", "EVC", 0],
  ] as const) {
    db.seed("account", { id, companyId: C, name, balance, isDeleted: false, isActive: true });
  }
  db.seed("expenseCategory", { id: "repairs", companyId: C, name: "Repairs" });
  db.seed("expenseCategory", { id: "guards", companyId: C, name: "Security guards" });
  if (options.started !== false) {
    db.seed("booksSettings", { companyId: C, booksStartDate: start, chartVersion: 0, lastManualJournalNumber: 0 });
  }
  await ensureChartOfAccounts(db.direct, C);
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) =>
    withCashAndBankTransaction(work, { client: db.runner });
  // Balances when the books start (Opening Balances come in ticket 15).
  const openingCash = Object.fromEntries(db.all("account").map((a) => [a.id, a.balance as number]));
  return { db, run, openingCash };
}
type Ctx = Awaited<ReturnType<typeof setup>>;

const r2 = (n: number) => Math.round(n * 100) / 100;

async function ledgerBalance(ctx: Ctx, where: Record<string, unknown>) {
  const account = ctx.db
    .all("ledgerAccount")
    .find((a) => Object.entries(where).every(([k, v]) => a[k] === v));
  if (!account) return 0;
  const t = (await getLedgerTotals(ctx.db.direct, C)).get(account.id as string);
  return t ? r2(t.debit - t.credit) : 0;
}

/** Each Cash & Bank Account's movement since the books started equals its Ledger Account. */
async function expectCashMatchesLedger(ctx: Ctx) {
  for (const account of ctx.db.all("account")) {
    const moved = r2((account.balance as number) - ctx.openingCash[account.id as string]);
    expect({ id: account.id, ledger: await ledgerBalance(ctx, { cashAndBankAccountId: account.id }) }).toEqual({
      id: account.id,
      ledger: moved,
    });
  }
}

function expectEveryEntryBalanced(db: FakePrisma) {
  const net = new Map<string, number>();
  for (const l of db.all("journalLine")) {
    const k = l.journalEntryId as string;
    net.set(k, (net.get(k) ?? 0) + Math.round(((l.debit as number) - (l.credit as number)) * 100));
  }
  expect([...net.values()].filter((v) => v !== 0)).toEqual([]);
}

const expense = (over: Partial<ExpenseBooksState> = {}): ExpenseBooksState => ({
  id: "e1",
  title: "Pump repair",
  amount: 120,
  accountId: "cash",
  categoryId: "repairs",
  expenseDate: day("2026-10-03"),
  createdAt: day("2026-10-03"),
  buildingId: "b1",
  unitId: null,
  isOwnerChargeable: false,
  ...over,
});

async function createExpense(ctx: Ctx, e: ExpenseBooksState) {
  await ctx.run(async (tx) => {
    await tx.expense.create({ data: { ...e, companyId: C } });
    await syncExpenseMoney(tx, { companyId: C, expenseId: e.id, before: null, after: e });
  });
}

describe("Expense", () => {
  it("record + cash + journal in one transaction: category account debited, cash credited", async () => {
    const ctx = await setup();
    await createExpense(ctx, expense());
    expect(ctx.db.all("account").find((a) => a.id === "cash")!.balance).toBe(880);
    expect(await ledgerBalance(ctx, { systemKey: "REPAIRS_MAINTENANCE" })).toBe(120);
    const [line] = ctx.db.all("journalLine").filter((l) => l.debit === 120);
    expect(line.buildingId).toBe("b1");
    await expectCashMatchesLedger(ctx);
  });

  it("rolls back cash and journal when the Expense save fails", async () => {
    const ctx = await setup();
    ctx.db.failOn.add("expense");
    await expect(createExpense(ctx, expense())).rejects.toThrow();
    expect(ctx.db.all("journalEntry")).toHaveLength(0);
    expect(ctx.db.all("accountTransaction")).toHaveLength(0);
    expect(ctx.db.all("account").find((a) => a.id === "cash")!.balance).toBe(1000);
  });

  it("edit re-posts (reversal + new entry); delete reverses — books stay balanced", async () => {
    const ctx = await setup();
    const first = expense();
    await createExpense(ctx, first);
    const second = expense({ amount: 150, accountId: "bank", categoryId: "guards" });
    await ctx.run((tx) => syncExpenseMoney(tx, { companyId: C, expenseId: "e1", before: first, after: second }));
    expect(await ledgerBalance(ctx, { systemKey: "REPAIRS_MAINTENANCE" })).toBe(0);
    expect(await ledgerBalance(ctx, { name: "Security guards" })).toBe(150);
    await expectCashMatchesLedger(ctx);

    // Saving with no money change posts nothing new.
    const entries = ctx.db.all("journalEntry").length;
    await ctx.run((tx) =>
      syncExpenseMoney(tx, { companyId: C, expenseId: "e1", before: second, after: { ...second, title: "Guards" } }),
    );
    expect(ctx.db.all("journalEntry")).toHaveLength(entries);

    await ctx.run((tx) => syncExpenseMoney(tx, { companyId: C, expenseId: "e1", before: second, after: null }));
    expect(await ledgerBalance(ctx, { name: "Security guards" })).toBe(0);
    await expectCashMatchesLedger(ctx);
    expectEveryEntryBalanced(ctx.db);
  });

  it("an Owner Charge debits Owner Funds Payable for the Owner", async () => {
    const ctx = await setup();
    ctx.db.seed("ownership", { companyId: C, unitId: "u1", ownerId: "o1", isDeleted: false, isActive: true, startDate: day("2025-01-01") });
    await createExpense(ctx, expense({ unitId: "u1", isOwnerChargeable: true }));
    expect(await ledgerBalance(ctx, { systemKey: "OWNER_FUNDS_PAYABLE" })).toBe(120);
    expect(await ledgerBalance(ctx, { systemKey: "REPAIRS_MAINTENANCE" })).toBe(0);
    const line = ctx.db.all("journalLine").find((l) => l.debit === 120)!;
    expect(line.ownerId).toBe("o1");
  });

  it("before the Books Start Date is set: cash moves, nothing posts", async () => {
    const ctx = await setup({ started: false });
    await createExpense(ctx, expense());
    expect(ctx.db.all("journalEntry")).toHaveLength(0);
    expect(ctx.db.all("account").find((a) => a.id === "cash")!.balance).toBe(880);
  });

  it("refuses an expense dated before the Books Start Date (and changes to one)", async () => {
    const ctx = await setup();
    await expect(createExpense(ctx, expense({ expenseDate: day("2026-09-20") }))).rejects.toThrow(
      /before the Books Start Date/,
    );
    const old = expense({ id: "old", expenseDate: null, createdAt: day("2026-09-01") });
    await expect(
      ctx.run((tx) => syncExpenseMoney(tx, { companyId: C, expenseId: "old", before: old, after: null })),
    ).rejects.toThrow(/before the Books Start Date/);
    expect(ctx.db.all("accountTransaction")).toHaveLength(0);
    // Renaming an old Expense is fine: no money moves.
    await ctx.run((tx) =>
      syncExpenseMoney(tx, { companyId: C, expenseId: "old", before: old, after: { ...old, title: "Renamed" } }),
    );
    expect(ctx.db.all("journalEntry")).toHaveLength(0);
  });
});

describe("payroll and salary advances", () => {
  it("advance out, recovered in payroll, salary paid: Salary Advances back to 0, Salaries = net + advance", async () => {
    const ctx = await setup();
    ctx.db.seed("payrollLine", { id: "pl1", status: "PROCESSED", netSalary: 400 });
    const advance = ctx.db.seed("salaryAdvance", {
      id: "adv1",
      companyId: C,
      employeeId: "emp1",
      accountId: "cash",
      amount: 100,
      remainingBalance: 100,
      repaymentType: "LUMP_SUM",
      status: "APPROVED",
      isDeleted: false,
    });
    await ctx.run((tx) =>
      disburseSalaryAdvance(tx, {
        companyId: C,
        advance: { id: "adv1", accountId: "cash", amount: 100 },
        staffName: "Hodan",
        date: day("2026-10-02"),
      }),
    );
    expect(await ledgerBalance(ctx, { systemKey: "SALARY_ADVANCES" })).toBe(100);

    const recovered = await ctx.run((tx) =>
      recoverSalaryAdvances(tx, { companyId: C, employeeId: "emp1", payrollLineId: "pl1", date: day("2026-10-28") }),
    );
    expect(recovered).toBe(100);
    expect(ctx.db.all("salaryAdvance").find((a) => a.id === advance.id)).toMatchObject({
      remainingBalance: 0,
      status: "REPAID",
    });
    await ctx.run((tx) =>
      paySalaryLine(tx, { companyId: C, lineId: "pl1", accountId: "bank", netAmount: 400, staffName: "Hodan", paidAt: day("2026-10-30") }),
    );
    expect(await ledgerBalance(ctx, { systemKey: "SALARY_ADVANCES" })).toBe(0);
    expect(await ledgerBalance(ctx, { systemKey: "SALARIES" })).toBe(500);
    expect(ctx.db.all("payrollLine")[0]).toMatchObject({ status: "PAID", accountId: "bank" });
    await expectCashMatchesLedger(ctx);

    // Recovering again finds nothing outstanding and posts nothing.
    const count = ctx.db.all("journalEntry").length;
    await ctx.run((tx) => recoverSalaryAdvances(tx, { companyId: C, employeeId: "emp1", payrollLineId: "pl1" }));
    expect(ctx.db.all("journalEntry")).toHaveLength(count);
  });

  it("paying a salary the account cannot cover rolls everything back", async () => {
    const ctx = await setup();
    ctx.db.seed("payrollLine", { id: "pl1", status: "PROCESSED", netSalary: 9999 });
    await expect(
      ctx.run((tx) =>
        paySalaryLine(tx, { companyId: C, lineId: "pl1", accountId: "cash", netAmount: 9999, staffName: "X" }),
      ),
    ).rejects.toThrow(/Insufficient/);
    expect(ctx.db.all("journalEntry")).toHaveLength(0);
    expect(ctx.db.all("payrollLine")[0].status).toBe("PROCESSED");
  });

  it("cancelling an advance returns the unrecovered part to cash and Salary Advances", async () => {
    const ctx = await setup();
    ctx.db.seed("salaryAdvance", { id: "adv1", companyId: C, employeeId: "e", accountId: "cash", amount: 80, remainingBalance: 80, isDeleted: false, status: "APPROVED" });
    await ctx.run((tx) =>
      disburseSalaryAdvance(tx, { companyId: C, advance: { id: "adv1", accountId: "cash", amount: 80 }, staffName: "A" }),
    );
    await ctx.run((tx) =>
      cancelSalaryAdvance(tx, { companyId: C, advance: { id: "adv1", accountId: "cash", remainingBalance: 80 } }),
    );
    expect(await ledgerBalance(ctx, { systemKey: "SALARY_ADVANCES" })).toBe(0);
    expect(ctx.db.all("salaryAdvance")[0].status).toBe("CANCELLED");
    await expectCashMatchesLedger(ctx);
  });
});

describe("Transfer", () => {
  const transfer: TransferBooksState = {
    id: "t1",
    amount: 300,
    depositedAt: day("2026-10-04"),
    fromAccountId: "cash",
    toAccountId: "bank",
    referenceNumber: "DEP-1",
  };

  it("moves both accounts and posts; delete reverses both", async () => {
    const ctx = await setup();
    ctx.db.seed("bankDeposit", { ...transfer, companyId: C, isDeleted: false });
    await ctx.run((tx) => postTransfer(tx, { companyId: C, transfer }));
    expect(await ledgerBalance(ctx, { cashAndBankAccountId: "bank" })).toBe(300);
    expect(await ledgerBalance(ctx, { cashAndBankAccountId: "cash" })).toBe(-300);
    await expectCashMatchesLedger(ctx);
    expect(await ctx.run((tx) => undoTransfer(tx, { companyId: C, transfer }))).toBe(true);
    expect(await ledgerBalance(ctx, { cashAndBankAccountId: "bank" })).toBe(0);
    expect(ctx.db.all("bankDeposit")[0].isDeleted).toBe(true);
    await expectCashMatchesLedger(ctx);
    // #211: undoing it again (a stale live read) finds it retired inside the transaction and writes nothing.
    const movements = ctx.db.all("accountTransaction").length;
    expect(await ctx.run((tx) => undoTransfer(tx, { companyId: C, transfer }))).toBe(false);
    expect(ctx.db.all("accountTransaction")).toHaveLength(movements);
    expect(await ledgerBalance(ctx, { cashAndBankAccountId: "bank" })).toBe(0);
    await expectCashMatchesLedger(ctx);
  });

  it("needs a from account", async () => {
    const ctx = await setup();
    await expect(
      ctx.run((tx) => postTransfer(tx, { companyId: C, transfer: { ...transfer, fromAccountId: null } })),
    ).rejects.toThrow(/comes from/);
    expect(ctx.db.all("accountTransaction")).toHaveLength(0);
  });
});

describe("a mixed sequence", () => {
  it("each Cash & Bank Account's balance equals its Ledger Account, and every entry balances", async () => {
    const ctx = await setup();
    ctx.db.seed("payrollLine", { id: "pl1", status: "PROCESSED" });
    ctx.db.seed("salaryAdvance", { id: "a1", companyId: C, employeeId: "emp", accountId: "evc", amount: 0, remainingBalance: 0, isDeleted: false, status: "APPROVED", repaymentType: "LUMP_SUM" });

    await ctx.run((tx) => postTransfer(tx, { companyId: C, transfer: { id: "t1", amount: 250.5, depositedAt: day("2026-10-02"), fromAccountId: "bank", toAccountId: "evc" } }));
    await createExpense(ctx, expense({ id: "e1", amount: 75.25, accountId: "evc" }));
    await createExpense(ctx, expense({ id: "e2", amount: 19.99, accountId: "cash", categoryId: "guards" }));
    await ctx.run((tx) => syncExpenseMoney(tx, { companyId: C, expenseId: "e2", before: expense({ id: "e2", amount: 19.99, accountId: "cash", categoryId: "guards" }), after: expense({ id: "e2", amount: 25, accountId: "evc", categoryId: "guards" }) }));
    await ctx.run(async (tx) => {
      await tx.salaryAdvance.update({ where: { id: "a1" }, data: { amount: 60, remainingBalance: 60 } });
      await disburseSalaryAdvance(tx, { companyId: C, advance: { id: "a1", accountId: "evc", amount: 60 }, staffName: "S" });
    });
    await ctx.run((tx) => recoverSalaryAdvances(tx, { companyId: C, employeeId: "emp", payrollLineId: "pl1" }));
    await ctx.run((tx) => paySalaryLine(tx, { companyId: C, lineId: "pl1", accountId: "cash", netAmount: 340, staffName: "S" }));

    await expectCashMatchesLedger(ctx);
    expectEveryEntryBalanced(ctx.db);
    const totals = await getLedgerTotals(ctx.db.direct, C);
    const all = [...totals.values()];
    expect(r2(all.reduce((s, t) => s + t.debit, 0))).toBe(r2(all.reduce((s, t) => s + t.credit, 0)));
  });
});
