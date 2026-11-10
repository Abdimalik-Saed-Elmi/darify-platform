import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { ensureChartOfAccounts, getLedgerTotals } from "@/services/books/books.service";
import { syncExpenseMoney, type ExpenseBooksState } from "@/services/financial/expense-money.service";
import { deleteExpensePermanently, expenseDeleteBlocker } from "./expense-delete.service";

const C = "c1";
const day = (d: string) => new Date(`${d}T00:00:00Z`);

async function setup() {
  const db = new FakePrisma();
  db.defaults.expenseCategory = { isActive: true, isDeleted: false };
  db.defaults.ownerLedgerTransaction = { isDeleted: false };
  db.seed("company", { id: C, currency: "USD" });
  db.seed("account", { id: "bank", companyId: C, name: "Salaam Bank", balance: 1000, isDeleted: false, isActive: true });
  db.seed("expenseCategory", { id: "repairs", companyId: C, name: "Repairs" });
  db.seed("booksSettings", { companyId: C, booksStartDate: day("2026-10-01"), chartVersion: 0, lastManualJournalNumber: 0 });
  await ensureChartOfAccounts(db.direct, C);
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => withCashAndBankTransaction(work, { client: db.runner });
  return { db, run };
}

const state = (over: Partial<ExpenseBooksState> = {}): ExpenseBooksState => ({
  id: "e1",
  title: "Leak repair",
  amount: 40,
  accountId: "bank",
  categoryId: "repairs",
  expenseDate: day("2026-10-04"),
  createdAt: day("2026-10-04"),
  buildingId: null,
  unitId: null,
  isOwnerChargeable: false,
  ...over,
});

async function record(ctx: Awaited<ReturnType<typeof setup>>, s: ExpenseBooksState) {
  ctx.db.seed("expense", { ...s, companyId: C, cancelledAt: null });
  await ctx.run((tx) => syncExpenseMoney(tx, { companyId: C, expenseId: s.id, before: null, after: s }));
}

describe("expenseDeleteBlocker", () => {
  it("allows only what is out of the books", () => {
    expect(expenseDeleteBlocker({ cancelled: true, activeJournalEntries: 0, cashStillOut: 0, activeOwnerCharges: 0 })).toBeNull();
    expect(expenseDeleteBlocker({ cancelled: false, activeJournalEntries: 0, cashStillOut: 0, activeOwnerCharges: 0 })).toBeNull();
    expect(expenseDeleteBlocker({ cancelled: false, activeJournalEntries: 1, cashStillOut: 40, activeOwnerCharges: 0 })).toMatch(/Cancel it first/);
  });
});

describe("deleteExpensePermanently", () => {
  it("refuses an expense still in the books; deletes it once cancelled, leaving cash and the books as they were", async () => {
    const ctx = await setup();
    await record(ctx, state());
    await expect(ctx.run((tx) => deleteExpensePermanently(tx, { companyId: C, expenseId: "e1" }))).rejects.toThrow(/Cancel it first/);

    await ctx.run((tx) => syncExpenseMoney(tx, { companyId: C, expenseId: "e1", before: state(), after: null, reason: "Typed twice" }));
    await ctx.db.direct.expense.update({ where: { id: "e1" }, data: { cancelledAt: day("2026-10-05") } });
    const totals = [...(await getLedgerTotals(ctx.db.direct, C)).values()];

    await ctx.run((tx) => deleteExpensePermanently(tx, { companyId: C, expenseId: "e1" }));
    expect(ctx.db.all("expense")).toHaveLength(0);
    expect(ctx.db.all("account")[0].balance).toBe(1000);
    expect([...(await getLedgerTotals(ctx.db.asGlobalClient, C)).values()]).toEqual(totals);
  });

  it("deletes an old expense that never moved money", async () => {
    const ctx = await setup();
    await record(ctx, state({ id: "e2", accountId: null }));
    await ctx.run((tx) => deleteExpensePermanently(tx, { companyId: C, expenseId: "e2" }));
    expect(ctx.db.all("expense")).toHaveLength(0);
  });
});
