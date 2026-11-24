import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { BSON, MongoClient, type Db } from "mongodb";
import type { PrismaClient } from "@prisma/client";
import type { TransactionRunner } from "@/services/financial/cash-and-bank-posting.service";

/**
 * Brief 11 S11, ledger review D2 (R7-AS-6), against a REAL local mongod with synthetic data only.
 *
 * A budget cancellation deletes the budget's AssocBudgetMonth claim rows in its own transaction; a
 * levy run writes its id onto those same rows in its claiming transaction. Two transactions that
 * write the same documents cannot both commit on MongoDB: the second writer gets a write conflict,
 * withCashAndBankTransaction re-runs it, and the re-run sees the other's record and refuses. The
 * FakePrisma tests in b11-r7.test.ts show the same two interleavings on the in-memory client; this
 * file shows MongoDB itself does it, holding one real transaction open past its last write while
 * the other one runs.
 *
 * Runs only when TIER2_INDEX_TEST_URL is set, and only against 127.0.0.1 (the switch the other
 * *.mongo.test.ts use). It uses its own database, dropped before each case and at the end. The app's
 * Prisma client is pointed at it before the service is first imported.
 */
const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "b11_s11_cancel_race_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);

const oid = (n: number) => new BSON.ObjectId(n.toString(16).padStart(24, "0"));
const C = oid(0xc2);
const A = oid(0xa2);
const STAFF = oid(0x5a).toHexString();
const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
const REASON = "Keyed to March; the committee approved this budget for April";
const TX = { maxWait: 60_000, timeout: 60_000 };

type Service = typeof import("./levy-run.service");

