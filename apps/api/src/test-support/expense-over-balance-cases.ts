/**
 * AN EXPENSE LARGER THAN THE MONEY IN ITS ACCOUNT (owner ruling, 21 Dec 2026). The same cases on both engines:
 * expense-over-balance.postgres.test.ts and expense-over-balance.mongo.test.ts each give this module their real client.
 *
 *   - A CASH or MOBILE_MONEY account refuses it (400), and nothing is written: not the Expense, not a statement line,
 *     not a journal. The refusal names the account's kind; on an edit it names the increase, not the whole expense.
 *   - A BANK account (and the legacy kinds) saves the Expense, and the answer carries `warning`.
 *   - Only money taken out is judged: an edit that moves no money (a new title) passes even on an account already
 *     below zero.
 *   - The balance is the account's at the moment of posting, so two cash Expenses that each fit and together do not
 *     are not both saved: the second meets the first's write to the account row (pg-race.ts `race`).
 *
 * Synthetic data only. The client handed to the app must be `observeTransactions(client)`, for `race`.
 */
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { hexId, race, record, type Raw } from "./pg-race";

export type OverBalanceEngine = { name: "postgres" | "mongo"; prisma: PrismaClient; raw: Raw; schema: string };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Answer = { status: number; body: Record<string, any> };
type HandlerName = "createExpense" | "updateExpense" | "cancelExpense";
const day = (m: number, d: number) => new Date(Date.UTC(2026, m - 1, d));
const NOT_OURS = { status: 400, body: { success: false, error: "Invalid or inactive Cash & Bank Account" } };
const refusal = (name: string, kind: string, held: string, needed: string) =>
  `Insufficient balance in ${name}: a ${kind} account cannot pay more than it holds (${held}, ${needed})`;
const cashSays = (name: string, holds: string, needs: string) => refusal(name, "cash", `it holds ${holds}`, `this expense needs ${needs}`);
/** An edit on the same account: what the change needs is the increase. */
const cashSaysOfChange = (name: string, holds: string, more: string) => refusal(name, "cash", `it holds ${holds}`, `this change needs ${more} more`);

