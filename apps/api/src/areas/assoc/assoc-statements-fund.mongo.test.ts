import { spawnSync } from "child_process";
import path from "path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";

/**
 * Brief 8 section E on a REAL local mongod (replica set, for transactions), synthetic data only.
 * Runs only when TIER2_INDEX_TEST_URL is set and points at 127.0.0.1 (the switch the other
 * *.mongo.test.ts files use), e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27144/?replicaSet=rs0&directConnection=true npx vitest run src/areas/assoc
 * Its own database (b8e_assoc_test) is dropped and re-pushed (`prisma db push`) first.
 *
 * C (levy run) and D (payments) are not built here: their models are contract stubs, and this
 * file posts what the contract says they post (association-accounts.ts header), through the
 * books posting service, so the reconciliation and statements are tested against real postings.
 */
const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "b8e_assoc_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);

const h = vi.hoisted(() => {
  // src/lib/prisma builds the app's client at import; point it at the test database too (never used for writes here).
  const url = process.env.TIER2_INDEX_TEST_URL;
  if (url && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(url)) process.env.DATABASE_URL = url.replace(/\/(\?|$)/, "/b8e_assoc_test$1");
  return { errors: [] as string[] };
});
vi.mock("@/utils/logger", () => ({
  default: {
    error: (...a: unknown[]) => h.errors.push(a.map(String).join(" ")),
    warn: () => undefined,
    info: () => undefined,
    debug: () => undefined,
  },
}));

import { COMPANY_BOOK, getLedgerTotals, postJournalEntry } from "@/services/books/books.service";
import { ensureChartOfAccounts } from "@/services/books/books.service";
import { toCents } from "@/services/books/journal-rules";
import { associationAccounts } from "./association-books";
import { postCashAndBank } from "@/services/financial/cash-and-bank-posting.service";
import { CASH_AND_BANK_REFERENCE, planPaymentEntries } from "@/services/financial/cash-and-bank-rules";
import { runAssocReconciliation } from "./reconciliation.service";
import { getAssocOwnerStatement } from "./owner-statement.service";

const d = (m: number, day: number) => new Date(Date.UTC(2025, m, day));
const endOf = (m: number, day: number) => new Date(Date.UTC(2025, m, day, 23, 59, 59, 999));
const major = (minor: number) => minor / 100;

