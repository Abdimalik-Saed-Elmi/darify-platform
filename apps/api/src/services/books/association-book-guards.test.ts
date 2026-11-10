import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { postJournalEntry, reverseJournalEntryById } from "./books.service";
import { planLevyJournal } from "./levy-posting-plans";
import { planLevyPaymentJournal } from "@/areas/assoc/levy-posting-plans";
import { changeBooksStartDate, previewStartDateChange } from "./books-start-change.service";
import { ensureAssociationAccounts } from "./association-accounts";
import { JOURNAL_SOURCE } from "./posting-plans";
import { registerBooksModulePorts } from "@/routes/books-module-ports";

// As src/index.ts does (P2-1 slice 1): the Books Start Date move runs the catch-up, which reads the modules through the books' ports.
registerBooksModulePorts();

/**
 * Brief 9 AS: the Company's Book and an association's Book stay apart (ADR-009).
 *
 *   C-1 / E-4  a Company Books Start Date move never reverses an association's entries;
 *              moving it past one is refused, by name (no per-association date yet: R6-C-3).
 *   C-5 / E-8  an entry's `bookRef` is the Book of its lines; a caller's different `bookRef` is refused.
 */

const C = "c1";
const A = "assoc1";
const day = (d: string) => new Date(`${d}T00:00:00Z`);

function setup() {
  const db = new FakePrisma();
  db.seed("company", { id: C, currency: "USD" });
  db.seed("account", { id: "bank", companyId: C, name: "Salaam Bank", balance: 0, isDeleted: false, isActive: true });
  db.seed("booksSettings", { companyId: C, booksStartDate: day("2026-01-01"), chartVersion: 0, lastManualJournalNumber: 0 });
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => withCashAndBankTransaction(work, { client: db.runner });
  return { db, run };
}

/** Three March levies in the association's Book, exactly as C posts them, and one Company entry in March. */
async function seedBooks(ctx: ReturnType<typeof setup>) {
  const accounts = await ctx.run((tx) => ensureAssociationAccounts(tx, { companyId: C, associationId: A }));
  for (const id of ["l1", "l2", "l3"]) {
    await ctx.run((tx) =>
      postJournalEntry(
        tx,
        {
          companyId: C,
          date: day("2026-03-01"),
          source: { type: JOURNAL_SOURCE.ASSOC_LEVY, id },
          memo: `Levy ${id}`,
          lines: [
            { ledgerAccountId: accounts.leviesReceivableId, debit: 100, fundRef: accounts.fundRef },
            { ledgerAccountId: accounts.fundId, credit: 100, fundRef: accounts.fundRef },
          ],
          bookRef: accounts.bookRef,
        },
        { strict: true },
      ),
    );
  }
  await ctx.run((tx) =>
    postJournalEntry(tx, {
      companyId: C,
      date: day("2026-03-05"),
      source: { type: JOURNAL_SOURCE.EXPENSE, id: "e1" },
      memo: "Expense",
      lines: [
        { accountKey: "REPAIRS_MAINTENANCE", debit: 40 },
        { cashAndBankAccountId: "bank", credit: 40 },
      ],
    }),
  );
  return accounts;
}

const activeAssocEntries = (db: FakePrisma) =>
  db.all("journalEntry").filter((e) => e.bookRef === `assoc:${A}` && !e.reversedAt && !e.reversalOfId);

describe("C-1 / E-4: a Company Books Start Date move and the association's Book", () => {
  it("the preview counts only the Company's own entries (never the association's)", async () => {
    const ctx = setup();
    await seedBooks(ctx);
    const preview = await previewStartDateChange(ctx.db.asGlobalClient, C, "2026-04-01", day("2026-11-07"));
    expect(preview.direction).toBe("LATER");
    expect(preview.toReverse).toBe(1); // the Company's expense only, never the 3 levies
  });

  it("moving the date past association entries is refused by name, and reverses nothing", async () => {
    const ctx = setup();
    await seedBooks(ctx);
    await expect(
      changeBooksStartDate(C, { date: "2026-04-01", reason: "Count from April" }, { db: ctx.db.asGlobalClient, run: ctx.run, now: day("2026-11-07") }),
    ).rejects.toThrow(/3 association Journal Entries are dated before/);
    expect(activeAssocEntries(ctx.db)).toHaveLength(3);
    expect(ctx.db.all("journalEntry").filter((e) => e.reversalOfId)).toHaveLength(0);
  });

  it("a move that leaves every association entry on or after the new date reverses Company entries only", async () => {
    const ctx = setup();
    await seedBooks(ctx);
    // 2026-03-01 is the levies' date: the move to it leaves them in place and takes nothing of theirs.
    await ctx.run((tx) =>
      postJournalEntry(tx, {
        companyId: C,
        date: day("2026-02-10"),
        source: { type: JOURNAL_SOURCE.EXPENSE, id: "e0" },
        memo: "Expense in February",
        lines: [
          { accountKey: "REPAIRS_MAINTENANCE", debit: 10 },
          { cashAndBankAccountId: "bank", credit: 10 },
        ],
      }),
    );
    const out = await changeBooksStartDate(C, { date: "2026-03-01", reason: "Count from March" }, { db: ctx.db.asGlobalClient, run: ctx.run, now: day("2026-11-07") });
    expect(out.reversed).toBe(1);
    expect(activeAssocEntries(ctx.db)).toHaveLength(3);
    expect(ctx.db.all("journalEntry").filter((e) => e.reversalOfId).every((e) => !e.bookRef)).toBe(true);
  });
});

