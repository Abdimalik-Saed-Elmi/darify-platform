import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { BSON, MongoClient, type Db } from "mongodb";

/**
 * Brief 8 section C: the levy run and its postings against a REAL local mongod
 * (real transactions, real unique indexes, the real Prisma client), with
 * synthetic data only. Runs only when TIER2_INDEX_TEST_URL is set, and only
 * against 127.0.0.1 (the same switch as the other *.mongo.test.ts), e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27142/?replicaSet=rs0&directConnection=true npx vitest run src/business/assoc/levy-run.mongo.test.ts
 * It uses its own database (b8c_levy_run_test), dropped before each case. The
 * app's Prisma client is pointed at it before the service is first imported.
 */
const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "b8c_levy_run_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);

const oid = (n: number) => new BSON.ObjectId(n.toString(16).padStart(24, "0"));
const C = oid(0xc1);
const A = oid(0xa1);
// brief 9 AS (A1 C-8): levy periods are UTC days.
const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
const cents = (n: unknown) => Math.round((n as number) * 100);

type Service = typeof import("./levy-run.service");

describe.skipIf(!local)("the levy run on a real mongod", () => {
  let client: MongoClient;
  let db: Db;
  let svc: Service;
  let prisma: { $disconnect(): Promise<void> };

  /** The unique indexes the run relies on, as `prisma db push` would create them. */
  async function indexes() {
    await db.collection("assoc_levy_runs").createIndex({ associationId: 1, periodStart: 1 }, { unique: true });
    await db.collection("assoc_budgets").createIndex({ associationId: 1, periodStart: 1 }, { unique: true });
    await db.collection("assoc_levies").createIndex({ associationId: 1, levyNumber: 1 }, { unique: true });
    await db.collection("assoc_levies").createIndex({ levyRunId: 1, unitId: 1, personId: 1 }, { unique: true });
    await db.collection("JournalEntry").createIndex({ postingKey: 1 }, { unique: true });
    await db.collection("LedgerAccount").createIndex({ uniqueKey: 1 }, { unique: true });
    await db.collection("DocumentNumberCounter").createIndex({ companyId: 1, kind: 1, period: 1 }, { unique: true });
    // brief 9 AS
    await db.collection("assoc_budget_months").createIndex({ associationId: 1, month: 1 }, { unique: true });
    await db.collection("assoc_levy_exclusions").createIndex({ associationId: 1, periodStart: 1, unitId: 1 }, { unique: true });
  }

  /** 40 Units at 250 bp, each with one Owner; Unit 40 jointly owned by three equal Owners. */
  async function seed(opts: { mode?: "WHOLE_PERIOD" | "PRO_RATA" } = {}) {
    await db.collection("assoc_associations").insertOne({ _id: A, companyId: C, name: "Hodan Towers Owners", periodApportionment: opts.mode ?? "WHOLE_PERIOD", isDeleted: false });
    const units = Array.from({ length: 40 }, (_, i) => oid(0x1000 + i));
    await db.collection("assoc_units").insertMany(units.map((unitId) => ({ companyId: C, associationId: A, unitId, effectiveFrom: day(2025, 1, 1), effectiveTo: null })));
    await db.collection("assoc_quotas").insertMany(units.map((unitId) => ({ companyId: C, associationId: A, unitId, basisPoints: 250, effectiveFrom: day(2025, 1, 1), effectiveTo: null })));
    const ownership = (unitId: BSON.ObjectId, personId: BSON.ObjectId, ownerShare: number) => ({
      companyId: C, unitId, ownerId: oid(0x9000), personId, ownerShare, startDate: day(2024, 1, 1), endDate: null,
      occupancyType: "VACANT", isActive: true, isDeleted: false, createdAt: day(2024, 1, 1), updatedAt: day(2024, 1, 1),
    });
    await db.collection("Ownership").insertMany([
      ...units.slice(0, 39).map((u, i) => ownership(u, oid(0x2000 + i), 10_000)),
      ownership(units[39], oid(0x3001), 3333),
      ownership(units[39], oid(0x3002), 3333),
      ownership(units[39], oid(0x3003), 3334),
    ]);
    // Prisma on MongoDB: an open end is often never written, not null. Exercise both.
    await db.collection("assoc_units").updateMany({}, { $unset: { effectiveTo: "" } });
    await db.collection("Ownership").updateOne({ unitId: units[0] }, { $unset: { endDate: "" } });
    await db.collection("BooksSettings").insertOne({
      companyId: C, booksStartDate: day(2026, 1, 1), chartVersion: 0, lastManualJournalNumber: 0, utilitySupplierVersion: 0,
      createdAt: day(2025, 12, 1), updatedAt: day(2025, 12, 1),
    });
    return units;
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = URL!.replace(/\/(\?|$)/, `/${DB}$1`);
    client = new MongoClient(URL!);
    await client.connect();
    db = client.db(DB);
    svc = await import("./levy-run.service");
    prisma = (await import("@/lib/prisma")).default as unknown as { $disconnect(): Promise<void> };
  }, 60_000);
  afterAll(async () => {
    await prisma?.$disconnect();
    await db?.dropDatabase();
    await client?.close();
  }, 60_000);
  beforeEach(async () => {
    await db.dropDatabase();
    await indexes();
  }, 60_000);

  const allLines = () => db.collection("JournalLine").find({}).toArray();
  const allEntries = () => db.collection("JournalEntry").find({}).toArray();
  const run = (m: number) => svc.runLevyRun({ companyId: C.toHexString(), associationId: A.toHexString(), periodStart: day(2026, m, 1) });
  const budget = (m: number, totalMinor: number) =>
    svc.createAssocBudget({ companyId: C.toHexString(), associationId: A.toHexString(), periodStart: day(2026, m, 1), totalMinor });

  it("12 periods of 40 Units: exact every period, every entry balances, residuals spread; a re-run writes nothing", async () => {
    await seed();
    const residualsByUnit = new Map<string, number>();
    for (let m = 1; m <= 12; m++) {
      const total = 1_234_567 + m; // never a multiple of 40
      await budget(m, total);
      const out = await run(m);
      expect(out.status).toBe("CREATED");
      expect(out.levies).toHaveLength(42);
      expect(out.levies.reduce((s, l) => s + l.amountMinor, 0)).toBe(total);
      for (const u of out.run.unitAllocations as { unitId: string; residualMinor: number }[]) {
        residualsByUnit.set(u.unitId, (residualsByUnit.get(u.unitId) ?? 0) + u.residualMinor);
      }
    }
    // Stage-1 cents: Σ (1_234_567 + m) mod 40 over m = 1..12 = 8+9+…+19 = 162; 40 Units take 4 or 5 each.
    const counts = [...residualsByUnit.values()];
    expect(counts.reduce((s, n) => s + n, 0)).toBe(162);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);

    // Every posting: two lines, Dr = Cr, and the year's debits = credits = Σ budgets.
    const entries = await allEntries();
    expect(entries).toHaveLength(42 * 12);
    const lines = await allLines();
    for (const e of entries) {
      const ls = lines.filter((l) => String(l.journalEntryId) === String(e._id));
      expect(ls).toHaveLength(2);
      expect(cents(ls[0].debit)).toBe(cents(ls[1].credit));
      expect(cents(ls[0].credit) + cents(ls[1].debit)).toBe(0);
      expect(e.sourceType).toBe("ASSOC_LEVY");
      expect(e.bookRef).toBe(`assoc:${A.toHexString()}`);
    }
    const budgets = Array.from({ length: 12 }, (_, i) => 1_234_567 + i + 1).reduce((s, n) => s + n, 0);
    expect(lines.reduce((s, l) => s + cents(l.debit), 0)).toBe(budgets);
    expect(lines.reduce((s, l) => s + cents(l.credit), 0)).toBe(budgets);
    const kinds = await db.collection("LedgerAccount").distinct("kind", { _id: { $in: [...new Set(lines.map((l) => l.ledgerAccountId))] } });
    expect(kinds.sort()).toEqual(["ASSET", "LIABILITY"]);

    // Numbers: one gapless LEVY sequence for the year.
    const numbers = (await db.collection("assoc_levies").find({}).sort({ levyNumber: 1 }).toArray()).map((l) => l.levyNumber);
    expect(numbers[0]).toBe("LVY-2026-00001");
    expect(numbers.at(-1)).toBe(`LVY-2026-${String(42 * 12).padStart(5, "0")}`);

    // A second run of any period: EXISTS, and not one document changes.
    const snapshot = async () => {
      const out: Record<string, unknown> = {};
      for (const c of (await db.listCollections().toArray()).map((x) => x.name).sort()) {
        out[c] = await db.collection(c).find({}).sort({ _id: 1 }).toArray();
      }
      return JSON.stringify(out);
    };
    const before = await snapshot();
    const again = await run(6);
    expect(again.status).toBe("EXISTS");
    expect(await snapshot()).toBe(before);
  }, 300_000);

  it("the jointly owned Unit's three equal-ish Owners: their Levies sum to the Unit's share exactly", async () => {
    const units = await seed();
    await budget(3, 1_000_001);
    const out = await run(3);
    const unit40 = out.levies.filter((l) => l.unitId === units[39].toHexString());
    const share = (out.run.unitAllocations as { unitId: string; amountMinor: number }[]).find((u) => u.unitId === units[39].toHexString())!;
    expect(unit40).toHaveLength(3);
    expect(unit40.reduce((s, l) => s + l.amountMinor, 0)).toBe(share.amountMinor);
  }, 120_000);

  it("two runs at once: one CREATED, the other EXISTS or RESUMED alongside it; one set of Levies (the unique indexes decide)", async () => {
    await seed();
    await budget(3, 99_999);
    const [a, b] = await Promise.all([run(3), run(3)]);
    const statuses = [a.status, b.status].sort();
    expect(statuses[0]).toBe("CREATED");
    expect(["EXISTS", "RESUMED", "IN_PROGRESS"]).toContain(statuses[1]); // brief 9 AS (C-9)
    expect((await db.collection("assoc_levies").find({}).toArray()).reduce((s, l) => s + l.amountMinor, 0)).toBe(99_999);
    expect(await db.collection("assoc_levy_runs").countDocuments()).toBe(1);
    expect(await db.collection("assoc_levies").countDocuments()).toBe(42);
    expect(await db.collection("JournalEntry").countDocuments()).toBe(42);
  }, 120_000);

  it("refused with no Books Start Date: nothing is written", async () => {
    await seed();
    await db.collection("BooksSettings").deleteMany({});
    await budget(3, 100);
    await expect(run(3)).rejects.toThrow(/Books Start Date/);
    for (const c of ["assoc_levy_runs", "assoc_levies", "JournalEntry", "JournalLine"]) expect(await db.collection(c).countDocuments()).toBe(0);
  }, 120_000);

  // ----- brief 9 AS -----
  it("A1 C-3 on a real mongod: two overlapping budgets created at the same moment, exactly one commits", async () => {
    await seed();
    const q = svc.createAssocBudget({ companyId: C.toHexString(), associationId: A.toHexString(), periodStart: day(2026, 1, 1), periodMonths: 3, totalMinor: 300 });
    const m = svc.createAssocBudget({ companyId: C.toHexString(), associationId: A.toHexString(), periodStart: day(2026, 2, 1), totalMinor: 100 });
    const out = await Promise.allSettled([q, m]);
    expect(out.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    expect(await db.collection("assoc_budgets").countDocuments()).toBe(1);
  }, 120_000);

  it("R6-B-1 on a real mongod: an unowned Unit excluded by a recorded exclusion; the others billed; the run shows it", async () => {
    const units = await seed();
    await db.collection("Ownership").deleteMany({ unitId: units[5] });
    await budget(3, 100_000);
    await expect(run(3)).rejects.toThrow(/UNOWNED/);
    await svc.recordLevyExclusion({ companyId: C.toHexString(), associationId: A.toHexString(), periodStart: day(2026, 3, 1), unitIds: [units[5].toHexString()], reason: "New flat, unsold", excludedById: oid(0x77).toHexString() });
    const out = await run(3);
    expect(out.status).toBe("CREATED");
    expect(out.run.excludedMinor).toBe(2_500); // 250 bp of 1000.00
    expect(out.levies.reduce((s, l) => s + l.amountMinor, 0)).toBe(97_500);
    expect(out.levies.some((l) => l.unitId === units[5].toHexString())).toBe(false);
    expect((out.run.exclusions as { unitId: string }[]).map((e) => e.unitId)).toEqual([units[5].toHexString()]);
  }, 120_000);

  it("A1 C-1 on a real mongod: a Company Books Start Date move past the levies is refused, and reverses none of them", async () => {
    await seed();
    await budget(3, 6_000);
    await run(3);
    const { changeBooksStartDate } = await import("@/services/books/books-start-change.service");
    const p = (await import("@/lib/prisma")).default as unknown as Parameters<typeof changeBooksStartDate>[2]["db"];
    await expect(changeBooksStartDate(C.toHexString(), { date: "2026-04-01", reason: "Count from April" }, { db: p })).rejects.toThrow(/association Journal Entr/);
    expect(await db.collection("JournalEntry").countDocuments({ reversalOfId: { $exists: true, $ne: null } })).toBe(0);
    expect(await db.collection("JournalEntry").countDocuments({ sourceType: "ASSOC_LEVY" })).toBe(42);
  }, 120_000);
  // ----- end brief 9 AS -----
});
