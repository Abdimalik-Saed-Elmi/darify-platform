import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

/**
 * PINNING TESTS for known bug 4, "unstable key generation in generated documents"
 * (docs/known-bugs-phase0.md, ADR-016). They assert today's behaviour ON PURPOSE and are scheduled
 * for Phase 1. When it is fixed, delete or invert them and update docs/known-bugs-phase0.md.
 *
 * A Journal Entry with no source id (a Manual Journal) gets `postingKey =
 * <companyId>:<type>:<randomUUID()>` (books.service.ts postJournalEntry), and a custom Ledger Account
 * gets `uniqueKey = <companyId>:custom:<randomUUID()>` (accounting.service.ts createLedgerAccount).
 * The same input therefore produces a different stored key on every run. Neither key is in the
 * four golden-master outputs; the harness seeds randomUUID anyway (control C3).
 */

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { postJournalEntry } from "./books.service";
import { JOURNAL_SOURCE, type JournalLineInput } from "./posting-plans";

const C = "c1";
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

function setup() {
  const db = new FakePrisma();
  db.defaults.expenseCategory = { isActive: true, isDeleted: false };
  db.seed("account", { id: "bank", companyId: C, name: "Salaam Bank", balance: 0, isDeleted: false, isActive: true });
  db.seed("booksSettings", { companyId: C, booksStartDate: new Date("2026-10-01T00:00:00Z"), chartVersion: 0, lastManualJournalNumber: 0 });
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => withCashAndBankTransaction(work, { client: db.runner });
  return { db, run };
}

const lines: JournalLineInput[] = [
  { cashAndBankAccountId: "bank", debit: 100 },
  { accountKey: "LOANS", credit: 100 },
];

describe("KNOWN BUG 4 (pinned until Phase 1): random keys on sourceless Journal Entries", () => {
  it("PINS: the same sourceless entry posted twice is stored twice, each with a random UUID postingKey", async () => {
    const { db, run } = setup();
    const input = { companyId: C, date: new Date("2026-10-02T00:00:00Z"), source: { type: JOURNAL_SOURCE.MANUAL }, memo: "Loan", lines };
    const first = await run((tx) => postJournalEntry(tx, input, { isManual: true }));
    const second = await run((tx) => postJournalEntry(tx, input, { isManual: true }));
    expect(first.status).toBe("POSTED");
    expect(second.status).toBe("POSTED"); // not EXISTS: there is no idempotency without a source id

    const keys = db.all("journalEntry").map((e) => e.postingKey as string);
    expect(keys).toHaveLength(2);
    for (const k of keys) expect(k).toMatch(new RegExp(`^${C}:MANUAL:${UUID}$`));
    expect(keys[0]).not.toBe(keys[1]);
  });
});
