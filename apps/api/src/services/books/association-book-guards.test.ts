import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { postJournalEntry } from "./books.service";
import { changeBooksStartDate, previewStartDateChange } from "./books-start-change.service";
import { ensureAssociationAccounts } from "./association-accounts";
import { JOURNAL_SOURCE } from "./posting-plans";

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
            { ledgerAccountId: accounts.leviesReceivableId, debit: 100 },
            { ledgerAccountId: accounts.fundId, credit: 100 },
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
            { ledgerAccountId: accounts.leviesReceivableId, debit: 1 },
            { ledgerAccountId: accounts.fundId, credit: 1 },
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
          { ledgerAccountId: accounts.leviesReceivableId, debit: 1 },
          { ledgerAccountId: accounts.fundId, credit: 1 },
        ],
      }),
    );
    expect(out.status).toBe("POSTED");
    expect(ctx.db.all("journalEntry")[0].bookRef).toBe(`assoc:${A}`);
    expect(ctx.db.all("journalLine").every((l) => l.bookRef === `assoc:${A}`)).toBe(true);
  });
});