export function expenseOverBalanceCases(engine: () => OverBalanceEngine): void {
  const db = () => engine().prisma;
  let n = 0;
  let company = "", admin = "", till = "", bank = "", wallet = "", repairs = "", here = "", foreignTill = "";

  beforeAll(async () => {
    (await import("@/routes/books-module-ports")).registerBooksModulePorts();
    await import("@/controller/admin/expense/ExpenseController");
  }, 120_000);

  /** An account that opened with `opening` on 1 January: its first statement line is that Opening Balance. */
  const account = async (companyId: string, name: string, type: "CASH" | "BANK" | "MOBILE_MONEY", opening: number) => {
    const { id } = await db().account.create({ data: { companyId, name, type, balance: 0, bookRef: null } });
    const { postOpeningBalance, withCashAndBankTransaction } = await import("@/services/financial/cash-and-bank-posting.service");
    await withCashAndBankTransaction((tx) => postOpeningBalance(tx, { companyId, accountId: id, openingBalance: opening, openingDate: day(1, 1) }), { client: db() as never });
    return id;
  };

  beforeEach(async () => {
    const p = db();
    const tag = `${process.pid}.${++n}`;
    const homes = async (name: string) =>
      (await p.company.create({ data: { name, phone: "+252610000000", email: `${name.split(" ")[0].toLowerCase()}.${tag}@example.test`, country: "Somalia", city: "Mogadishu", currency: "USD", timezone: "UTC" } })).id;
    company = await homes("Tawfiiq Homes (invented)");
    const other = await homes("Barwaaqo Homes (invented)");
    admin = (await p.user.create({ data: { name: "Invented Admin", email: `admin.${tag}@example.test`, password: "not-a-login", role: "ADMIN", companyId: company } as never })).id;
    for (const c of [company, other]) await p.booksSettings.create({ data: { companyId: c, booksStartDate: day(1, 1) } });
    till = await account(company, "Office till", "CASH", 100);
    bank = await account(company, "Invented bank", "BANK", 100);
    wallet = await account(company, "Invented wallet", "MOBILE_MONEY", 20);
    foreignTill = await account(other, "Their till", "CASH", 500);
    repairs = (await p.expenseCategory.create({ data: { companyId: company, name: "Invented repairs", isActive: true, isDeleted: false } })).id;
    const books = await import("@/services/books/books.service");
    for (const c of [company, other]) await books.ensureChartOfAccounts(p as never, c);
    await books.ensureExpenseCategoriesLinked(p as never, company);
    here = (await p.building.create({ data: { companyId: company, name: "Invented Heights" } })).id;
  }, 60_000);

  const act = (name: HandlerName, expenseId: string | null, body: object = {}) => async (): Promise<Answer> => {
    const answers: Answer[] = [];
    let status = 200;
    const res = { status(s: number) { status = s; return res; }, json(b: Answer["body"]) { answers.push({ status, body: b }); return res; } };
    const handler = (await import("@/controller/admin/expense/ExpenseController"))[name] as unknown as (req: never, res: never) => Promise<unknown>;
    await handler({ user: { id: admin, companyId: company, role: "ADMIN" }, params: expenseId ? { expenseId } : {}, query: {}, headers: {}, body } as never, res as never);
    expect(answers, "one answer to one request").toHaveLength(1);
    return answers[0];
  };
  const create = (amount: number, accountId: string) => act("createExpense", null, { title: "Invented pump", amount, categoryId: repairs, accountId, branchId: here, expenseDate: "2026-03-02" });
  const edit = (id: string, body: object) => act("updateExpense", id, body);
  const made = async (amount: number, accountId: string) => {
    const answer = await create(amount, accountId)();
    expect(answer.status, JSON.stringify(answer.body)).toBe(201);
    return answer.body.data.id as string;
  };

  /** Every figure an Expense could move, for the Company: balances, statement lines, expenses, journals and their lines. */
  const figures = async () => {
    const p = db();
    const accounts = await p.account.findMany({ where: { companyId: company }, select: { id: true, balance: true }, orderBy: { id: "asc" } });
    const lines = await p.accountTransaction.findMany({ where: { companyId: company }, select: { accountId: true, type: true, amount: true, balanceAfter: true }, orderBy: { id: "asc" } });
    const expenses = await p.expense.findMany({ where: { companyId: company }, select: { id: true, amount: true, accountId: true, cancelledAt: true }, orderBy: { id: "asc" } });
    const journals = await p.journalEntry.count({ where: { companyId: company } });
    const journalLines = await p.journalLine.count({ where: { journalEntry: { companyId: company } } });
    return { accounts, lines, expenses, journals, journalLines };
  };
  const balance = async (id: string) => (await db().account.findUniqueOrThrow({ where: { id } })).balance;
  /** The account's statement: every line's balance after it, and the last one is what the account holds. */
  const statementAgrees = async (id: string) => {
    const lines = await db().accountTransaction.findMany({ where: { accountId: id }, select: { type: true, amount: true } });
    const net = lines.reduce((s, l) => s + (l.type === "CREDIT" ? l.amount : -l.amount), 0);
    expect(Math.round(net * 100) / 100).toBe(await balance(id));
  };

  // ------------------------------------------------------------------ create
  it("a cash expense over the balance is refused, and no figure moves", async () => {
    const before = await figures();
    expect(await create(100.01, till)()).toEqual({ status: 400, body: { success: false, error: cashSays("Office till", "100.00", "100.01") } });
    expect(await figures()).toEqual(before);
    expect(await balance(till)).toBe(100);
  });

  it("a cash expense of exactly the balance is saved, with no warning", async () => {
    const answer = await create(100, till)();
    expect(answer.status).toBe(201);
    expect(answer.body).not.toHaveProperty("warning");
    expect(await balance(till)).toBe(0);
    await statementAgrees(till);
  });

  it("a bank expense over the balance is saved, and the answer carries the warning", async () => {
    const answer = await create(150.5, bank)();
    expect(answer.status).toBe(201);
    expect(answer.body).toMatchObject({
      success: true,
      data: { amount: 150.5, account: { id: bank } },
      warning: { code: "ACCOUNT_BELOW_ZERO", accountId: bank, accountName: "Invented bank", balance: -50.5, message: "Invented bank held less than this expense. The expense is saved, and the account's balance is now -50.50." },
    });
    expect(await balance(bank)).toBe(-50.5);
    await statementAgrees(bank);
  });

  it("a mobile money expense over the balance is refused like cash, and no figure moves", async () => {
    const before = await figures();
    expect(await create(25, wallet)()).toEqual({ status: 400, body: { success: false, error: refusal("Invented wallet", "mobile money", "it holds 20.00", "this expense needs 25.00") } });
    expect(await figures()).toEqual(before);
    expect(await balance(wallet)).toBe(20);
  });

  it("a mobile money expense of exactly the balance is saved, with no warning", async () => {
    const answer = await create(20, wallet)();
    expect(answer.status).toBe(201);
    expect(answer.body).not.toHaveProperty("warning");
    expect(await balance(wallet)).toBe(0);
    await statementAgrees(wallet);
  });

  it("a bank expense within the balance carries no warning", async () => {
    const answer = await create(99.99, bank)();
    expect(answer.status).toBe(201);
    expect(answer.body).not.toHaveProperty("warning");
  });

  it("another Company's account is refused, and no figure moves", async () => {
    const before = await figures();
    expect(await create(10, foreignTill)()).toEqual(NOT_OURS);
    expect(await figures()).toEqual(before);
    expect(await balance(foreignTill)).toBe(500);
  });

  // ------------------------------------------------------------------ edit
  it("an edit raising a cash expense over the balance is refused, and no figure moves", async () => {
    const id = await made(60, till);
    const before = await figures();
    // 40 is left in the till: raising 60 to 100.01 needs 40.01 more.
    expect(await edit(id, { amount: 100.01 })()).toEqual({ status: 400, body: { success: false, error: cashSaysOfChange("Office till", "40.00", "40.01") } });
    expect(await figures()).toEqual(before);
    const answer = await edit(id, { amount: 100 })();
    expect(answer.status).toBe(200);
    expect(answer.body).not.toHaveProperty("warning");
    expect(await balance(till)).toBe(0);
    await statementAgrees(till);
  });

  it("an edit moving an expense onto a cash account that cannot pay it is refused, and no figure moves", async () => {
    const id = await made(150, bank);
    const before = await figures();
    expect(await edit(id, { accountId: till })()).toEqual({ status: 400, body: { success: false, error: cashSays("Office till", "100.00", "150.00") } });
    expect(await figures()).toEqual(before);
  });

  it("an edit moving an expense onto a mobile money account that cannot pay it is refused, and no figure moves", async () => {
    const id = await made(30, bank);
    const before = await figures();
    expect(await edit(id, { accountId: wallet })()).toEqual({ status: 400, body: { success: false, error: refusal("Invented wallet", "mobile money", "it holds 20.00", "this expense needs 30.00") } });
    expect(await figures()).toEqual(before);
  });

  it("an edit raising a bank expense over the balance is saved, with the warning", async () => {
    const id = await made(80, bank);
    const answer = await edit(id, { amount: 130 })();
    expect(answer.status).toBe(200);
    expect(answer.body.warning).toMatchObject({ code: "ACCOUNT_BELOW_ZERO", accountId: bank, balance: -30 });
    await statementAgrees(bank);
  });

  it("an edit lowering a cash expense, and a cancel, need no money", async () => {
    const id = await made(100, till);
    expect((await edit(id, { amount: 70 })()).status).toBe(200);
    expect(await balance(till)).toBe(30);
    expect((await act("cancelExpense", id, { reason: "Entered twice" })()).status).toBe(200);
    expect(await balance(till)).toBe(100);
    await statementAgrees(till);
  });

  // ------------------------------------------------------------------ a till already below zero
  /** The till taken to -20 by a record from before the rule (posted straight to Cash & Bank, no funds check). */
  const tillBelowZero = async () => {
    const { postCashAndBank, withCashAndBankTransaction } = await import("@/services/financial/cash-and-bank-posting.service");
    const { CASH_AND_BANK_REFERENCE } = await import("@/services/financial/cash-and-bank-rules");
    const amount = Math.round(((await balance(till)) + 20) * 100) / 100;
    await withCashAndBankTransaction((tx) => postCashAndBank(tx, { companyId: company, entries: [{ accountId: till, type: "DEBIT", amount }], description: "Owner payout recorded before the rule (invented)", referenceType: CASH_AND_BANK_REFERENCE.OWNER_PAYOUT, referenceId: hexId(0xbad) }), { client: db() as never });
    expect(await balance(till)).toBe(-20);
  };
  const belowZeroSays = (needed: string) => refusal("Office till", "cash", "it is already below zero, at -20.00", needed);

  it("a cash expense on a till already below zero is refused, and no figure moves", async () => {
    await tillBelowZero();
    const before = await figures();
    expect(await create(10, till)()).toEqual({ status: 400, body: { success: false, error: belowZeroSays("this expense needs 10.00") } });
    expect(await figures()).toEqual(before);
    expect(await balance(till)).toBe(-20);
  });

  it("an edit raising a cash expense on a till already below zero is refused, naming the increase", async () => {
    const id = await made(30, till);
    await tillBelowZero();
    const before = await figures();
    expect(await edit(id, { amount: 35 })()).toEqual({ status: 400, body: { success: false, error: belowZeroSays("this change needs 5.00 more") } });
    expect(await figures()).toEqual(before);
  });

  it("a title-only edit of an expense on a till already below zero is saved: no money moves, so nothing is judged", async () => {
    const id = await made(30, till);
    await tillBelowZero();
    const before = await figures();
    const answer = await edit(id, { title: "Invented pump, renamed" })();
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    expect(answer.body).not.toHaveProperty("warning");
    expect(answer.body.data.title).toBe("Invented pump, renamed");
    expect(await figures()).toEqual(before);
    expect(await balance(till)).toBe(-20);
  });

  // ------------------------------------------------------------------ the service, without a route
  it("the service refuses it too: a cash expense over the balance posted without the route rolls back", async () => {
    const { syncExpenseMoney } = await import("@/services/financial/expense-money.service");
    const { withCashAndBankTransaction } = await import("@/services/financial/cash-and-bank-posting.service");
    const before = await figures();
    await expect(
      withCashAndBankTransaction(async (tx) => {
        const row = await tx.expense.create({ data: { companyId: company, title: "From a job", amount: 120, categoryId: repairs, accountId: till, buildingId: here, expenseDate: day(3, 2) } });
        await syncExpenseMoney(tx, { companyId: company, expenseId: row.id, before: null, after: { ...row, accountId: row.accountId ?? null, buildingId: row.buildingId ?? null, unitId: row.unitId ?? null, expenseDate: row.expenseDate ?? null } });
      }, { client: db() as never }),
    ).rejects.toThrow(cashSays("Office till", "100.00", "120.00"));
    expect(await figures()).toEqual(before);
  });

  // ------------------------------------------------------------------ at once
  describe("two cash expenses at once, each within the balance and together over it", () => {
    it("one is saved and the other is refused; the till never goes below zero", async () => {
      const out = await race(engine().raw, engine().schema, create(60, till), create(60, till));
      record(`expense-over-balance-${engine().name}-two-at-once`, out);
      if (!out.a.ok) throw out.a.thrown;
      if (!out.b.ok) throw out.b.thrown;
      expect(out.releasedBecause, "the second request met the first one's uncommitted write").toBe("B waits on a lock");
      expect([out.a.value.status, out.b.value.status]).toEqual([201, 400]);
      expect(out.b.value.body.error).toBe(cashSays("Office till", "40.00", "60.00"));
      expect(await balance(till)).toBe(40);
      expect((await figures()).expenses).toHaveLength(1);
      await statementAgrees(till);
    });
    it("control: one after the other, the second is refused the same way", async () => {
      expect((await create(60, till)()).status).toBe(201);
      expect(await create(60, till)()).toEqual({ status: 400, body: { success: false, error: cashSays("Office till", "40.00", "60.00") } });
      expect(await balance(till)).toBe(40);
    });
  });
}
