import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { CHART_OF_ACCOUNTS_VERSION, DEFAULT_CHART } from "./chart-of-accounts";
import {
  ensureChartOfAccounts,
  getLedgerTotals,
  postJournalEntry,
  reverseJournalEntry,
  syncJournalEntry,
} from "./books.service";
import { JOURNAL_SOURCE, type JournalLineInput } from "./posting-plans";

const C = "c1";
const start = new Date("2026-10-01T00:00:00Z");
const day = (d: string) => new Date(`${d}T00:00:00Z`);

function setup(options: { started?: boolean } = { started: true }) {
  const db = new FakePrisma();
  db.defaults.expenseCategory = { isActive: true, isDeleted: false };
  db.seed("account", { id: "cash", companyId: C, name: "Cash box", balance: 0, isDeleted: false, isActive: true });
  db.seed("account", { id: "bank", companyId: C, name: "Salaam Bank", balance: 0, isDeleted: false, isActive: true });
  if (options.started !== false) {
    db.seed("booksSettings", { companyId: C, booksStartDate: start, chartVersion: 0, lastManualJournalNumber: 0 });
  }
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) =>
    withCashAndBankTransaction(work, { client: db.runner });
  return { db, run };
}

const loan: JournalLineInput[] = [
  { cashAndBankAccountId: "bank", debit: 5000 },
  { accountKey: "LOANS", credit: 5000 },
];

const ledgerOf = (db: FakePrisma, where: Record<string, unknown>) =>
  db.all("ledgerAccount").find((a) => Object.entries(where).every(([k, v]) => a[k] === v))!;

async function balanceOf(db: FakePrisma, where: Record<string, unknown>) {
  const totals = await getLedgerTotals(db.direct, C);
  const t = totals.get(ledgerOf(db, where).id as string) ?? { debit: 0, credit: 0 };
  return Math.round((t.debit - t.credit) * 100) / 100;
}

describe("ensureChartOfAccounts", () => {
  it("creates the default chart and a Ledger Account per Cash & Bank Account — idempotently", async () => {
    const { db } = setup();
    db.seed("expenseCategory", { id: "k1", companyId: C, name: "Repairs" });
    db.seed("expenseCategory", { id: "k2", companyId: C, name: "Security guards" });
    await ensureChartOfAccounts(db.direct, C);
    await ensureChartOfAccounts(db.direct, C);

    const accounts = db.all("ledgerAccount");
    expect(accounts.filter((a) => a.systemKey)).toHaveLength(DEFAULT_CHART.length);
    expect(accounts.filter((a) => a.cashAndBankAccountId).map((a) => a.cashAndBankAccountId)).toEqual([
      "cash",
      "bank",
    ]);
    // Existing categories linked: Repairs → the built-in, the other → its own expense account.
    const cats = db.all("expenseCategory");
    const repairs = cats.find((c) => c.id === "k1")!;
    expect(repairs.ledgerAccountId).toBe(ledgerOf(db, { systemKey: "REPAIRS_MAINTENANCE" }).id);
    const guards = accounts.find((a) => a.name === "Security guards")!;
    expect(guards).toMatchObject({ kind: "EXPENSE", isBuiltIn: false, code: "5910" });
    expect(cats.find((c) => c.id === "k2")!.ledgerAccountId).toBe(guards.id);
    // Built-in expense accounts offered as categories (Repairs & Maintenance already has "Repairs").
    expect(cats.map((c) => c.name).sort()).toEqual(
      ["Office", "Other Expenses", "Repairs", "Security guards"].sort(),
    );
    expect(db.all("booksSettings")[0].chartVersion).toBe(CHART_OF_ACCOUNTS_VERSION);
  });
});

