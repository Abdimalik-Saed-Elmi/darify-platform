import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { ensureChartOfAccounts } from "@/services/books/books.service";
import { JOURNAL_SOURCE } from "@/services/books/posting-plans";
import { withCashAndBankTransaction } from "./cash-and-bank-posting.service";
import { syncExpenseMoney, type ExpenseBooksState } from "./expense-money.service";

/**
 * P2-1 criterion 7, indirect write path 3 (ledger D3): the Expense's Owner
 * Charge rows on the Owner Ledger (soft-deleted and re-posted by
 * `syncExpenseOwnerCharge`) end in the same state as when the books made the
 * call, and they are written in the same transaction as the Journal Entry.
 * The Expense's journal and cash behaviour itself is covered by
 * `books/event-postings.service.test.ts`.
 */

const C = "c1";
const start = new Date("2026-10-01T00:00:00Z");
const day = (d: string) => new Date(`${d}T00:00:00Z`);

async function setup() {
  const db = new FakePrisma();
  db.defaults.expenseCategory = { isActive: true, isDeleted: false };
  db.defaults.ownerLedgerTransaction = { isDeleted: false };
  db.seed("account", { id: "cash", companyId: C, name: "Cash box", balance: 1000, isDeleted: false, isActive: true });
  db.seed("expenseCategory", { id: "repairs", companyId: C, name: "Repairs" });
  db.seed("ownership", { companyId: C, unitId: "u1", ownerId: "o1", isDeleted: false, isActive: true, startDate: day("2025-01-01") });
  db.seed("booksSettings", { companyId: C, booksStartDate: start, chartVersion: 0, lastManualJournalNumber: 0 });
  await ensureChartOfAccounts(db.direct, C);
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) =>
    withCashAndBankTransaction(work, { client: db.runner });
  return { db, run };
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
  unitId: "u1",
  isOwnerChargeable: true,
  ...over,
});

const charges = (db: FakePrisma) =>
  db
    .all("ownerLedgerTransaction")
    .filter((r) => r.type === "OWNER_CHARGE" && r.referenceId === "e1")
    .map((r) => ({ ownerId: r.ownerId, amount: r.amount, isDeleted: r.isDeleted }));

const activeEntries = (db: FakePrisma) =>
  db.all("journalEntry").filter((e) => e.sourceType === JOURNAL_SOURCE.EXPENSE && e.sourceId === "e1" && !e.reversedAt && !e.reversalOfId);

describe("an Expense charged to an Owner", () => {
  it("posts one Owner Charge; an edit soft-deletes it and posts the new amount; a cancel soft-deletes all, each with its entry", async () => {
    const { db, run } = await setup();
    const first = expense();
    await run((tx) => syncExpenseMoney(tx, { companyId: C, expenseId: "e1", before: null, after: first }));
    expect(charges(db)).toEqual([{ ownerId: "o1", amount: 120, isDeleted: false }]);
    expect(activeEntries(db)).toHaveLength(1);
    expect(activeEntries(db)[0].totalAmount).toBe(120);

    const second = expense({ amount: 150 });
    await run((tx) => syncExpenseMoney(tx, { companyId: C, expenseId: "e1", before: first, after: second }));
    expect(charges(db)).toEqual([
      { ownerId: "o1", amount: 120, isDeleted: true },
      { ownerId: "o1", amount: 150, isDeleted: false },
    ]);
    expect(activeEntries(db)).toHaveLength(1);
    expect(activeEntries(db)[0].totalAmount).toBe(150);

    // No longer chargeable: the charge goes, the entry is re-posted without the Owner line.
    const third = expense({ amount: 150, isOwnerChargeable: false });
    await run((tx) => syncExpenseMoney(tx, { companyId: C, expenseId: "e1", before: second, after: third }));
    expect(charges(db).filter((c) => !c.isDeleted)).toEqual([]);
    expect(activeEntries(db)).toHaveLength(1);

    await run((tx) => syncExpenseMoney(tx, { companyId: C, expenseId: "e1", before: third, after: null }));
    expect(charges(db).filter((c) => !c.isDeleted)).toEqual([]);
    expect(activeEntries(db)).toHaveLength(0);
    expect(db.all("account").find((a) => a.id === "cash")!.balance).toBe(1000);
  });

  it("a failed posting leaves the Owner Charge rows and the cash exactly as they were", async () => {
    const { db, run } = await setup();
    const first = expense();
    await run((tx) => syncExpenseMoney(tx, { companyId: C, expenseId: "e1", before: null, after: first }));
    const before = { charges: charges(db), cash: db.all("account").find((a) => a.id === "cash")!.balance, entries: db.all("journalEntry").length };
    db.failOn.add("journalEntry");
    await expect(
      run((tx) => syncExpenseMoney(tx, { companyId: C, expenseId: "e1", before: first, after: expense({ amount: 150 }) })),
    ).rejects.toThrow(/journalEntry/);
    expect({ charges: charges(db), cash: db.all("account").find((a) => a.id === "cash")!.balance, entries: db.all("journalEntry").length }).toEqual(before);
  });
});