describe.skipIf(!local)("assoc owner statements and the three-way reconciliation on a real mongod", () => {
  const dbUrl = () => URL!.replace(/\/(\?|$)/, `/${DB}$1`);
  let db: PrismaClient;
  const ids: Record<string, string> = {};
  let accounts: Awaited<ReturnType<typeof associationAccounts>>;
  let companyTotalsBefore: string;

  const levy = async (key: string, personKey: string, m: number, amountMinor: number) => {
    const row = await db.levy.create({
      data: {
        companyId: ids.company,
        associationId: ids.assoc,
        levyRunId: ids[`run${m}`],
        unitId: ids[`unit${personKey}`],
        personId: ids[personKey],
        levyNumber: `ASSOC-LV-2025-${key}`,
        amountMinor,
        residualMinor: 0,
        dueDate: d(m, 10),
        periodStart: d(m, 1),
        // brief 9 AS (A2 E-7): the fields C's schema requires, which this seed predated.
        periodEnd: new Date(Date.UTC(2025, m + 1, 0)),
        basisPoints: 3333,
        ownerWeight: 10_000,
      },
    });
    ids[key] = row.id;
    // C: Dr LEVIES_RECEIVABLE / Cr FUND, in the association's Book, on periodStart.
    const r = await db.$transaction((tx) =>
      postJournalEntry(tx, {
        companyId: ids.company,
        date: row.periodStart,
        source: { type: "ASSOC_LEVY", id: row.id },
        memo: `Levy ${row.levyNumber}`,
        lines: [
          { ledgerAccountId: accounts.leviesReceivableId, debit: major(amountMinor), unitId: row.unitId, fundRef: accounts.fundRef },
          { ledgerAccountId: accounts.fundId, credit: major(amountMinor), unitId: row.unitId, fundRef: accounts.fundRef },
        ],
      }),
    );
    expect(r.status).toBe("POSTED");
  };

  /** D: a payment applied oldest first (the allocations are given here in that order), excess to credit. */
  const pay = async (key: string, personKey: string, paidAt: Date, amountMinor: number, allocs: [string, number][]) => {
    const allocated = allocs.reduce((s, [, minor]) => s + minor, 0);
    // brief 9 AS (A2 E-7): the fields D's schema requires, which this stub predated.
    const row = await db.levyPayment.create({
      data: {
        companyId: ids.company, associationId: ids.assoc, personId: ids[personKey], amountMinor, receiptNumber: `ASSOC-RC-${key}`, paidAt,
        appliedMinor: allocated, overpaymentMinor: amountMinor - allocated, accountId: ids.assocBank, applicationOrder: "OLDEST_DUE_FIRST",
        status: "PAID", cancelledAt: null, replacesLevyPaymentId: null,
      },
    });
    // ... and the Cash & Bank movement D writes with it (E-2's CASH tie reads it).
    await db.$transaction((tx) =>
      postCashAndBank(tx, {
        companyId: ids.company,
        entries: planPaymentEntries({ accountId: ids.assocBank, amount: amountMinor / 100 }),
        referenceType: CASH_AND_BANK_REFERENCE.LEVY_PAYMENT,
        referenceId: row.id,
      }),
    );
    ids[key] = row.id;
    let applied = 0;
    for (const [i, [levyKey, minor]] of allocs.entries()) {
      await db.levyAllocation.create({ data: { companyId: ids.company, levyPaymentId: row.id, levyId: ids[levyKey], amountMinor: minor, sequence: i + 1 } });
      applied += minor;
    }
    const excess = amountMinor - applied;
    await db.$transaction((tx) =>
      postJournalEntry(tx, {
        companyId: ids.company,
        date: paidAt,
        source: { type: "ASSOC_LEVY_PAYMENT", id: row.id },
        memo: `Levy payment ${row.receiptNumber}`,
        lines: [
          { ledgerAccountId: accounts.bankAccountId!, debit: major(amountMinor), fundRef: accounts.fundRef },
          ...(applied ? [{ ledgerAccountId: accounts.leviesReceivableId, credit: major(applied), fundRef: accounts.fundRef }] : []),
          ...(excess ? [{ ledgerAccountId: accounts.ownerCreditId, credit: major(excess), fundRef: accounts.fundRef }] : []),
        ],
      }),
    );
  };

  /** D: earlier credit applied to a new levy, on the levy's date. */
  const applyCredit = async (paymentKey: string, levyKey: string, minor: number, sequence: number, on: Date) => {
    const a = await db.levyAllocation.create({ data: { companyId: ids.company, levyPaymentId: ids[paymentKey], levyId: ids[levyKey], amountMinor: minor, sequence } });
    await db.$transaction((tx) =>
      postJournalEntry(tx, {
        companyId: ids.company,
        date: on,
        source: { type: "ASSOC_CREDIT_APPLIED", id: a.id },
        memo: "Owner credit applied to a levy",
        lines: [
          { ledgerAccountId: accounts.ownerCreditId, debit: major(minor), fundRef: accounts.fundRef },
          { ledgerAccountId: accounts.leviesReceivableId, credit: major(minor), fundRef: accounts.fundRef },
        ],
      }),
    );
  };

  const recon = (m: number, last: number) =>
    runAssocReconciliation({ companyId: ids.company, associationId: ids.assoc, periodStart: d(m, 1), periodEnd: endOf(m, last) }, db);
  const alarms = () => db.postingFailure.findMany({ where: { companyId: ids.company, operation: "ASSOC_RECONCILIATION_MISMATCH" } });
  const totalsJson = async () => JSON.stringify([...(await getLedgerTotals(db, ids.company)).entries()].sort());

  beforeAll(async () => {
    const root = path.resolve(__dirname, "..", "..", "..");
    const drop = new PrismaClient({ datasourceUrl: dbUrl() });
    await drop.$runCommandRaw({ dropDatabase: 1 });
    await drop.$disconnect();
    const push = spawnSync(process.execPath, [require.resolve("prisma/build/index.js"), "db", "push", "--skip-generate", "--accept-data-loss"], {
      cwd: root,
      env: { ...process.env, DATABASE_URL: dbUrl() },
      encoding: "utf8",
      timeout: 300_000,
    });
    expect(push.status, push.stderr).toBe(0);
    db = new PrismaClient({ datasourceUrl: dbUrl() });

    const company = await db.company.create({
      data: { name: "Synthetic Co", businessType: "PROPERTY_MANAGEMENT", phone: "000", email: "synthetic@example.invalid", country: "SO", city: "X", currency: "USD", timezone: "UTC" },
    });
    ids.company = company.id;
    await db.booksSettings.create({ data: { companyId: company.id, booksStartDate: d(-1, 1) } });
    const companyBank = await db.account.create({ data: { companyId: company.id, name: "Company Bank" } });
    const assocBank = await db.account.create({ data: { companyId: company.id, name: "Waberi Towers Association Bank" } });
    ids.companyBank = companyBank.id;
    ids.assocBank = assocBank.id;
    // The chart seeds a Company-Book mirror for EVERY Cash & Bank Account, including the one the
    // association will bank into: ensureAssociationAccounts must move it, since it never posted.
    await ensureChartOfAccounts(db, company.id);
    // Company money before any association activity.
    await db.$transaction((tx) =>
      postJournalEntry(tx, {
        companyId: company.id,
        date: d(0, 2),
        source: { type: "MANUAL" },
        memo: "Capital",
        lines: [
          { cashAndBankAccountId: companyBank.id, debit: 5000 },
          { accountKey: "CAPITAL", credit: 5000 },
        ],
      }),
    );
    companyTotalsBefore = await totalsJson();

    const assoc = await db.association.create({ data: { companyId: company.id, name: "Waberi Towers", moneyAccountId: assocBank.id } });
    ids.assoc = assoc.id;
    for (const k of ["A", "B", "C"]) {
      ids[k] = (await db.person.create({ data: { companyId: company.id, origin: "RECORDED", name: `Owner ${k}` } })).id;
      ids[`unit${k}`] = "65" + "0".repeat(21) + k.charCodeAt(0).toString(16).slice(-1);
    }
    ids.run0 = "6500000000000000000000a0";
    ids.run1 = "6500000000000000000000a1";
    // brief 9 AS (re-check NEW-1): every Levy stands on an ISSUED LevyRun, so the runs the seed's
    // levies name must exist (1000.00 over 3 Levies each, nothing excluded), or RUN_TOTAL names them.
    for (const m of [0, 1]) {
      await db.levyRun.create({
        data: {
          id: ids[`run${m}`], companyId: company.id, associationId: assoc.id, budgetId: `6500000000000000000000b${m}`, periodStart: d(m, 1), periodEnd: new Date(Date.UTC(2025, m + 1, 0)),
          totalMinor: 100000, levyCount: 3, dueDate: d(m, 10), status: "ISSUED", plannedLevies: [], residualHistory: [], unitAllocations: [], exclusions: [], excludedMinor: 0,
        },
      });
    }
    accounts = await db.$transaction((tx) => associationAccounts(tx, { companyId: company.id, associationId: assoc.id }));

    // January: a 1000.00 budget over quotas 3333/3333/3334 bp.
    await levy("A1", "A", 0, 33333);
    await levy("B1", "B", 0, 33333);
    await levy("C1", "C", 0, 33334);
    await pay("PA1", "A", d(0, 15), 33333, [["A1", 33333]]); // paid in full
    await pay("PB1", "B", d(0, 20), 15000, [["B1", 15000]]); // part payment
    await pay("PC1", "C", d(0, 25), 40000, [["C1", 33334]]); // overpayment: 66.66 credit
    // February.
    await levy("A2", "A", 1, 33333);
    await levy("B2", "B", 1, 33333);
    await levy("C2", "C", 1, 33334);
    await applyCredit("PC1", "C2", 6666, 2, d(1, 1)); // C's credit on the new levy
    await pay("PB2", "B", d(1, 10), 30000, [["B1", 18333], ["B2", 11667]]); // across two periods, oldest first
  }, 600_000);

  afterAll(async () => {
    await db?.$runCommandRaw({ dropDatabase: 1 });
    await db?.$disconnect();
  });

  it("puts the association's accounts in its own Book, moving the never-used Company mirror of its bank", async () => {
    const book = `assoc:${ids.assoc}`;
    expect(accounts.bookRef).toBe(book);
    const las = await db.ledgerAccount.findMany({
      where: { id: { in: [accounts.leviesReceivableId, accounts.fundId, accounts.ownerCreditId, accounts.bankAccountId!] } },
      select: { kind: true, name: true, code: true, bookRef: true, cashAndBankAccountId: true },
    });
    expect(las.every((a) => a.bookRef === book && a.code === null)).toBe(true);
    expect(las.map((a) => `${a.kind} ${a.name}`).sort()).toEqual([
      "ASSET Cash & Bank",
      "ASSET Levies Receivable – Waberi Towers",
      "LIABILITY Association Fund – Waberi Towers",
      "LIABILITY Owner Credit – Waberi Towers",
    ]);
    expect((await db.account.findFirst({ where: { id: ids.assocBank }, select: { bookRef: true } }))?.bookRef).toBe(book);
    // Exactly one Ledger Account mirrors the association's bank: the moved one.
    expect(await db.ledgerAccount.count({ where: { cashAndBankAccountId: ids.assocBank } })).toBe(1);
    // Idempotent.
    const again = await db.$transaction((tx) => associationAccounts(tx, { companyId: ids.company, associationId: ids.assoc }));
    expect(again).toEqual(accounts);
  });

  it("leaves the Company's Book exactly as it was: same totals, no association account in it", async () => {
    expect(await totalsJson()).toBe(companyTotalsBefore);
    const companyIds = (await db.ledgerAccount.findMany({ where: { companyId: ids.company, ...COMPANY_BOOK }, select: { id: true } })).map((a) => a.id);
    for (const id of [accounts.leviesReceivableId, accounts.fundId, accounts.ownerCreditId, accounts.bankAccountId]) expect(companyIds).not.toContain(id);
    // Every association entry and line carries the Book; the Company's never do.
    expect(await db.journalLine.count({ where: { companyId: ids.company, bookRef: `assoc:${ids.assoc}` } })).toBe(23); // 6 levies x 2, payments 2+2+3+2, one credit applied x 2
    expect(await db.journalLine.count({ where: { companyId: ids.company, ...COMPANY_BOOK } })).toBe(2);
    // Re-seeding the chart does not create a second, Company-Book mirror of the association's bank.
    await ensureChartOfAccounts(db, ids.company);
    expect(await db.ledgerAccount.count({ where: { cashAndBankAccountId: ids.assocBank } })).toBe(1);
  });

  it("refuses an entry that mixes the association's Book with the Company's", async () => {
    await expect(
      db.$transaction((tx) =>
        postJournalEntry(tx, {
          companyId: ids.company,
          date: d(1, 5),
          source: { type: "TEST_MIXED", id: "6500000000000000000000ff" },
          memo: "would move association money into Company capital",
          lines: [
            { ledgerAccountId: accounts.bankAccountId!, debit: 1 },
            { accountKey: "CAPITAL", credit: 1 },
          ],
        }),
      ),
    ).rejects.toThrow(/two Books/);
  });

  it("refuses a bank that already holds Company money (never a silent fallback to the Company's Book)", async () => {
    const other = await db.association.create({ data: { companyId: ids.company, name: "Other", moneyAccountId: ids.companyBank } });
    await expect(db.$transaction((tx) => associationAccounts(tx, { companyId: ids.company, associationId: other.id }))).rejects.toThrow(/already holds Company money/);
    await db.association.update({ where: { id: other.id }, data: { isDeleted: true } });
  });

  it("January balances after a levy run, a full payment, a part payment and an overpayment", async () => {
    const { result, row } = await recon(0, 31);
    expect(result).toMatchObject({
      status: "MATCHED",
      bankMinor: 88333, // 333.33 + 150.00 + 400.00
      fundMinor: 100000,
      arrearsMinor: 18333, // B owes 183.33
      ownerCreditMinor: 6666, // C's overpayment, a liability
      ownersMinor: 11667,
      booksReceivableMinor: 18333,
      booksOwnerCreditMinor: 6666,
      bookNetMinor: 0,
      differenceMinor: 0,
    });
    expect(row).toMatchObject({ status: "MATCHED", bookRef: `assoc:${ids.assoc}`, mismatches: [] });
  });

  it("February balances after the credit is applied and a part payment spans two periods", async () => {
    const { result } = await recon(1, 28);
    expect(result).toMatchObject({
      status: "MATCHED",
      bankMinor: 118333,
      fundMinor: 200000,
      arrearsMinor: 81667, // A 333.33, B 216.66, C 266.68
      ownerCreditMinor: 0,
      ownersMinor: 81667,
      differenceMinor: 0,
    });
    expect(await alarms()).toHaveLength(0);
  });

  it("owner statements: lines, running balance, the allocation order, arrears and credit", async () => {
    const stmt = (k: string, m: number, last: number) =>
      getAssocOwnerStatement({ companyId: ids.company, associationId: ids.assoc, personId: ids[k], from: d(m, 1), to: endOf(m, last), now: d(2, 1) }, db);

    const cJan = await stmt("C", 0, 31);
    expect(cJan.lines.map((l) => [l.kind, l.debitMinor, l.creditMinor, l.balanceMinor])).toEqual([
      ["LEVY", 33334, 0, 33334],
      ["PAYMENT", 0, 40000, -6666],
    ]);
    expect(cJan.lines[1]).toMatchObject({ unappliedMinor: 6666, allocations: [{ sequence: 1, levyNumber: "ASSOC-LV-2025-C1", amountMinor: 33334 }] });
    expect(cJan).toMatchObject({ openingBalanceMinor: 0, closingBalanceMinor: -6666, creditMinor: 6666, ties: true, currency: "USD" });
    expect(cJan.arrears.totalMinor).toBe(0);

    const cFeb = await stmt("C", 1, 28);
    expect(cFeb.lines.map((l) => [l.kind, l.debitMinor, l.creditMinor, l.balanceMinor])).toEqual([
      ["LEVY", 33334, 0, 26668],
      ["CREDIT_APPLIED", 0, 0, 26668],
    ]);
    expect(cFeb.lines[1].allocations).toEqual([expect.objectContaining({ sequence: 2, levyNumber: "ASSOC-LV-2025-C2", amountMinor: 6666 })]);
    expect(cFeb).toMatchObject({ openingBalanceMinor: -6666, closingBalanceMinor: 26668, creditMinor: 0, ties: true });

    const bFeb = await stmt("B", 1, 28);
    expect(bFeb.openingBalanceMinor).toBe(18333);
    expect(bFeb.lines.map((l) => l.balanceMinor)).toEqual([51666, 21666]);
    // Oldest first, and visible: January's remainder before February's levy.
    expect(bFeb.lines[1].allocations!.map((a) => [a.sequence, a.levyNumber, a.amountMinor])).toEqual([
      [1, "ASSOC-LV-2025-B1", 18333],
      [2, "ASSOC-LV-2025-B2", 11667],
    ]);
    expect(bFeb.arrears).toMatchObject({ totalMinor: 21666, levies: [{ levyNumber: "ASSOC-LV-2025-B2", outstandingMinor: 21666 }] });
  });

  it("statement totals tie to the ledger: closings sum to receivable less owner credit; levies to the fund's credits", async () => {
    for (const [m, last] of [[0, 31], [1, 28]] as const) {
      const from = d(m, 1);
      const to = endOf(m, last);
      const stmts = await Promise.all(["A", "B", "C"].map((k) => getAssocOwnerStatement({ companyId: ids.company, associationId: ids.assoc, personId: ids[k], from, to }, db)));
      const lines = await db.journalLine.findMany({ where: { companyId: ids.company, bookRef: `assoc:${ids.assoc}`, date: { lte: to } } });
      const net = (id: string, f?: Date) => lines.filter((l) => l.ledgerAccountId === id && (!f || l.date >= f)).reduce((s, l) => s + toCents(l.debit) - toCents(l.credit), 0);
      expect(stmts.reduce((s, x) => s + x.closingBalanceMinor, 0)).toBe(net(accounts.leviesReceivableId) + net(accounts.ownerCreditId));
      expect(stmts.reduce((s, x) => s + x.totalLeviedMinor, 0)).toBe(-net(accounts.fundId, from));
      expect(stmts.reduce((s, x) => s + x.totalPaidMinor, 0)).toBe(net(accounts.bankAccountId!, from));
      expect(stmts.every((x) => x.ties)).toBe(true);
    }
  });

  it.each([
    // brief 9 AS (A2 E-3, E-2): the ties added in brief 9 catch these too, each naming its own term.
    ["a levy document one cent high", ["THREE_WAY", "RECEIVABLE", "FUND_LEVIED", "RUN_TOTAL"]], // re-check NEW-1/E-3: its run no longer adds up either
    ["the bank line of a payment one cent high", ["THREE_WAY", "BOOK_BALANCE", "BANK_RECEIVED", "CASH"]],
    ["an allocation one cent short", ["RECEIVABLE", "OWNER_CREDIT"]], // arrears and credit both move a cent, so bank = fund - owners still holds
  ] as const)("an injected one-cent error (%s) is caught, recorded and alarmed; undone, it matches again", async (what, checks) => {
    const before = (await alarms()).length;
    const bankLine = await db.journalLine.findFirstOrThrow({ where: { ledgerAccountId: accounts.bankAccountId!, debit: 300 } });
    const alloc = await db.levyAllocation.findFirstOrThrow({ where: { levyId: ids.B2 } });
    const inject = {
      "a levy document one cent high": [() => db.levy.update({ where: { id: ids.A2 }, data: { amountMinor: 33334 } }), () => db.levy.update({ where: { id: ids.A2 }, data: { amountMinor: 33333 } })],
      "the bank line of a payment one cent high": [() => db.journalLine.update({ where: { id: bankLine.id }, data: { debit: 300.01 } }), () => db.journalLine.update({ where: { id: bankLine.id }, data: { debit: 300 } })],
      "an allocation one cent short": [() => db.levyAllocation.update({ where: { id: alloc.id }, data: { amountMinor: 11666 } }), () => db.levyAllocation.update({ where: { id: alloc.id }, data: { amountMinor: 11667 } })],
    }[what];
    h.errors.length = 0;
    await inject[0]();
    try {
      const { result, row } = await recon(1, 28);
      expect(result.status).toBe("MISMATCH");
      expect(result.failed).toEqual(checks);
      expect(row.mismatches.join(" ")).toContain("0.01");
      const after = await alarms();
      expect(after).toHaveLength(before + 1);
      expect(after.at(-1)).toMatchObject({ sourceType: "ASSOC_RECONCILIATION", sourceId: row.id, errorName: "AssocReconciliationMismatch" });
      expect(h.errors.some((e) => e.includes("[BOOKS_POSTING_FAILED]") && e.includes("ASSOC_RECONCILIATION_MISMATCH") && e.includes(row.id))).toBe(true);
    } finally {
      await inject[1]();
    }
    expect((await recon(1, 28)).result.status).toBe("MATCHED");
    expect(await alarms()).toHaveLength(before + 1);
  });
});