describe("C-5 / E-8: an entry's bookRef must be the Book of its lines", () => {
  it("refuses Company-Book lines posted with an association's bookRef", async () => {
    const ctx = setup();
    await expect(
      ctx.run((tx) =>
        postJournalEntry(tx, {
          companyId: C,
          date: day("2026-03-05"),
          source: { type: JOURNAL_SOURCE.EXPENSE, id: "x1" },
          memo: "Capital to income, mislabelled",
          lines: [
            { accountKey: "CAPITAL", debit: 1 },
            { accountKey: "OTHER_INCOME", credit: 1 },
          ],
          bookRef: `assoc:${A}`,
        }),
      ),
    ).rejects.toThrow(/Book does not match/);
    expect(ctx.db.all("journalEntry")).toHaveLength(0);
    expect(ctx.db.all("journalLine")).toHaveLength(0);
  });

  it("refuses an association's lines posted with an explicit Company bookRef (null)", async () => {
    const ctx = setup();
    const accounts = await ctx.run((tx) => ensureAssociationAccounts(tx, { companyId: C, associationId: A }));
    await expect(
      ctx.run((tx) =>
        postJournalEntry(tx, {
          companyId: C,
          date: day("2026-03-05"),
          source: { type: JOURNAL_SOURCE.ASSOC_LEVY, id: "x2" },
          memo: "Levy, mislabelled",
          lines: [
            { ledgerAccountId: accounts.leviesReceivableId, debit: 1, fundRef: accounts.fundRef },
            { ledgerAccountId: accounts.fundId, credit: 1, fundRef: accounts.fundRef },
          ],
          bookRef: null,
        }),
      ),
    ).rejects.toThrow(/Book does not match/);
  });

  it("an omitted bookRef takes the lines' Book, on the entry and on every line", async () => {
    const ctx = setup();
    const accounts = await ctx.run((tx) => ensureAssociationAccounts(tx, { companyId: C, associationId: A }));
    const out = await ctx.run((tx) =>
      postJournalEntry(tx, {
        companyId: C,
        date: day("2026-03-05"),
        source: { type: JOURNAL_SOURCE.ASSOC_LEVY, id: "x3" },
        memo: "Levy",
        lines: [
          { ledgerAccountId: accounts.leviesReceivableId, debit: 1, fundRef: accounts.fundRef },
          { ledgerAccountId: accounts.fundId, credit: 1, fundRef: accounts.fundRef },
        ],
      }),
    );
    expect(out.status).toBe("POSTED");
    expect(ctx.db.all("journalEntry")[0].bookRef).toBe(`assoc:${A}`);
    expect(ctx.db.all("journalLine").every((l) => l.bookRef === `assoc:${A}`)).toBe(true);
  });
});