describe("postJournalEntry", () => {
  it("posts a balanced entry with its lines", async () => {
    const { db, run } = setup();
    const result = await run((tx) =>
      postJournalEntry(tx, {
        companyId: C,
        date: day("2026-10-03"),
        source: { type: JOURNAL_SOURCE.TRANSFER, id: "t1" },
        memo: "Loan",
        lines: loan,
      }),
    );
    expect(result.status).toBe("POSTED");
    expect(db.all("journalEntry")).toHaveLength(1);
    expect(db.all("journalEntry")[0]).toMatchObject({ totalAmount: 5000, postingKey: "c1:TRANSFER:t1" });
    expect(db.all("journalLine")).toHaveLength(2);
    expect(await balanceOf(db, { cashAndBankAccountId: "bank" })).toBe(5000);
    expect(await balanceOf(db, { systemKey: "LOANS" })).toBe(-5000);
  });

  it("posts nothing until the Books Start Date is set", async () => {
    const { db, run } = setup({ started: false });
    const result = await run((tx) =>
      postJournalEntry(tx, { companyId: C, date: day("2026-10-03"), source: { type: "X", id: "1" }, memo: "m", lines: loan }),
    );
    expect(result).toEqual({ status: "SKIPPED", reason: "BOOKS_NOT_STARTED" });
    expect(db.all("journalEntry")).toHaveLength(0);
  });

  it("posts nothing dated before the Books Start Date; strict throws", async () => {
    const { db, run } = setup();
    const input = { companyId: C, date: day("2026-09-30"), source: { type: "X", id: "1" }, memo: "m", lines: loan };
    expect(await run((tx) => postJournalEntry(tx, input))).toEqual({
      status: "SKIPPED",
      reason: "BEFORE_BOOKS_START",
    });
    await expect(run((tx) => postJournalEntry(tx, input, { strict: true }))).rejects.toThrow(
      /before the Books Start Date/,
    );
    expect(db.all("journalEntry")).toHaveLength(0);
  });

  it("refuses an unbalanced entry and writes nothing", async () => {
    const { db, run } = setup();
    await expect(
      run((tx) =>
        postJournalEntry(tx, {
          companyId: C,
          date: day("2026-10-03"),
          source: { type: "X", id: "1" },
          memo: "m",
          lines: [loan[0], { accountKey: "LOANS", credit: 4999 }],
        }),
      ),
    ).rejects.toThrow(/does not balance/);
    expect(db.all("journalEntry")).toHaveLength(0);
  });

  it("is idempotent per source: the same event never posts twice", async () => {
    const { db, run } = setup();
    const input = { companyId: C, date: day("2026-10-03"), source: { type: "X", id: "1" }, memo: "m", lines: loan };
    await run((tx) => postJournalEntry(tx, input));
    const again = await run((tx) => postJournalEntry(tx, input));
    expect(again.status).toBe("EXISTS");
    expect(db.all("journalEntry")).toHaveLength(1);
  });

  it("rolls back with the business record", async () => {
    const { db, run } = setup();
    db.failOn.add("bankDeposit");
    await expect(
      run(async (tx) => {
        await postJournalEntry(tx, { companyId: C, date: day("2026-10-03"), source: { type: "X", id: "1" }, memo: "m", lines: loan });
        await tx.bankDeposit.create({ data: { companyId: C } });
      }),
    ).rejects.toThrow();
    expect(db.all("journalEntry")).toHaveLength(0);
    expect(db.all("journalLine")).toHaveLength(0);
  });

  it("refuses a Cash & Bank Account of another Company", async () => {
    const { db, run } = setup();
    db.seed("account", { id: "foreign", companyId: "c2", name: "X", balance: 0, isDeleted: false, isActive: true });
    await expect(
      run((tx) =>
        postJournalEntry(tx, {
          companyId: C,
          date: day("2026-10-03"),
          source: { type: "X", id: "1" },
          memo: "m",
          lines: [{ cashAndBankAccountId: "foreign", debit: 1 }, { accountKey: "LOANS", credit: 1 }],
        }),
      ),
    ).rejects.toThrow(/not found/);
  });
});

