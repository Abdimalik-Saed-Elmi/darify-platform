import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { ensureChartOfAccounts } from "@/services/books/books.service";
import { JOURNAL_SOURCE } from "@/services/books/posting-plans";
import { withCashAndBankTransaction } from "./cash-and-bank-posting.service";
import { OwnerBalanceShort, recordOwnerPayout, recordOwnerTopUp } from "./owner-money.service";

/**
 * P2-1 criterion 7, indirect write path 2 (ledger D3), the owner-postings
 * part: the Owner Ledger row an Owner Top-up or Payout creates ends in the
 * same state as when the books made the call, and it is written in the same
 * transaction as the cash movement and the Journal Entry.
 */

const C = "c1";
const start = new Date("2026-10-01T00:00:00Z");
const day = (d: string) => new Date(`${d}T00:00:00Z`);

async function setup() {
  const db = new FakePrisma();
  db.defaults.ownerLedgerTransaction = { isDeleted: false };
  db.seed("account", { id: "cash", companyId: C, name: "Cash box", balance: 1000, isDeleted: false, isActive: true });
  db.seed("booksSettings", { companyId: C, booksStartDate: start, chartVersion: 0, lastManualJournalNumber: 0 });
  db.seed("user", { id: "o1", companyId: C, name: "Faadumo", role: "PROPERTY_OWNER", isDeleted: false, updatedAt: day("2026-09-01") });
  await ensureChartOfAccounts(db.direct, C);
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) =>
    withCashAndBankTransaction(work, { client: db.runner });
  return { db, run };
}

const rows = (db: FakePrisma) =>
  db.all("ownerLedgerTransaction").map((r) => ({ type: r.type, amount: r.amount, runningBalance: r.runningBalance, referenceType: r.referenceType, isDeleted: r.isDeleted, note: r.note }));
const cash = (db: FakePrisma) => db.all("account").find((a) => a.id === "cash")!.balance;
const entries = (db: FakePrisma, sourceType: string) => db.all("journalEntry").filter((e) => e.sourceType === sourceType);

describe("Owner Top-up and Payout (was books/owner-postings.service.ts)", () => {
  it("a top-up credits the Owner Ledger, moves the cash in and posts, all in one transaction; a payout the reverse", async () => {
    const { db, run } = await setup();
    const topUp = await run((tx) =>
      recordOwnerTopUp(tx, { companyId: C, ownerId: "o1", ownerName: "Faadumo", accountId: "cash", amount: 300, note: "Oct", now: day("2026-10-04") }),
    );
    expect(rows(db)).toEqual([{ type: "OWNER_TOP_UP", amount: 300, runningBalance: 300, referenceType: "OWNER_TOP_UP", isDeleted: false, note: "Oct" }]);
    expect(cash(db)).toBe(1300);
    expect(entries(db, JOURNAL_SOURCE.OWNER_TOP_UP).map((e) => e.sourceId)).toEqual([topUp.id]);

    const payout = await run((tx) =>
      recordOwnerPayout(tx, { companyId: C, ownerId: "o1", ownerName: "Faadumo", accountId: "cash", amount: 100, note: "Nov", now: day("2026-10-05") }),
    );
    expect(rows(db)[1]).toEqual({ type: "OWNER_PAYOUT", amount: 100, runningBalance: 200, referenceType: "OWNER_PAYOUT", isDeleted: false, note: "Nov" });
    expect(cash(db)).toBe(1200);
    expect(entries(db, JOURNAL_SOURCE.OWNER_PAYOUT).map((e) => e.sourceId)).toEqual([payout.id]);
  });

  it("a failed posting leaves no Owner Ledger row and the cash untouched", async () => {
    const { db, run } = await setup();
    db.failOn.add("journalEntry");
    await expect(
      run((tx) => recordOwnerTopUp(tx, { companyId: C, ownerId: "o1", ownerName: "Faadumo", accountId: "cash", amount: 300, note: "Oct" })),
    ).rejects.toThrow(/journalEntry/);
    expect(rows(db)).toEqual([]);
    expect(cash(db)).toBe(1000);
    expect(db.all("accountTransaction")).toHaveLength(0);
  });

  it("a payout the account cannot cover is refused before any row is kept", async () => {
    const { db, run } = await setup();
    // Owed 6,000: only the account (1,000) refuses it.
    db.seed("ownerLedgerTransaction", { id: "seeded", companyId: C, ownerId: "o1", type: "RENT_INCOME", amount: 6000, runningBalance: 6000, createdAt: day("2026-10-02") });
    await expect(
      run((tx) => recordOwnerPayout(tx, { companyId: C, ownerId: "o1", ownerName: "Faadumo", accountId: "cash", amount: 5000, note: "Too much" })),
    ).rejects.toThrow(/Cash box/);
    expect(rows(db)).toHaveLength(1);
    expect(cash(db)).toBe(1000);
  });

  it("a payout for an Owner with no login row is refused, before any row is kept", async () => {
    const { db, run } = await setup();
    db.seed("ownerLedgerTransaction", { id: "seeded", companyId: C, ownerId: "gone", type: "RENT_INCOME", amount: 500, runningBalance: 500, createdAt: day("2026-10-02") });
    const refused = run((tx) => recordOwnerPayout(tx, { companyId: C, ownerId: "gone", ownerName: "Nobody", accountId: "cash", amount: 100, note: "Nov" }));
    await expect(refused).rejects.toMatchObject({ statusCode: 404, message: "Owner not found" });
    expect(rows(db)).toHaveLength(1);
    expect(cash(db)).toBe(1000);
  });

  it("a payout of more than the Owner is owed is refused inside its transaction, before any row is kept", async () => {
    const { db, run } = await setup();
    await run((tx) => recordOwnerTopUp(tx, { companyId: C, ownerId: "o1", ownerName: "Faadumo", accountId: "cash", amount: 300, note: "Oct" }));
    const refused = run((tx) => recordOwnerPayout(tx, { companyId: C, ownerId: "o1", ownerName: "Faadumo", accountId: "cash", amount: 300.01, note: "Too much" }));
    await expect(refused).rejects.toBeInstanceOf(OwnerBalanceShort);
    await expect(refused).rejects.toMatchObject({ statusCode: 409, balance: 300, message: "Insufficient balance. Current balance is $300.00" });
    expect(rows(db)).toHaveLength(1);
    expect(cash(db)).toBe(1300);
  });
});