// ----- brief 9 AS (A1 C-6) -----
describe("C-6: the Fund is a dimension on every association line, and each fund balances on its own", () => {
  const FUND = `assoc:${A}:fund`;
  const linesOf = (db: FakePrisma, entryId: string) => db.all("journalLine").filter((l) => l.journalEntryId === entryId);

  it("a levy posted through the levy plan carries the association's fund on both lines", async () => {
    const ctx = setup();
    const accounts = await ctx.run((tx) => ensureAssociationAccounts(tx, { companyId: C, associationId: A }));
    expect(accounts.fundRef).toBe(FUND);
    const out = await ctx.run((tx) =>
      postJournalEntry(
        tx,
        {
          companyId: C,
          date: day("2026-03-01"),
          source: { type: JOURNAL_SOURCE.ASSOC_LEVY, id: "lf1" },
          memo: "Levy lf1",
          lines: planLevyJournal({ amountMinor: 10_000, leviesReceivableId: accounts.leviesReceivableId, fundId: accounts.fundId, fundRef: accounts.fundRef })!,
          bookRef: accounts.bookRef,
        },
        { strict: true },
      ),
    );
    expect(out.status).toBe("POSTED");
    const lines = linesOf(ctx.db, (out as { entry: { id: string } }).entry.id);
    expect(lines.map((l) => [l.fundRef, l.debit, l.credit])).toEqual([
      [FUND, 100, 0],
      [FUND, 0, 100],
    ]);
  });

  it("a levy payment plan carries the fund on every line, and the reversal of such an entry keeps it", async () => {
    const ctx = setup();
    const accounts = await ctx.run((tx) => ensureAssociationAccounts(tx, { companyId: C, associationId: A, moneyAccountId: "bank" }));
    const lines = planLevyPaymentJournal({
      amountMinor: 15_000,
      appliedMinor: 10_000,
      overpaymentMinor: 5_000,
      bankLedgerAccountId: accounts.bankAccountId!,
      leviesReceivableId: accounts.leviesReceivableId,
      ownerCreditId: accounts.ownerCreditId,
      fundRef: accounts.fundRef,
    })!;
    expect(lines.map((l) => l.fundRef)).toEqual([FUND, FUND, FUND]);
    const out = await ctx.run((tx) =>
      postJournalEntry(tx, {
        companyId: C,
        date: day("2026-03-10"),
        source: { type: "LEVY_PAYMENT", id: "p1" },
        memo: "Levy payment",
        lines,
        bookRef: accounts.bookRef,
      }),
    );
    const entryId = (out as { entry: { id: string } }).entry.id;
    const { reversal } = await ctx.run((tx) => reverseJournalEntryById(tx, { companyId: C, entryId, date: day("2026-03-12") }));
    expect(linesOf(ctx.db, reversal.id).map((l) => [l.fundRef, l.debit, l.credit])).toEqual([
      [FUND, 0, 150],
      [FUND, 100, 0],
      [FUND, 50, 0],
    ]);
  });

  it("refuses an association entry whose debits and credits do not balance within a fund", async () => {
    const ctx = setup();
    const accounts = await ctx.run((tx) => ensureAssociationAccounts(tx, { companyId: C, associationId: A }));
    await expect(
      ctx.run((tx) =>
        postJournalEntry(tx, {
          companyId: C,
          date: day("2026-03-01"),
          source: { type: JOURNAL_SOURCE.ASSOC_LEVY, id: "lf2" },
          memo: "Levy across two funds",
          lines: [
            { ledgerAccountId: accounts.leviesReceivableId, debit: 100, fundRef: FUND },
            { ledgerAccountId: accounts.fundId, credit: 100, fundRef: `${FUND}:reserve` },
          ],
          bookRef: accounts.bookRef,
        }),
      ),
    ).rejects.toThrow(/does not balance within fund/);
    expect(ctx.db.all("journalEntry").length).toBe(0);
  });

  it("refuses an association entry with a fund on some lines and not others, and a Company-Book line that carries a fund", async () => {
    const ctx = setup();
    const accounts = await ctx.run((tx) => ensureAssociationAccounts(tx, { companyId: C, associationId: A }));
    await expect(
      ctx.run((tx) =>
        postJournalEntry(tx, {
          companyId: C,
          date: day("2026-03-01"),
          source: { type: JOURNAL_SOURCE.ASSOC_LEVY, id: "lf3" },
          memo: "half dimensioned",
          lines: [
            { ledgerAccountId: accounts.leviesReceivableId, debit: 100, fundRef: FUND },
            { ledgerAccountId: accounts.fundId, credit: 100 },
          ],
          bookRef: accounts.bookRef,
        }),
      ),
    ).rejects.toThrow(/on every line/);
    await expect(
      ctx.run((tx) =>
        postJournalEntry(tx, {
          companyId: C,
          date: day("2026-03-05"),
          source: { type: JOURNAL_SOURCE.EXPENSE, id: "e9" },
          memo: "Company expense in a fund",
          lines: [
            { accountKey: "REPAIRS_MAINTENANCE", debit: 40, fundRef: FUND },
            { cashAndBankAccountId: "bank", credit: 40, fundRef: FUND },
          ],
        }),
      ),
    ).rejects.toThrow(/Company-Book line cannot carry a Fund/);
  });

  it("a Company entry carries no fund on any line (the control: the golden master's rows are untouched)", async () => {
    const ctx = setup();
    await seedBooks(ctx);
    const company = ctx.db.all("journalLine").filter((l) => !l.bookRef);
    expect(company.length).toBe(2);
    expect(company.every((l) => l.fundRef === undefined)).toBe(true);
  });
});
// ----- end brief 9 AS (A1 C-6) -----