describe("reverseJournalEntry / syncJournalEntry", () => {
  const source = { type: JOURNAL_SOURCE.EXPENSE, id: "e1" };
  const plan = (amount: number): JournalLineInput[] => [
    { accountKey: "OFFICE", debit: amount, buildingId: "b1" },
    { cashAndBankAccountId: "cash", credit: amount },
  ];

  it("a Reversal writes the opposite entry, keeps the original, and frees the source", async () => {
    const { db, run } = setup();
    await run((tx) => postJournalEntry(tx, { companyId: C, date: day("2026-10-03"), source, memo: "Paper", lines: plan(40) }));
    const result = await run((tx) =>
      reverseJournalEntry(tx, { companyId: C, source, reason: "Duplicate", now: day("2026-10-05") }),
    );
    expect(result.status).toBe("REVERSED");
    const [original, reversal] = db.all("journalEntry");
    expect(original.reversedById).toBe(reversal.id);
    expect(original.reason).toBe("Duplicate");
    expect(reversal).toMatchObject({ reversalOfId: original.id, memo: "Reversal: Paper", sourceId: "e1" });
    expect(reversal.date).toEqual(day("2026-10-05"));
    expect(await balanceOf(db, { systemKey: "OFFICE" })).toBe(0);
    expect(await balanceOf(db, { cashAndBankAccountId: "cash" })).toBe(0);
    // The source can post again; reversing again finds nothing.
    expect(
      (await run((tx) => postJournalEntry(tx, { companyId: C, date: day("2026-10-06"), source, memo: "Paper", lines: plan(40) }))).status,
    ).toBe("POSTED");
    expect((await run((tx) => reverseJournalEntry(tx, { companyId: C, source: { ...source, id: "nope" } }))).status).toBe(
      "NOTHING_TO_REVERSE",
    );
  });

  it("a Reversal is never dated before its original", async () => {
    const { db, run } = setup();
    await run((tx) => postJournalEntry(tx, { companyId: C, date: day("2026-10-20"), source, memo: "m", lines: plan(5) }));
    await run((tx) => reverseJournalEntry(tx, { companyId: C, source, now: day("2026-10-10") }));
    expect(db.all("journalEntry")[1].date).toEqual(day("2026-10-20"));
  });

  it("sync: unchanged does nothing; changed reverses and re-posts; null reverses only", async () => {
    const { db, run } = setup();
    const sync = (lines: JournalLineInput[] | null, date = day("2026-10-03")) =>
      run((tx) => syncJournalEntry(tx, { companyId: C, date, source, memo: "Paper", lines }));
    expect((await sync(plan(40))).status).toBe("POSTED");
    expect((await sync(plan(40))).status).toBe("UNCHANGED");
    expect(db.all("journalEntry")).toHaveLength(1);
    expect((await sync(plan(55))).status).toBe("POSTED");
    expect(db.all("journalEntry")).toHaveLength(3); // original, reversal, new
    expect(await balanceOf(db, { systemKey: "OFFICE" })).toBe(55);
    expect((await sync(plan(55), day("2026-10-04"))).status).toBe("POSTED"); // date moved
    expect((await sync(null)).status).toBe("REVERSED_ONLY");
    expect(await balanceOf(db, { systemKey: "OFFICE" })).toBe(0);
    expect(await balanceOf(db, { cashAndBankAccountId: "cash" })).toBe(0);
  });

  it("sync: moved before the Books Start Date reverses the posted entry", async () => {
    const { db, run } = setup();
    await run((tx) => syncJournalEntry(tx, { companyId: C, date: day("2026-10-03"), source, memo: "m", lines: plan(9) }));
    const result = await run((tx) =>
      syncJournalEntry(tx, { companyId: C, date: day("2026-09-03"), source, memo: "m", lines: plan(9) }),
    );
    expect(result.status).toBe("REVERSED_ONLY");
    expect(await balanceOf(db, { systemKey: "OFFICE" })).toBe(0);
  });

  it("every entry ever written balances", async () => {
    const { db, run } = setup();
    for (const amount of [10.1, 20.2, 0.3]) {
      await run((tx) => syncJournalEntry(tx, { companyId: C, date: day("2026-10-03"), source, memo: "m", lines: plan(amount) }));
    }
    const byEntry = new Map<string, number>();
    for (const l of db.all("journalLine")) {
      const k = l.journalEntryId as string;
      byEntry.set(k, (byEntry.get(k) ?? 0) + Math.round(((l.debit as number) - (l.credit as number)) * 100));
    }
    expect([...byEntry.values()].every((v) => v === 0)).toBe(true);
  });
});
