import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { ensureChartOfAccounts, getLedgerTotals } from "./books.service";
import { createManualJournal, reverseManualJournal } from "./accounting.service";

const C = "c1";

async function setup(started = true) {
  const db = new FakePrisma();
  db.defaults.expenseCategory = { isActive: true, isDeleted: false };
  db.seed("account", { id: "bank", companyId: C, name: "Salaam Bank", balance: 100, isDeleted: false, isActive: true });
  if (started) {
    db.seed("booksSettings", {
      companyId: C,
      booksStartDate: new Date("2026-10-01T00:00:00Z"),
      chartVersion: 0,
      lastManualJournalNumber: 0,
    });
  }
  await ensureChartOfAccounts(db.direct, C);
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) =>
    withCashAndBankTransaction(work, { client: db.runner });
  const id = (where: Record<string, unknown>) =>
    db.all("ledgerAccount").find((a) => Object.entries(where).every(([k, v]) => a[k] === v))!.id as string;
  return { db, run, id };
}

const loan = (ctx: Awaited<ReturnType<typeof setup>>, amount = 5000) => ({
  date: "2026-10-03",
  memo: "Loan received from Premier Bank",
  lines: [
    { ledgerAccountId: ctx.id({ cashAndBankAccountId: "bank" }), debit: amount, credit: 0 },
    { ledgerAccountId: ctx.id({ systemKey: "LOANS" }), debit: 0, credit: amount },
  ],
});

describe("Manual Journal", () => {
  it("posts a numbered, balanced entry; a Cash & Bank line moves the account too", async () => {
    const ctx = await setup();
    const entry = await ctx.run((tx) => createManualJournal(tx, C, loan(ctx), "u1"));
    expect(entry).toMatchObject({ number: 1, isManual: true, totalAmount: 5000, sourceType: "MANUAL" });
    expect(ctx.db.all("account")[0].balance).toBe(5100);
    const totals = await getLedgerTotals(ctx.db.direct, C);
    expect(totals.get(ctx.id({ cashAndBankAccountId: "bank" }))).toEqual({ debit: 5000, credit: 0 });
    const second = await ctx.run((tx) => createManualJournal(tx, C, { ...loan(ctx, 1), memo: "Capital" }));
    expect(second.number).toBe(2);
  });

  it("must balance and needs the Books Start Date (nothing written otherwise)", async () => {
    const ctx = await setup();
    const unbalanced = loan(ctx);
    unbalanced.lines[1].credit = 4000;
    await expect(ctx.run((tx) => createManualJournal(tx, C, unbalanced))).rejects.toThrow(/does not balance/);
    await expect(ctx.run((tx) => createManualJournal(tx, C, { ...loan(ctx), date: "2026-09-01" }))).rejects.toThrow(
      /before the Books Start Date/,
    );
    expect(ctx.db.all("journalEntry")).toHaveLength(0);
    expect(ctx.db.all("account")[0].balance).toBe(100);

    const notStarted = await setup(false);
    await expect(notStarted.run((tx) => createManualJournal(tx, C, loan(notStarted)))).rejects.toThrow(
      /Set the Books Start Date/,
    );
  });

  it("refuses taking out more than a Cash & Bank Account holds", async () => {
    const ctx = await setup();
    const repay = loan(ctx, 500);
    repay.lines = [
      { ...repay.lines[0], debit: 0, credit: 500 },
      { ...repay.lines[1], debit: 500, credit: 0 },
    ];
    await expect(ctx.run((tx) => createManualJournal(tx, C, repay))).rejects.toThrow(/Insufficient/);
    expect(ctx.db.all("journalEntry")).toHaveLength(0);
  });

  it("a Reversal (with reason) undoes the entry and its cash", async () => {
    const ctx = await setup();
    const entry = await ctx.run((tx) => createManualJournal(tx, C, loan(ctx)));
    await expect(ctx.run((tx) => reverseManualJournal(tx, C, entry.id, { reason: " " }))).rejects.toThrow(/reason/);
    await ctx.run((tx) => reverseManualJournal(tx, C, entry.id, { reason: "Entered twice" }));
    expect(ctx.db.all("account")[0].balance).toBe(100);
    const totals = await getLedgerTotals(ctx.db.direct, C);
    const bank = totals.get(ctx.id({ cashAndBankAccountId: "bank" }))!;
    expect(bank.debit - bank.credit).toBe(0);
    await expect(ctx.run((tx) => reverseManualJournal(tx, C, entry.id, { reason: "again" }))).rejects.toThrow(
      /already reversed/,
    );
  });
});