describe.skipIf(!local)("ledger D2 on a real mongod: a cancellation and a levy run of one budget cannot both commit", { timeout: 120_000 }, () => {
  let client: MongoClient;
  let db: Db;
  let svc: Service;
  let prisma: PrismaClient;

  /** The unique indexes the services rely on, as `prisma db push` would create them (the current schema: no unique period on budgets). */
  async function indexes() {
    await db.collection("assoc_levy_runs").createIndex({ associationId: 1, periodStart: 1 }, { unique: true });
    await db.collection("assoc_levies").createIndex({ associationId: 1, levyNumber: 1 }, { unique: true });
    await db.collection("assoc_levies").createIndex({ levyRunId: 1, unitId: 1, personId: 1 }, { unique: true });
    await db.collection("JournalEntry").createIndex({ postingKey: 1 }, { unique: true });
    await db.collection("LedgerAccount").createIndex({ uniqueKey: 1 }, { unique: true });
    await db.collection("DocumentNumberCounter").createIndex({ companyId: 1, kind: 1, period: 1 }, { unique: true });
    await db.collection("assoc_budget_months").createIndex({ associationId: 1, month: 1 }, { unique: true });
    await db.collection("assoc_levy_exclusions").createIndex({ associationId: 1, periodStart: 1, unitId: 1 }, { unique: true });
    await db.collection("assoc_budget_cancellations").createIndex({ budgetId: 1 }, { unique: true });
  }

  /** Two Units at 5000 bp, one Owner each. */
  async function seed() {
    await db.collection("assoc_associations").insertOne({ _id: A, companyId: C, name: "Invented Owners (race)", periodApportionment: "WHOLE_PERIOD", isDeleted: false });
    const units = [oid(0x1101), oid(0x1102)];
    await db.collection("assoc_units").insertMany(units.map((unitId) => ({ companyId: C, associationId: A, unitId, effectiveFrom: day(2025, 1, 1), effectiveTo: null })));
    await db.collection("assoc_quotas").insertMany(units.map((unitId) => ({ companyId: C, associationId: A, unitId, basisPoints: 5000, effectiveFrom: day(2025, 1, 1), effectiveTo: null })));
    await db.collection("Ownership").insertMany(
      units.map((unitId, i) => ({
        companyId: C, unitId, ownerId: oid(0x9000), personId: oid(0x2100 + i), ownerShare: 10_000, startDate: day(2024, 1, 1), endDate: null,
        occupancyType: "VACANT", isActive: true, isDeleted: false, createdAt: day(2024, 1, 1), updatedAt: day(2024, 1, 1),
      })),
    );
    await db.collection("BooksSettings").insertOne({
      companyId: C, booksStartDate: day(2026, 1, 1), chartVersion: 0, lastManualJournalNumber: 0, utilitySupplierVersion: 0,
      createdAt: day(2025, 12, 1), updatedAt: day(2025, 12, 1),
    });
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = URL!.replace(/\/(\?|$)/, `/${DB}$1`);
    client = new MongoClient(URL!);
    await client.connect();
    db = client.db(DB);
    svc = await import("./levy-run.service");
    prisma = (await import("@/lib/prisma")).default as unknown as PrismaClient;
  }, 60_000);
  afterAll(async () => {
    await prisma?.$disconnect();
    await db?.dropDatabase();
    await client?.close();
  }, 60_000);
  beforeEach(async () => {
    await db.dropDatabase();
    await indexes();
    await seed();
  }, 60_000);

  const ids = { companyId: C.toHexString(), associationId: A.toHexString() };
  const budget = (totalMinor: number) => svc.createAssocBudget({ ...ids, periodStart: day(2026, 3, 1), totalMinor, createdById: STAFF });
  const run = (client?: TransactionRunner) => svc.runLevyRun({ ...ids, periodStart: day(2026, 3, 1), createdById: STAFF }, client ? { client } : {});
  const cancel = (budgetId: string, client?: TransactionRunner) => svc.cancelAssocBudget({ ...ids, budgetId, reason: REASON, cancelledById: STAFF }, client ? { client } : {});
  const months = () => db.collection("assoc_budget_months").find({}, { projection: { _id: 0, month: 1, budgetId: 1, levyRunId: 1 } }).sort({ month: 1 }).toArray();
  const count = (c: string) => db.collection(c).countDocuments();

  /**
   * A runner whose FIRST transaction is held open after its last write, before it commits, until
   * `release` is called; `held` resolves once it is there. Later transactions pass straight through.
   */
  function heldRunner() {
    let release!: () => void;
    let reached!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const held = new Promise<void>((resolve, reject) => {
      reached = resolve;
      setTimeout(() => reject(new Error("the first transaction was never reached")), 20_000);
    });
    let first = true;
    const client: TransactionRunner = {
      $transaction: (work) =>
        prisma.$transaction(async (tx) => {
          const out = await work(tx);
          if (first) {
            first = false;
            reached();
            await gate;
          }
          return out;
        }, TX),
    };
    return { client, held, release };
  }

  /**
   * The other side: its first transaction attempt takes its snapshot (a first read inside the
   * transaction) and only THEN releases the held one, so the held side's writes land after this
   * snapshot and this side's write to the same documents must hit MongoDB's write conflict
   * (Prisma P2034). Every later attempt (withCashAndBankTransaction's re-run) first waits for the
   * held side to settle, so the re-run reads what it committed. The first attempt can therefore
   * never succeed, and the number of attempts is exactly 2.
   */
  function attemptingRunner(release: () => void, settled: Promise<unknown>) {
    let attempts = 0;
    const client: TransactionRunner = {
      $transaction: async (work) => {
        attempts++;
        const first = attempts === 1;
        if (!first) await settled;
        return prisma.$transaction(async (tx) => {
          if (first) {
            await tx.assocBudgetMonth.count(); // the snapshot
            release();
          }
          return work(tx);
        }, TX);
      },
    };
    return { client, attempts: () => attempts };
  }

  it("the cancellation holds its transaction open (months deleted, uncommitted) while the run claims: the cancellation commits, the run refuses and posts nothing", async () => {
    const b = await budget(100_000);
    const held = heldRunner();
    const cancelling = cancel(b.id, held.client);
    const settled = cancelling.then(() => undefined, () => undefined);
    await held.held;
    const other = attemptingRunner(held.release, settled);
    await expect(run(other.client)).rejects.toThrow(/cancelled/);
    await cancelling;
    // 2 attempts: the run's first claim hit MongoDB's write conflict on the deleted months and was
    // re-run; the re-run's in-transaction re-check then read the committed cancellation.
    console.log(`D2 race (cancellation held): the run's claim took ${other.attempts()} attempt(s)`);
    expect(other.attempts()).toBe(2);
    expect(await count("assoc_budget_cancellations")).toBe(1);
    expect(await count("assoc_levy_runs")).toBe(0);
    expect(await count("assoc_levies")).toBe(0);
    expect(await count("JournalEntry")).toBe(0);
    expect(await months()).toEqual([]);
    // The replacement budget's run is its own.
    const b2 = await budget(120_000);
    const again = await run();
    expect(again.status).toBe("CREATED");
    expect(again.run.budgetId).toBe(b2.id);
    expect(again.levies.reduce((s, l) => s + l.amountMinor, 0)).toBe(120_000);
    expect((await months()).map((m) => [m.month, String(m.budgetId), String(m.levyRunId)])).toEqual([["2026-03", b2.id, again.run.id]]);
  });

  it("the run holds its claiming transaction open (LevyRun inserted, months written, uncommitted) while the budget is cancelled: the run commits, the cancellation is refused", async () => {
    const b = await budget(100_000);
    const held = heldRunner();
    const running = run(held.client);
    const settled = running.then(() => undefined, () => undefined);
    await held.held;
    const other = attemptingRunner(held.release, settled);
    await expect(cancel(b.id, other.client)).rejects.toThrow(/Levies were issued against this budget/);
    // 2 attempts: the cancellation's deleteMany hit the write conflict on the months the run had
    // written; the re-run's `refuse` then found the committed LevyRun.
    console.log(`D2 race (run held): the cancellation took ${other.attempts()} attempt(s)`);
    expect(other.attempts()).toBe(2);
    const out = await running;
    expect(out.status).toBe("CREATED");
    expect(out.run.status).toBe("ISSUED");
    expect(out.levies).toHaveLength(2);
    expect(out.levies.reduce((s, l) => s + l.amountMinor, 0)).toBe(100_000);
    expect(await count("assoc_budget_cancellations")).toBe(0);
    expect(await count("assoc_levy_runs")).toBe(1);
    expect((await months()).map((m) => [m.month, String(m.budgetId), String(m.levyRunId)])).toEqual([["2026-03", b.id, out.run.id]]);
  });
});
