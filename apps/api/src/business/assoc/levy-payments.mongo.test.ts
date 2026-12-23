import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { BSON, MongoClient } from "mongodb";

/**
 * Brief 8 D on a REAL local mongod (synthetic data only): levy payments through
 * Prisma with real MongoDB transactions and write conflicts. Runs only when
 * TIER2_INDEX_TEST_URL is set, and only against 127.0.0.1 (the switch of the
 * other *.mongo.test.ts files), e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27143/?replicaSet=rs0&directConnection=true npx vitest run src/business/assoc/levy-payments.mongo.test.ts
 * It uses its own database (b8d_levy_payments_test), dropped before each case.
 */
const h = vi.hoisted(() => {
  const URL = process.env.TIER2_INDEX_TEST_URL;
  const DB = "b8d_levy_payments_test";
  return {
    URL,
    DB,
    local: !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL),
    dbUrl: URL ? URL.replace(/\/(\?|$)/, `/${DB}$1`) : "",
    client: null as unknown as import("@prisma/client").PrismaClient,
  };
});
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  h.client = new PrismaClient({ datasourceUrl: h.dbUrl || "mongodb://127.0.0.1:1/unused" });
  return { default: h.client };
});

import type { Prisma } from "@prisma/client";
import { ensureChartOfAccounts, getLedgerTotals, postJournalEntry } from "@/services/books/books.service";
import { ensureAssociationAccounts } from "@/services/books/association-accounts";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { correctLevyPaymentNow, listLevyPayments, recordLevyPaymentNow } from "./levy-payments.service";
import { levyArrears } from "./levy-arrears.service";

const oid = () => new BSON.ObjectId().toHexString();
const day = (s: string) => new Date(`${s}T00:00:00Z`);

