import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { booksStartInstant } from "./journal-rules";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { accountOpeningEligibility, getAccountOpening, setAccountOpening } from "./account-opening.service";
import { ensureChartOfAccounts, getLedgerTotals } from "./books.service";
import { changeBooksStartDate } from "./books-start-change.service";
import { registerBooksModulePorts } from "@/routes/books-module-ports";

// The books read stock and shop through their module ports (P2-1); plug them in as the app does.
registerBooksModulePorts();

const C = "c1";
const day = (d: string) => new Date(`${d}T00:00:00Z`);

async function setup() {
  const db = new FakePrisma();
  db.seed("company", { id: C, currency: "USD" });
  db.seed("booksSettings", { companyId: C, booksStartDate: day("2026-07-25"), chartVersion: 0, lastManualJournalNumber: 0, utilitySupplierVersion: 1 });
  await ensureChartOfAccounts(db.direct, C);
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => withCashAndBankTransaction(work, { client: db.runner });
  const id = (key: string) => db.all("ledgerAccount").find((a) => a.systemKey === key)!.id as string;
  const credit = async (key: string) => {
    const t = (await getLedgerTotals(db.asGlobalClient, C)).get(id(key));
    return t ? Math.round((t.credit - t.debit) * 100) / 100 : 0;
  };
  return { db, run, id, credit };
}

describe("account opening balances", () => {
  it("only balance-sheet accounts with no records behind them take one here", () => {
    expect(accountOpeningEligibility({ kind: "LIABILITY", systemKey: "LOANS", cashAndBankAccountId: null })).toEqual({ can: true });
    expect(accountOpeningEligibility({ kind: "ASSET", systemKey: "RENT_RECEIVABLE", cashAndBankAccountId: null }).can).toBe(false);
    expect(accountOpeningEligibility({ kind: "EXPENSE", systemKey: null, cashAndBankAccountId: null }).can).toBe(false);
    expect(accountOpeningEligibility({ kind: "ASSET", systemKey: null, cashAndBankAccountId: "bank" })).toMatchObject({ can: false, cashAndBankAccountId: "bank" });
  });

  it("set, change and clear: posted on the start date against Opening Balances, nothing deleted", async () => {
    const ctx = await setup();
    const loans = ctx.id("LOANS");
    await ctx.run((tx) => setAccountOpening(tx, C, loans, { amount: 5000 }));
    expect(await ctx.credit("LOANS")).toBe(5000);
    expect(await ctx.credit("OPENING_BALANCES")).toBe(-5000);
    expect(await getAccountOpening(ctx.db.asGlobalClient, C, loans)).toBe(5000);

    await ctx.run((tx) => setAccountOpening(tx, C, loans, { amount: 4200 }));
    expect(await ctx.credit("LOANS")).toBe(4200);
    await ctx.run((tx) => setAccountOpening(tx, C, loans, { amount: 0 }));
    expect(await ctx.credit("LOANS")).toBe(0);
    expect(ctx.db.all("journalEntry").length).toBe(4); // 2 posts + 2 reversals

    await expect(ctx.run((tx) => setAccountOpening(tx, C, ctx.id("RENT_RECEIVABLE"), { amount: 10 }))).rejects.toThrow(/filled from your records/);
  });

  it("moves with the System Start Date", async () => {
    const ctx = await setup();
    const capital = ctx.id("CAPITAL");
    await ctx.run((tx) => setAccountOpening(tx, C, capital, { amount: 10000 }));
    await changeBooksStartDate(C, { date: "2026-08-01", reason: "Accountant's date" }, { db: ctx.db.asGlobalClient, run: ctx.run });
    const active = ctx.db.all("journalEntry").filter((e) => e.sourceType === "ACCOUNT_OPENING" && !e.reversedAt && !e.reversalOfId);
    expect(active).toHaveLength(1);
    // Brief 15 A: stored as the label (1 August, UTC midnight); the opening is dated the moment the books open.
    const stored = ctx.db.all("booksSettings")[0].booksStartDate as Date;
    expect(stored.toISOString()).toBe("2026-08-01T00:00:00.000Z");
    expect((active[0].date as Date).getTime()).toBe(booksStartInstant(stored, "Africa/Mogadishu").getTime());
    expect(await ctx.credit("CAPITAL")).toBe(10000);
  });
});