// ----- brief 9 AS (re-check A1 N-1) -----
describe("N-1: every association line carries a Fund of its own Book (the reviewer's probe P13)", () => {
  const FUND = `assoc:${A}:fund`;
  const levyLines = (accounts: { leviesReceivableId: string; fundId: string }, fundRef?: string) => [
    { ledgerAccountId: accounts.leviesReceivableId, debit: 100, ...(fundRef === undefined ? {} : { fundRef }) },
    { ledgerAccountId: accounts.fundId, credit: 100, ...(fundRef === undefined ? {} : { fundRef }) },
  ];
  const post = (ctx: ReturnType<typeof setup>, id: string, lines: ReturnType<typeof levyLines>) =>
    ctx.run((tx) =>
      postJournalEntry(tx, { companyId: C, date: day("2026-03-01"), source: { type: JOURNAL_SOURCE.ASSOC_LEVY, id }, memo: `Levy ${id}`, lines }),
    );

  it("P13 (a): an association entry with no Fund on any line is refused", async () => {
    const ctx = setup();
    const accounts = await ctx.run((tx) => ensureAssociationAccounts(tx, { companyId: C, associationId: A }));
    await expect(post(ctx, "n1a", levyLines(accounts))).rejects.toThrow(/carries a Fund on every line/);
    expect(ctx.db.all("journalEntry")).toHaveLength(0);
  });

  it("P13 (b): another association's Fund is refused by name", async () => {
    const ctx = setup();
    const accounts = await ctx.run((tx) => ensureAssociationAccounts(tx, { companyId: C, associationId: A }));
    await expect(post(ctx, "n1b", levyLines(accounts, "assoc:000000000000000000000bad:fund"))).rejects.toThrow(
      /Fund assoc:000000000000000000000bad:fund is not a Fund of the entry's Book assoc:assoc1/,
    );
    expect(ctx.db.all("journalEntry")).toHaveLength(0);
  });

  it("P13 (c): free text ('x') is refused; the association's own Fund posts", async () => {
    const ctx = setup();
    const accounts = await ctx.run((tx) => ensureAssociationAccounts(tx, { companyId: C, associationId: A }));
    await expect(post(ctx, "n1c", levyLines(accounts, "x"))).rejects.toThrow(/Fund x is not a Fund of the entry's Book/);
    expect(ctx.db.all("journalEntry")).toHaveLength(0);
    const out = await post(ctx, "n1d", levyLines(accounts, FUND));
    expect(out.status).toBe("POSTED");
    expect(ctx.db.all("journalLine").map((l) => l.fundRef)).toEqual([FUND, FUND]);
  });

  it("the one exception: the reversal of an entry posted before the Fund dimension (no Fund on any line) still posts, and carries none", async () => {
    const ctx = setup();
    const accounts = await ctx.run((tx) => ensureAssociationAccounts(tx, { companyId: C, associationId: A }));
    // A pre-brief-9 row of the association's Book: entry and lines without fundRef, as the database holds them.
    ctx.db.seed("journalEntry", {
      id: "old1", companyId: C, date: day("2026-02-01"), memo: "Levy payment (before brief 9)", sourceType: "ASSOC_LEVY_PAYMENT", sourceId: "op1",
      postingKey: `${C}:ASSOC_LEVY_PAYMENT:op1`, number: null, isManual: false, totalAmount: 100, reversalOfId: null, reversedAt: null, reversedById: null, reason: null, bookRef: accounts.bookRef,
    });
    ctx.db.seed("journalLine", { id: "old1-0", companyId: C, journalEntryId: "old1", ledgerAccountId: accounts.leviesReceivableId, debit: 100, credit: 0, date: day("2026-02-01"), position: 0, bookRef: accounts.bookRef });
    ctx.db.seed("journalLine", { id: "old1-1", companyId: C, journalEntryId: "old1", ledgerAccountId: accounts.fundId, debit: 0, credit: 100, date: day("2026-02-01"), position: 1, bookRef: accounts.bookRef });
    const { reversal } = await ctx.run((tx) => reverseJournalEntryById(tx, { companyId: C, entryId: "old1", date: day("2026-03-12") }));
    expect(reversal.reversalOfId).toBe("old1");
    const lines = ctx.db.all("journalLine").filter((l) => l.journalEntryId === reversal.id);
    expect(lines.map((l) => [l.fundRef, l.debit, l.credit])).toEqual([
      [undefined, 0, 100],
      [undefined, 100, 0],
    ]);
  });
});
// ----- end brief 9 AS (re-check A1 N-1) -----
