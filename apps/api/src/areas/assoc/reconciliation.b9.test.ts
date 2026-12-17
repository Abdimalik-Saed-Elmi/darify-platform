import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { ensureChartOfAccounts, postJournalEntry } from "@/services/books/books.service";
import { ensureAssociationAccounts } from "@/services/books/association-accounts";
import { postCashAndBank, postOpeningBalance, withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { postCashAndBankOpening } from "@/services/books/event-postings.service";
import { amendAssociationDetails } from "./association.service";
import { createAssocBudget, listLevies, runLevyRun } from "./levy-run.service";
import { correctLevyPaymentNow, recordLevyPaymentNow } from "./levy-payments.service";
import * as recon from "./reconciliation.service";
import { getAssocOwnerStatement } from "./owner-statement.service";
import { reconcile } from "./reconciliation-rules";

/**
 * Brief 9 AS: A2's defects in E's reconciliation (and D's dating), through the real services:
 * C's levy run, D's payments and corrections, E's reconciliation and statement. FakePrisma.
 * Every test here failed on the parent (9fad621); the report shows both runs.
 */

const C = "c1";
const A = "as1";
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const T = (s: string) => new Date(s);
let db: FakePrisma;

const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => withCashAndBankTransaction(work, { client: db.runner });

/** Two Units at 50/50, owners pA and pB; January and February budgets of 200.00 (100.00 each owner each month). */
async function setup() {
  db = new FakePrisma();
  h.db = db;
  db.seed("company", { id: C, name: "Hodan Residences Ltd", currency: "USD" });
  db.seed("account", { id: "bank", companyId: C, name: "Association bank", balance: 0, isDeleted: false, isActive: true });
  db.seed("account", { id: "bank2", companyId: C, name: "Association new bank", balance: 0, isDeleted: false, isActive: true });
  db.seed("booksSettings", { companyId: C, booksStartDate: day("2026-01-01"), chartVersion: 0, lastManualJournalNumber: 0, utilitySupplierVersion: 1 });
  await ensureChartOfAccounts(db.direct, C);
  db.seed("association", { id: A, companyId: C, name: "Hodan Residences", periodApportionment: "WHOLE_PERIOD", isDeleted: false, moneyAccountId: "bank" });
  for (const [unitId, personId] of [["u1", "pA"], ["u2", "pB"]]) {
    db.seed("person", { id: personId, companyId: C, name: personId, phone: null, isDeleted: false });
    db.seed("assocUnit", { companyId: C, associationId: A, unitId, effectiveFrom: day("2025-01-01"), effectiveTo: null });
    db.seed("participationQuota", { companyId: C, associationId: A, unitId, basisPoints: 5000, effectiveFrom: day("2025-01-01"), effectiveTo: null });
    db.seed("ownership", { companyId: C, unitId, ownerId: `user-${personId}`, personId, ownerShare: 10_000, startDate: day("2024-01-01"), endDate: null, isActive: true, isDeleted: false });
  }
  db.seed("companySettings", { companyId: C, invoiceDueDay: 5 });
  for (const m of ["2026-01-01", "2026-02-01"]) {
    await createAssocBudget({ companyId: C, associationId: A, periodStart: day(m), totalMinor: 20_000 });
    await runLevyRun({ companyId: C, associationId: A, periodStart: day(m) }, { client: db.runner });
  }
}

const pay = (personId: string, amountMinor: number, paidAt: string, now?: string) =>
  recordLevyPaymentNow({ companyId: C, associationId: A, personId, amountMinor, paidAt: day(paidAt), ...(now ? { now: T(now) } : {}) }, { client: db.runner });
const reconcileAt = (periodEnd: string) =>
  recon.runAssocReconciliation({ companyId: C, associationId: A, periodStart: day("2026-01-01"), periodEnd: day(periodEnd) }, db.asGlobalClient as never);

beforeEach(async () => {
  await setup();
});

describe("A2 E-1: a cancelled payment is not paid", () => {
  it("A pays 200.00 on 02-10 and it is cancelled on 03-05: as at 03-31 the reconciliation MATCHES (owners owe 200.00 again)", async () => {
    const p = await pay("pA", 20_000, "2026-02-10");
    await correctLevyPaymentNow({ companyId: C, associationId: A, levyPaymentId: p.payment.id, reason: "Cheque bounced", now: T("2026-03-05T09:00:00Z") }, { client: db.runner });
    const feb = await reconcileAt("2026-02-28");
    expect(feb.result.status).toBe("MATCHED");
    const mar = await reconcileAt("2026-03-31");
    expect(mar.result.failed).toEqual([]);
    expect(mar.result).toMatchObject({ status: "MATCHED", bankMinor: 0, fundMinor: 40_000, arrearsMinor: 40_000, ownerCreditMinor: 0 });
  });

  it("the owner's statement shows the cancellation as its own line, and closes at what the owner owes", async () => {
    const p = await pay("pA", 20_000, "2026-02-10");
    await correctLevyPaymentNow({ companyId: C, associationId: A, levyPaymentId: p.payment.id, reason: "Cheque bounced", now: T("2026-03-05T09:00:00Z") }, { client: db.runner });
    const s = await getAssocOwnerStatement({ companyId: C, associationId: A, personId: "pA", from: day("2026-01-01"), to: day("2026-03-31") });
    expect(s.lines.map((l) => [l.kind, l.debitMinor, l.creditMinor])).toEqual([
      ["LEVY", 10_000, 0],
      ["LEVY", 10_000, 0],
      ["PAYMENT", 0, 20_000],
      ["PAYMENT_CANCELLED", 20_000, 0],
    ]);
    expect(s.closingBalanceMinor).toBe(20_000);
    expect(s.arrears.totalMinor).toBe(20_000);
    expect(s.ties).toBe(true);
  });
});

describe("A2 E-6: a correction with a back-dated replacement never pays a levy twice", () => {
  it("between the original date and the correction, only one of the two payments counts, and no receivable goes negative", async () => {
    const p = await pay("pA", 20_000, "2026-02-10");
    await correctLevyPaymentNow(
      { companyId: C, associationId: A, levyPaymentId: p.payment.id, reason: "It was 150.00, not 200.00", now: T("2026-03-05T09:00:00Z"), replacement: { amountMinor: 15_000, paidAt: day("2026-02-10") } },
      { client: db.runner },
    );
    // As at 02-28 only the original 200.00 counts (the replacement is posted at the correction, 03-05):
    // A owes 0, B owes 200.00. On the parent both counted: A's receivable went to -150.00 and it MATCHED.
    const feb = await reconcileAt("2026-02-28");
    expect(feb.result).toMatchObject({ status: "MATCHED", arrearsMinor: 20_000, booksReceivableMinor: 20_000, bankMinor: 20_000 });
    expect(feb.result.independent?.overAppliedMinor).toBe(0);
    const mar = await reconcileAt("2026-03-31");
    expect(mar.result).toMatchObject({ status: "MATCHED", arrearsMinor: 25_000, booksReceivableMinor: 25_000, bankMinor: 15_000 });
  });

  it("an over-applied levy is a MISMATCH (OVER_APPLIED), whatever the books say", () => {
    const sides = { bankMinor: 0, fundMinor: 0, arrearsMinor: 0, ownerCreditMinor: 0, booksReceivableMinor: 0, booksOwnerCreditMinor: 0, bookNetMinor: 0 };
    const r = reconcile({ ...sides, independent: { leviedMinor: 0, receivedMinor: 0, cashRecordMinor: 0, booksBankNowMinor: 0, foreignCashCount: 0, overAppliedMinor: 1, runTotalProblems: [] } });
    expect(r.failed).toEqual(["OVER_APPLIED"]);
  });
});

describe("A2 E-2: cash in the association's Account that the journal never saw", () => {
  it("750.00 of rent in the association's Account with no journal: MISMATCH on CASH and FOREIGN_CASH", async () => {
    await pay("pA", 20_000, "2026-02-10");
    // The PM path before the Books Start Date: the AccountTransaction, and no Journal Entry.
    db.seed("accountTransaction", { companyId: C, accountId: "bank", amount: 750, type: "CREDIT", balanceAfter: 950, referenceType: "PAYMENT", referenceId: "rent-1" });
    const out = await reconcileAt("2026-03-31");
    expect(out.result.status).toBe("MISMATCH");
    expect(out.result.failed).toEqual(expect.arrayContaining(["CASH", "FOREIGN_CASH"]));
  });
});

describe("A2 E-3: each term tied to a record the journal did not write", () => {
  it("a journal Dr bank 500.00 / Cr fund 500.00 in the association's Book: MISMATCH on FUND_LEVIED and BANK_RECEIVED", async () => {
    await pay("pA", 20_000, "2026-02-10");
    const acc = await run((tx) => ensureAssociationAccounts(tx, { companyId: C, associationId: A, moneyAccountId: "bank" }));
    await run((tx) =>
      postJournalEntry(tx, {
        companyId: C,
        date: day("2026-02-15"),
        source: { type: "MANUAL", id: "mj-1" },
        memo: "Mis-posted",
        lines: [
          { ledgerAccountId: acc.bankAccountId!, debit: 500, fundRef: acc.fundRef },
          { ledgerAccountId: acc.fundId, credit: 500, fundRef: acc.fundRef },
        ],
      }),
    );
    const out = await reconcileAt("2026-03-31");
    expect(out.result.failed).toEqual(expect.arrayContaining(["FUND_LEVIED", "BANK_RECEIVED"]));
  });

  it("a Levy deleted together with its Journal Entry and lines: MISMATCH on RUN_TOTAL", async () => {
    const levy = db.all("levy")[0];
    const entry = db.all("journalEntry").find((e) => e.sourceId === levy.id)!;
    await db.direct.journalLine.deleteMany({ where: { journalEntryId: entry.id as string } });
    await db.direct.journalEntry.delete({ where: { id: entry.id as string } });
    await db.direct.levy.delete({ where: { id: levy.id as string } });
    const out = await reconcileAt("2026-03-31");
    // Re-check NEW-2: the levy-number counter now also shows the missing number.
    expect(out.result.failed).toEqual(["RUN_TOTAL", "LEVY_NUMBERS"]);
  });
});

// ----- brief 9 AS (re-check A2 NEW-1, NEW-2) -----
describe("NEW-1 and NEW-2: a levy no run issued, and a whole run deleted (the reviewer's probes P5c and P5b)", () => {
  /** An extra Levy charged to pA with its journal (Dr Levies Receivable / Cr Fund, in the Fund), and no LevyRun behind it. */
  const orphanLevy = async (levyNumber: string, amountMinor: number) => {
    const acc = await run((tx) => ensureAssociationAccounts(tx, { companyId: C, associationId: A, moneyAccountId: "bank" }));
    const levy = db.seed("levy", {
      id: `orphan-${levyNumber}`, companyId: C, associationId: A, levyRunId: "run-that-does-not-exist", unitId: "u1", personId: "pA", levyNumber, amountMinor, residualMinor: 0,
      dueDate: day("2026-02-10"), periodStart: day("2026-02-01"), periodEnd: day("2026-02-28"), basisPoints: 5000, ownerWeight: 10_000,
    });
    await run((tx) =>
      postJournalEntry(tx, {
        companyId: C,
        date: day("2026-02-01"),
        source: { type: "ASSOC_LEVY", id: levy.id as string },
        memo: `Levy ${levyNumber}`,
        lines: [
          { ledgerAccountId: acc.leviesReceivableId, debit: amountMinor / 100, fundRef: acc.fundRef },
          { ledgerAccountId: acc.fundId, credit: amountMinor / 100, fundRef: acc.fundRef },
        ],
      }),
    );
  };

  it("P5c: a levy with its journal that no run issued is a MISMATCH on RUN_TOTAL, named (fund = levied, so FUND_LEVIED alone agrees)", async () => {
    await orphanLevy("ADJ-2026-1", 7_700);
    const out = await reconcileAt("2026-03-31");
    expect(out.result.independent).toMatchObject({ leviedMinor: 47_700 });
    expect(out.result.fundMinor).toBe(47_700);
    expect(out.result.failed).toEqual(["RUN_TOTAL"]);
    expect(out.result.mismatches).toEqual(["RUN_TOTAL: levy ADJ-2026-1 (2026-02-01, 7700 minor units) stands on no issued levy run"]);
  });

  it("P5c with a counter-format number: RUN_TOTAL names it, and LEVY_NUMBERS sees it beyond the counter", async () => {
    await orphanLevy("LVY-2026-00005", 7_700);
    const out = await reconcileAt("2026-03-31");
    expect(out.result.failed).toEqual(["RUN_TOTAL", "LEVY_NUMBERS"]);
    expect(out.result.mismatches[1]).toBe("LEVY_NUMBERS: 2026: counter at 4, 5 Levies; 1 beyond the counter (LVY-2026-00005)");
  });

  it("P5b: February's run deleted with its Levies, Journal Entries and lines is a MISMATCH on LEVY_NUMBERS (the counter stays at 4)", async () => {
    const feb = db.all("levyRun").find((r) => (r.periodStart as Date).getTime() === day("2026-02-01").getTime())!;
    const levies = db.all("levy").filter((l) => l.levyRunId === feb.id);
    expect(levies).toHaveLength(2);
    for (const levy of levies) {
      const entry = db.all("journalEntry").find((e) => e.sourceId === levy.id)!;
      await db.direct.journalLine.deleteMany({ where: { journalEntryId: entry.id as string } });
      await db.direct.journalEntry.delete({ where: { id: entry.id as string } });
      await db.direct.levy.delete({ where: { id: levy.id as string } });
    }
    await db.direct.levyRun.delete({ where: { id: feb.id as string } });
    const out = await reconcileAt("2026-03-31");
    // Every other tie agrees: the period is simply gone from documents and journal alike.
    expect(out.result).toMatchObject({ fundMinor: 20_000, independent: expect.objectContaining({ leviedMinor: 20_000, runTotalProblems: [] }) });
    expect(out.result.failed).toEqual(["LEVY_NUMBERS"]);
    expect(out.result.mismatches).toEqual(["LEVY_NUMBERS: 2026: counter at 4, 2 Levies; missing 2 (LVY-2026-00003, LVY-2026-00004)"]);
    expect((out.row.checks as { check: string; ok: boolean }[]).find((c) => c.check === "LEVY_NUMBERS")).toMatchObject({ ok: false });
  });

  it("the control: both runs intact, the counter at 4 and the Levies 1..4, LEVY_NUMBERS passes and is printed", async () => {
    const out = await reconcileAt("2026-03-31");
    expect(out.result.status).toBe("MATCHED");
    expect((out.row.checks as { check: string; ok: boolean; line: string }[]).find((c) => c.check === "LEVY_NUMBERS")).toEqual({
      check: "LEVY_NUMBERS",
      ok: true,
      line: "LEVY_NUMBERS: every levy-number counter is matched by the Levies 1..lastNumber",
    });
  });
});
// ----- end brief 9 AS (re-check A2 NEW-1, NEW-2) -----

describe("A2 E-5: a change of the association's bank Account", () => {
  it("the old bank's lines still count: no false MISMATCH after moneyAccountId changes", async () => {
    await pay("pA", 20_000, "2026-02-10");
    await db.direct.association.update({ where: { id: A }, data: { moneyAccountId: "bank2" } });
    const out = await reconcileAt("2026-03-31");
    expect(out.result).toMatchObject({ status: "MATCHED", bankMinor: 20_000 });
  });
});

// ----- brief 16 P3-B -----
describe("brief 16 P3-B: an association banks into an account made on the Cash & Bank screen", () => {
  /** As the Cash & Bank create (ServiceCashAndBankBooks.openAccount, #205) opens an account: the row, postOpeningBalance, postCashAndBankOpening, in one transaction. */
  async function openOnTheScreen(id: string, openingBalance: number) {
    db.seed("account", { id, companyId: C, name: `Account ${id}`, balance: 0, isDeleted: false, isActive: true });
    await run(async (tx) => {
      const opened = await postOpeningBalance(tx, { companyId: C, accountId: id, openingBalance, openingDate: day("2026-01-15"), now: T("2026-11-07T00:00:00Z") });
      await postCashAndBankOpening(tx, { companyId: C, accountId: id, accountName: `Account ${id}`, amount: opened.balance, openingDate: day("2026-01-15") });
    });
  }
  const account = (id: string) => db.all("account").find((a) => a.id === id)!;

  it("THE DEFECT, end to end: opened at 0, given to the association, a levy payment recorded into it, and the reconciliation MATCHES", async () => {
    await openOnTheScreen("screen", 0);
    await run((tx) => amendAssociationDetails(tx, C, A, { moneyAccountId: "screen" }));
    // It is the association's from the moment it is given, not from the first levy payment.
    expect(account("screen").bookRef).toBe(`assoc:${A}`);

    const p = await pay("pA", 20_000, "2026-02-10");
    expect(p.payment).toMatchObject({ accountId: "screen", amountMinor: 20_000, appliedMinor: 20_000, status: "PAID" });
    expect(account("screen").balance).toBe(200);
    expect(db.all("accountTransaction").filter((t) => t.accountId === "screen").map((t) => [t.referenceType, t.amount])).toEqual([
      ["OPENING_BALANCE", 0],
      ["LEVY_PAYMENT", 200],
    ]);

    const out = await reconcileAt("2026-03-31");
    expect(out.result.failed).toEqual([]);
    expect(out.result).toMatchObject({ status: "MATCHED", bankMinor: 20_000, fundMinor: 40_000, arrearsMinor: 20_000 });
    expect(out.result.independent).toMatchObject({ foreignCashCount: 0, cashRecordMinor: 20_000, booksBankNowMinor: 20_000 });
  });

  it("the Opening Balance line of 0 is not foreign cash; nothing else is excused by it", async () => {
    await pay("pA", 20_000, "2026-02-10");
    db.seed("accountTransaction", { companyId: C, accountId: "bank", amount: 0, type: "CREDIT", balanceAfter: 0, referenceType: "OPENING_BALANCE", referenceId: "bank" });
    const clean = await reconcileAt("2026-03-31");
    expect(clean.result.failed).toEqual([]);
    expect(clean.result.status).toBe("MATCHED");
    // One cent of Opening Balance in the association's account is Company money in it: both alarms.
    db.seed("accountTransaction", { companyId: C, accountId: "bank", amount: 0.01, type: "CREDIT", balanceAfter: 200.01, referenceType: "OPENING_BALANCE", referenceId: "bank" });
    const cent = await reconcileAt("2026-03-31");
    expect(cent.result.status).toBe("MISMATCH");
    expect(cent.result.failed).toEqual(expect.arrayContaining(["CASH", "FOREIGN_CASH"]));
    expect(cent.result.independent).toMatchObject({ foreignCashCount: 1 });
  });

  it("an account holding Company money is refused when it is given, and the association keeps the account it had", async () => {
    await openOnTheScreen("company", 500);
    await expect(run((tx) => amendAssociationDetails(tx, C, A, { moneyAccountId: "company" }))).rejects.toThrow(/already holds Company money/);
    expect(db.all("association").find((a) => a.id === A)!.moneyAccountId).toBe("bank");
    expect(account("company").bookRef ?? null).toBeNull();
    // And the levy payment still goes where it went before.
    const p = await pay("pA", 20_000, "2026-02-10");
    expect(p.payment.accountId).toBe("bank");
  });

  it("after it is given, a rent receipt into it is refused (the window between the choice and the first levy payment is closed)", async () => {
    await openOnTheScreen("screen", 0);
    await run((tx) => amendAssociationDetails(tx, C, A, { moneyAccountId: "screen" }));
    await expect(
      run((tx) => postCashAndBank(tx, { companyId: C, entries: [{ accountId: "screen", amount: 750, type: "CREDIT" }], referenceType: "PAYMENT", referenceId: "rent-1" })),
    ).rejects.toThrow(/is an association's account; it takes only that association's levy payments/);
    expect(account("screen").balance).toBe(0);
  });
});
// ----- end brief 16 P3-B -----

describe("A2 E-9: the reconciliation reads only", () => {
  it("creates no Ledger Account, and moves no bank into the Book", async () => {
    // A second association that has never posted.
    db.seed("association", { id: "as2", companyId: C, name: "Empty Owners", periodApportionment: "WHOLE_PERIOD", isDeleted: false, moneyAccountId: "bank2" });
    const before = { ledgers: db.all("ledgerAccount").length, bank2: db.all("account").find((a) => a.id === "bank2")!.bookRef ?? null };
    const out = await recon.runAssocReconciliation({ companyId: C, associationId: "as2", periodStart: day("2026-01-01"), periodEnd: day("2026-03-31") }, db.asGlobalClient as never);
    expect(out.result.status).toBe("MATCHED");
    expect(db.all("ledgerAccount").length).toBe(before.ledgers);
    expect(db.all("account").find((a) => a.id === "bank2")!.bookRef ?? null).toBe(before.bank2);
  });
});

describe("R6-C-2: the reconciliation prints all four terms, matched or not", () => {
  it("a MATCHED row carries the identity with bank, fund, arrears and owner credit", async () => {
    await pay("pA", 20_000, "2026-02-10");
    await pay("pB", 5_000, "2026-02-12");
    const out = await reconcileAt("2026-02-28");
    expect(out.result.status).toBe("MATCHED");
    expect(out.result.identity).toBe("bank 250.00 = fund 400.00 - arrears 150.00 + owner credit 0.00 (= 250.00); difference 0.00");
    expect((out.row.checks as { check: string; line: string }[])[0]).toEqual({ check: "IDENTITY", ok: true, line: out.result.identity });
  });
});

describe("A2 E-10: a mismatch is listed until it is resolved, by an attributed record pointing at a later MATCHED run", () => {
  it("lists the unresolved MISMATCH, refuses a resolution without a later MATCHED run, and records one with it", async () => {
    await pay("pA", 20_000, "2026-02-10");
    db.seed("accountTransaction", { companyId: C, accountId: "bank", amount: 1, type: "CREDIT", balanceAfter: 201, referenceType: "PAYMENT", referenceId: "stray" });
    const bad = await reconcileAt("2026-03-31");
    expect(bad.result.status).toBe("MISMATCH");
    expect((await recon.listUnresolvedMismatches({ companyId: C, associationId: A })).map((r) => r.id)).toEqual([bad.row.id]);
    await expect(
      recon.resolveMismatch({ companyId: C, associationId: A, reconciliationId: bad.row.id, matchedReconciliationId: bad.row.id, reason: "Stray 0.01 moved out", correctingDocument: "TR-1", resolvedById: "admin1" }),
    ).rejects.toThrow(/MATCHED/);
    // The stray cent is moved out of the account (the correcting document), and a later run matches.
    db.all("accountTransaction").find((t) => t.referenceId === "stray")!.referenceType = "LEVY_PAYMENT";
    db.seed("accountTransaction", { companyId: C, accountId: "bank", amount: 1, type: "DEBIT", balanceAfter: 200, referenceType: "LEVY_PAYMENT_CANCEL", referenceId: "stray" });
    const good = await reconcileAt("2026-03-31");
    expect(good.result.status).toBe("MATCHED");
    await recon.resolveMismatch({ companyId: C, associationId: A, reconciliationId: bad.row.id, matchedReconciliationId: good.row.id, reason: "Stray 0.01 moved out", correctingDocument: "TR-1", resolvedById: "admin1" });
    expect(await recon.listUnresolvedMismatches({ companyId: C, associationId: A })).toEqual([]);
  });
});

describe("R6-D-1 addition: a levy reopened by a cancellation is visibly marked, with the date", () => {
  it("cancelling A's payment marks both levies it had paid reopened on 03-05, in the list and on the statement", async () => {
    const p = await pay("pA", 20_000, "2026-02-10");
    await correctLevyPaymentNow({ companyId: C, associationId: A, levyPaymentId: p.payment.id, reason: "Cheque bounced", now: T("2026-03-05T09:00:00Z") }, { client: db.runner });
    const mine = (await listLevies({ companyId: C, associationId: A, personId: "pA" })).map((l) => [l.levyNumber, l.reopened, l.reopenedOn?.toISOString() ?? null]);
    expect(mine).toEqual([
      ["LVY-2026-00001", true, "2026-03-05T09:00:00.000Z"],
      ["LVY-2026-00003", true, "2026-03-05T09:00:00.000Z"],
    ]);
    const b = await listLevies({ companyId: C, associationId: A, personId: "pB" });
    expect(b.every((l) => !l.reopened)).toBe(true);
    const s = await getAssocOwnerStatement({ companyId: C, associationId: A, personId: "pA", from: day("2026-01-01"), to: day("2026-03-31") });
    expect(s.arrears.levies.map((l) => [l.reopened, l.reopenedOn])).toEqual([
      [true, "2026-03-05T09:00:00.000Z"],
      [true, "2026-03-05T09:00:00.000Z"],
    ]);
  });
});

describe("Layer 4 (record scope) in assoc's services", () => {
  it("a payment of one association cannot be cancelled through another's, even in the same Company", async () => {
    db.seed("association", { id: "as2", companyId: C, name: "Other Owners", periodApportionment: "WHOLE_PERIOD", isDeleted: false, moneyAccountId: null });
    const p = await pay("pA", 20_000, "2026-02-10");
    await expect(
      correctLevyPaymentNow({ companyId: C, associationId: "as2", levyPaymentId: p.payment.id, reason: "Wrong association" }, { client: db.runner }),
    ).rejects.toMatchObject({ code: "RECORD_NOT_IN_SCOPE", layer: 4, statusCode: 404 });
    expect(db.all("levyPayment")[0].status).toBe("PAID");
  });

  it("a payment for a Person of another Company is refused", async () => {
    db.seed("person", { id: "pX", companyId: "c2", name: "Elsewhere", phone: null, isDeleted: false });
    await expect(pay("pX", 1_000, "2026-02-10")).rejects.toMatchObject({ code: "RECORD_NOT_IN_SCOPE" });
  });
});