describe.skipIf(!h.local)("levy payments on a real mongod", () => {
  let mongo: MongoClient;
  // The shared machine is loaded: give each interactive transaction more than Prisma's default 5 s.
  const runner = { $transaction: <T>(work: (t: Prisma.TransactionClient) => Promise<T>) => h.client.$transaction(work, { timeout: 60_000, maxWait: 30_000 }) };
  const tx = <T>(work: (t: Prisma.TransactionClient) => Promise<T>) => withCashAndBankTransaction(work, { client: runner });
  let ids: { company: string; assoc: string; owner: string; bank: string; levies: string[]; lr: string };

  beforeAll(async () => {
    mongo = new MongoClient(h.URL!);
    await mongo.connect();
  });
  afterAll(async () => {
    await mongo?.db(h.DB).dropDatabase();
    await mongo?.close();
    await h.client?.$disconnect();
  }, 60_000);
  beforeEach(async () => {
    await mongo.db(h.DB).dropDatabase();
    const db = h.client;
    const company = oid();
    const bank = oid();
    const assoc = oid();
    const owner = oid();
    await db.account.create({ data: { id: bank, companyId: company, name: "Association bank", balance: 0 } });
    await db.booksSettings.create({ data: { companyId: company, booksStartDate: day("2026-01-01") } });
    await ensureChartOfAccounts(db as unknown as Prisma.TransactionClient, company);
    await db.association.create({ data: { id: assoc, companyId: company, name: "Hodan Residences", periodApportionment: "WHOLE_PERIOD", moneyAccountId: bank } });
    await db.person.create({ data: { id: owner, companyId: company, origin: "RECORDED", name: "Faadumo Ali" } });
    const accounts = await tx((t) => ensureAssociationAccounts(t, { companyId: company, associationId: assoc }));
    const levies: string[] = [];
    for (const [n, due, period] of [["LEV-01", "2026-01-05", "2026-01-01"], ["LEV-02", "2026-02-05", "2026-02-01"], ["LEV-03", "2026-03-05", "2026-03-01"]]) {
      const levy = await db.levy.create({
        data: { companyId: company, associationId: assoc, levyRunId: oid(), unitId: oid(), personId: owner, levyNumber: n, amountMinor: 10000, residualMinor: 0, dueDate: day(due), periodStart: day(period),
          // brief 9 AS (A2 E-7): the fields C's schema requires, which this seed predated.
          periodEnd: new Date(Date.UTC(day(period).getUTCFullYear(), day(period).getUTCMonth() + 1, 0)), basisPoints: 10_000, ownerWeight: 10_000 },
      });
      levies.push(levy.id);
      await tx((t) =>
        postJournalEntry(t, {
          companyId: company,
          date: levy.periodStart,
          source: { type: "LEVY", id: levy.id },
          memo: `Levy ${n}`,
          lines: [{ ledgerAccountId: accounts.leviesReceivableId, debit: 100, fundRef: accounts.fundRef }, { ledgerAccountId: accounts.fundId, credit: 100, fundRef: accounts.fundRef }],
        }),
      );
    }
    ids = { company, assoc, owner, bank, levies, lr: accounts.leviesReceivableId };
  }, 180_000);

  const pay = (amountMinor: number) =>
    recordLevyPaymentNow({ companyId: ids.company, associationId: ids.assoc, personId: ids.owner, amountMinor, paidAt: day("2026-03-20") }, { client: runner });
  const balanced = async () => {
    let dr = 0;
    let cr = 0;
    for (const t of (await getLedgerTotals(h.client as unknown as Prisma.TransactionClient, ids.company)).values()) {
      dr += Math.round(t.debit * 100);
      cr += Math.round(t.credit * 100);
    }
    expect(dr).toBe(cr);
  };

  it("a part payment across three periods, then a correction, with real transactions", async () => {
    const first = await pay(25050);
    expect(first.allocations.map((a) => [a.levyId, a.amountMinor, a.sequence])).toEqual([
      [ids.levies[0], 10000, 1],
      [ids.levies[1], 10000, 2],
      [ids.levies[2], 5050, 3],
    ]);
    expect(first.payment.receiptNumber).toMatch(/^LRC-\d{4}-00001$/);
    expect((await h.client.account.findFirst({ where: { id: ids.bank } }))!.balance).toBe(250.5);
    await balanced();

    const out = await correctLevyPaymentNow({
      companyId: ids.company,
      associationId: ids.assoc,
      levyPaymentId: first.payment.id,
      reason: "Wrong amount",
      replacement: { amountMinor: 30000, paidAt: day("2026-03-20") },
    }, { client: runner });
    expect(out.replacement!.fit).toBe("EXACT");
    expect(out.replacement!.payment.receiptNumber).toMatch(/^LRC-\d{4}-00002$/);
    expect((await h.client.account.findFirst({ where: { id: ids.bank } }))!.balance).toBe(300);
    expect(await h.client.levyPayment.count({ where: { companyId: ids.company } })).toBe(2);
    expect(await h.client.levyAllocation.count({ where: { companyId: ids.company } })).toBe(6);
    // brief 9 AS (A2 E-7): the association's Book, as the FakePrisma copy of this test already reads it (9fad621).
    const lr = (await getLedgerTotals(h.client as unknown as Prisma.TransactionClient, ids.company, { bookRef: `assoc:${ids.assoc}` })).get(ids.lr)!;
    expect(Math.round(lr.debit * 100) - Math.round(lr.credit * 100)).toBe(0);
    await balanced();

    const listed = await listLevyPayments(h.client as unknown as Prisma.TransactionClient, { companyId: ids.company, associationId: ids.assoc });
    expect(listed.map((p) => p.status).sort()).toEqual(["CANCELLED", "PAID"]);
    const arrears = await levyArrears(h.client as unknown as Prisma.TransactionClient, { companyId: ids.company, associationId: ids.assoc, asOf: day("2026-04-01") });
    expect(arrears.totals.total).toBe(0);
  }, 180_000);

  it("two concurrent payments for the last 100.00: MongoDB's write conflict lets exactly one take it", async () => {
    await pay(20000);
    const results = await Promise.allSettled([pay(10000), pay(10000)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason.message).toMatch(/exceeds what the levies still owe \(0\.00\)/);
    const onMarch = await h.client.levyAllocation.findMany({ where: { levyId: ids.levies[2] } });
    expect(onMarch.reduce((s, a) => s + a.amountMinor, 0)).toBe(10000);
    await balanced();
  }, 180_000);
});
