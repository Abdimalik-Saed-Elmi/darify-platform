import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MongoClient } from "mongodb";
import { PrismaClient } from "@prisma/client";
import { utilityBillIndexUp } from "../../../scripts/utility-bill-index-up";
import { PREVIOUS_ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX, utilityBillIndexDown } from "../../../scripts/utility-bill-index-down";
import {
  countLiveBillDuplicates,
  dropOneLiveBillPerUnitPeriodIndex,
  DUPLICATE_SAMPLE_LIMIT,
  inspectOneLiveBillIndex,
  ensureOneLiveBillPerUnitPeriodIndex,
  ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX,
  UTILITY_BILL_COLLECTION,
} from "./bill-index";

/**
 * ONE LIVE BILL PER UNIT AND PERIOD, against a REAL local mongod with synthetic data only.
 *
 * The owner, 17 November 2026, 05:30: *"Seed it. But be clear with yourself about what that proves: it
 * proves the index works and the planted failure bites. **It tells us nothing about a real client's
 * data.**"* So this file proves exactly those two things and claims nothing else. The count against
 * real data is a first-real-data gate, which `countLiveBillDuplicates` is written for.
 *
 * Run it the way the mandate index test is run, which is the precedent this follows:
 *   TIER2_INDEX_TEST_URL="mongodb://127.0.0.1:27188/?replicaSet=rs0&directConnection=true" \
 *     npx vitest run src/business/utility/bill-index.mongo.test.ts
 *
 * Its own database, dropped before and after. Skipped unless the URL is set and is 127.0.0.1, so it
 * can never touch anything but a local throwaway.
 */
const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "b23_utility_bill_index_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

const PERIOD = { billingPeriodStart: d("2026-10-01"), billingPeriodEnd: d("2026-10-31") };
const OTHER_PERIOD = { billingPeriodStart: d("2026-11-01"), billingPeriodEnd: d("2026-11-30") };

/*
 * 60 s per case, not vitest's 5 s default: the first `createIndexes` through a cold Prisma engine took
 * 4.7 s and 5.0 s on two runs on 6 Dec 2026 (ticket 81), so a 5 s limit timed it out at random - and
 * because these cases share one database in order, one timeout cascaded into an unrelated failure two
 * cases later. A red here must mean the guard, not the clock.
 */
describe.skipIf(!local)("one live utility bill per unit and period, on a real mongod", { timeout: 60_000 }, () => {
  let mongo: MongoClient;
  let prisma: PrismaClient;
  let unitA: string;
  let unitB: string;

  const bill = (over: Record<string, unknown> = {}) => ({
    billNumber: `UB-${Math.random().toString(36).slice(2, 8)}`,
    issueDate: d("2026-10-31"),
    previousReading: 0,
    currentReading: 60,
    unitsUsed: 60,
    ratePerUnit: 2,
    usageCost: 120,
    previousBalance: 0,
    totalAmount: 120,
    status: "SENT",
    // NO `isDeleted`. `UtilityBill` has no such field in either schema, so Prisma never writes one.
    // This helper used to plant `isDeleted: false` by hand, and that one field is the only reason the
    // uniqueness case passed while the production index guarded nothing (ticket 81, F14). A planted
    // document must be shaped the way real data is shaped, or it proves nothing about real data.
    isVoided: false,
    unitId: unitA,
    utilityCompanyId: new (require("mongodb").ObjectId)().toHexString(),
    parentCompanyId: new (require("mongodb").ObjectId)().toHexString(),
    ...PERIOD,
    ...over,
  });

  const insert = async (doc: Record<string, unknown>) => {
    const { ObjectId } = await import("mongodb");
    const row: Record<string, unknown> = { ...doc };
    for (const k of ["unitId", "utilityCompanyId", "parentCompanyId"]) {
      if (typeof row[k] === "string") row[k] = new ObjectId(row[k] as string);
    }
    return mongo.db(DB).collection(UTILITY_BILL_COLLECTION).insertOne(row);
  };

  beforeAll(async () => {
    const { ObjectId } = await import("mongodb");
    mongo = new MongoClient(URL as string);
    await mongo.connect();
    await mongo.db(DB).dropDatabase();
    prisma = new PrismaClient({ datasources: { db: { url: `${(URL as string).split("/?")[0]}/${DB}?${(URL as string).split("?")[1] ?? ""}` } } });
    unitA = new ObjectId().toHexString();
    unitB = new ObjectId().toHexString();
  });

  afterAll(async () => {
    await mongo?.db(DB).dropDatabase();
    await prisma?.$disconnect();
    await mongo?.close();
  });

  it("the count comes first, and on an empty collection it is zero", async () => {
    // His condition from the night before: the existing data must be counted before the index is
    // created, because createIndexes fails outright if duplicates are already there.
    expect(await countLiveBillDuplicates(prisma)).toEqual({ total: 0, sample: [] });
  });

  /** Through the DRIVER, because Prisma cannot deserialise a listIndexes reply that describes a
   * `$type` partial filter - it throws "Unknown tagged value". See the note in bill-index.ts. */
  const indexNames = async () =>
    (await mongo.db(DB).collection(UTILITY_BILL_COLLECTION).indexes()).map((i) => i.name);

  it("creates the index, and says so only once", async () => {
    expect(await ensureOneLiveBillPerUnitPeriodIndex(prisma)).toBe("CREATED");
    expect(await ensureOneLiveBillPerUnitPeriodIndex(prisma), "createIndexes is idempotent").toBe("EXISTS");
    expect(await indexNames()).toContain(ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX.name);
  });

  it("PLANTED: a second live bill for the same unit and period is refused by the database", async () => {
    await insert(bill());
    await expect(insert(bill())).rejects.toThrow(/E11000|duplicate key/i);
    expect(await mongo.db(DB).collection(UTILITY_BILL_COLLECTION).countDocuments()).toBe(1);
  });

  it("a different period is allowed, and so is a different unit", async () => {
    await insert(bill(OTHER_PERIOD));
    await insert(bill({ unitId: unitB }));
    expect(await mongo.db(DB).collection(UTILITY_BILL_COLLECTION).countDocuments()).toBe(3);
  });

  it("A CANCELLED BILL DOES NOT BLOCK ITS PERIOD, which is the whole reason isVoided exists", async () => {
    /*
     * The guide promises both halves: a cancelled bill's record stays ("Diiwaanka way ku hadhaysaa")
     * and the period can be billed again. MongoDB cannot express "status is not CANCELLED" in a
     * partial filter - no `$ne` - so liveness is the boolean the filter reads.
     */
    const { ObjectId } = await import("mongodb");
    const unitC = new ObjectId().toHexString();
    await insert(bill({ unitId: unitC }));
    await mongo.db(DB).collection(UTILITY_BILL_COLLECTION).updateOne(
      { unitId: new ObjectId(unitC) },
      { $set: { status: "CANCELLED", isVoided: true } },
    );
    // The re-issue must succeed, with the cancelled one still there.
    await insert(bill({ unitId: unitC }));
    const rows = await mongo.db(DB).collection(UTILITY_BILL_COLLECTION).find({ unitId: new ObjectId(unitC) }).toArray();
    expect(rows).toHaveLength(2);
    expect(rows.filter((r) => r.isVoided === true), "the cancelled one is kept, not deleted").toHaveLength(1);

    // And CANCELLING THE SECOND ONE TOO must succeed - the case that rules out putting `status` in the
    // index key, where two cancelled bills for one period would collide and a cancel would fail.
    await expect(
      mongo.db(DB).collection(UTILITY_BILL_COLLECTION).updateOne(
        { unitId: new ObjectId(unitC), isVoided: false },
        { $set: { status: "CANCELLED", isVoided: true } },
      ),
    ).resolves.toMatchObject({ modifiedCount: 1 });
  });

  it("a bill with no unit, or no period, is outside the constraint and may repeat", async () => {
    // All three fields are nullable, and repeated nulls would collide with each other under a plain
    // unique index - which is why the filter demands the types rather than merely the fields.
    await insert(bill({ unitId: undefined }));
    await insert(bill({ unitId: undefined }));
    await insert(bill({ billingPeriodStart: undefined, billingPeriodEnd: undefined, unitId: unitB, ...{} }));
    await insert(bill({ billingPeriodStart: undefined, billingPeriodEnd: undefined, unitId: unitB, ...{} }));
    expect(await countLiveBillDuplicates(prisma), "and none of them counts as a duplicate").toEqual({ total: 0, sample: [] });
  });

  it("isVoided and status cannot drift: every voided row is cancelled and every cancelled row is voided", async () => {
    const rows = await mongo.db(DB).collection(UTILITY_BILL_COLLECTION).find({}).toArray();
    for (const r of rows) {
      expect(Boolean(r.isVoided), `${r.billNumber}: isVoided must agree with the status`).toBe(r.status === "CANCELLED");
    }
  });

  it("the count finds a duplicate that predates the index, which is what the first-real-data gate reads", async () => {
    // Drop the index, plant the duplicate the index would have refused, and count it: this is exactly
    // the state a client's database may already be in, and the reason the count comes before creation.
    expect(await dropOneLiveBillPerUnitPeriodIndex(prisma)).toBe("DROPPED");
    const { ObjectId } = await import("mongodb");
    const unitD = new ObjectId().toHexString();
    await insert(bill({ unitId: unitD }));
    await insert(bill({ unitId: unitD }));

    const { total, sample } = await countLiveBillDuplicates(prisma);
    expect(total).toBe(1);
    expect(sample[0]).toMatchObject({ count: 2 });

    // And creating the index now fails, which is his point: it cannot be created over existing
    // duplicates, and the first time we meet one it will be somebody's live system.
    await expect(ensureOneLiveBillPerUnitPeriodIndex(prisma)).rejects.toThrow(/E11000|duplicate key/i);
    expect(await indexNames()).not.toContain(ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX.name);
  });

  it("the up script counts, and REFUSES over an existing duplicate HAVING WRITTEN NOTHING; then backfills and creates", async () => {
    /*
     * First-real-data gate G8, driven end to end. The database is left holding the duplicate planted by
     * the previous case, and a cancelled bill whose isVoided is false - which is exactly the state a
     * client's database is in before any of this runs, because the field did not exist when its rows
     * were written.
     */
    const { ObjectId } = await import("mongodb");
    const unitE = new ObjectId().toHexString();
    await insert(bill({ unitId: unitE, status: "CANCELLED", isVoided: false }));

    const lines: string[] = [];
    const refused = await utilityBillIndexUp(prisma as never, { log: (s) => lines.push(s) });

    // It used to put the cancelled bill's flag right FIRST, and so wrote before it refused - and wrote
    // under --count-only too (ticket 81, F19). A refusal now leaves the collection exactly as it was.
    expect(refused.voided + refused.unvoided + refused.legacy, "a refusal writes nothing").toBe(0);
    expect(
      (await mongo.db(DB).collection(UTILITY_BILL_COLLECTION).findOne({ unitId: new ObjectId(unitE) }))?.isVoided,
      "the cancelled bill's flag is still as it was",
    ).toBe(false);
    expect(refused.duplicates, "and the duplicate from the previous case is found").toBeGreaterThanOrEqual(1);
    expect(refused.index).toBe("NOT CREATED");
    expect(lines.join("\n")).toMatch(/REFUSED/);
    expect(lines.join("\n"), "it names the unit and period, not just a number").toMatch(/live bills/);

    // Cancelling the duplicate frees the period, which is the remedy the script tells you to use.
    const dupes = (await countLiveBillDuplicates(prisma)).sample;
    /*
     * THE NAMES, READ BACK. This is what caught `String({ $oid })` giving "[object Object]": the count
     * was right, the refusal fired, and the gate would have named no unit at all. A function whose job
     * is to say WHERE needs a case that reads what it said, not one that counts what it found.
     */
    expect(dupes[0].unitId, "a real 24-character id, not [object Object]").toMatch(/^[0-9a-f]{24}$/);
    expect(dupes[0].billingPeriodStart, "and a readable date").toMatch(/^2026-10-01/);
    expect(lines.join("\n"), "and the refusal prints that id").toContain(dupes[0].unitId);

    await mongo.db(DB).collection(UTILITY_BILL_COLLECTION).updateOne(
      { unitId: new ObjectId(dupes[0].unitId), isVoided: false },
      { $set: { status: "CANCELLED", isVoided: true } },
    );

    const made = await utilityBillIndexUp(prisma as never, { log: () => undefined });
    expect(made.duplicates).toBe(0);
    expect(made.voided, "the backfill runs only now, and puts the cancelled bill's flag right").toBeGreaterThanOrEqual(1);
    expect(made.index, "and only then is the index created").toBe("CREATED");
  });

  it("the down script gives both answers, and does not assume the state it is in", async () => {
    // The case above leaves the index created, so this drops it and then drops it again: DROPPED then
    // ABSENT. It used to assert ABSENT alone, which only held because of the order the file happened
    // to run in - a test that passes for a reason it does not state is the next false alarm.
    expect(await dropOneLiveBillPerUnitPeriodIndex(prisma)).toBe("DROPPED");
    expect(await dropOneLiveBillPerUnitPeriodIndex(prisma)).toBe("ABSENT");
  });

  it("THROUGH PRISMA, the way production writes: no isDeleted key, and the second live bill is refused", async () => {
    /*
     * Ticket 81. Every case above plants through the driver with a hand-built helper, and that helper
     * once carried `isDeleted: false` - a field Prisma can never write - which is the only reason this
     * file was green while the index guarded nothing. This case takes the helper out of the question:
     * it writes through `prisma.utilityBill.create`, reads the stored document back through the
     * driver, and asserts the shape before it asserts the refusal.
     */
    const { ObjectId } = await import("mongodb");
    expect(await ensureOneLiveBillPerUnitPeriodIndex(prisma)).toBe("CREATED");
    const unitF = new ObjectId().toHexString();
    const create = () =>
      prisma.utilityBill.create({
        data: {
          billNumber: `UB-${Math.random().toString(36).slice(2, 8)}`,
          previousReading: 0,
          currentReading: 60,
          unitsUsed: 60,
          ratePerUnit: 2,
          unitLabel: "kWh",
          usageCost: 120,
          totalAmount: 120,
          status: "SENT",
          unitId: unitF,
          ...PERIOD,
          utilityCompanyId: new ObjectId().toHexString(),
          utilityCustomerId: new ObjectId().toHexString(),
          parentCompanyId: new ObjectId().toHexString(),
        },
      });
    await create();
    const stored = await mongo.db(DB).collection(UTILITY_BILL_COLLECTION).findOne({ unitId: new ObjectId(unitF) });
    expect(stored && "isDeleted" in stored, "Prisma writes no isDeleted - the helper must not either").toBe(false);
    expect(stored?.isVoided, "and it does write isVoided, by default").toBe(false);
    await expect(create()).rejects.toThrow(/Unique constraint|E11000|duplicate key/i);
    expect(await mongo.db(DB).collection(UTILITY_BILL_COLLECTION).countDocuments({ unitId: new ObjectId(unitF) })).toBe(1);
  });

  it("LEGACY bills with no isVoided key: the live count sees them, --count-only writes nothing, the backfill reaches them", async () => {
    /*
     * Ticket 81, F19. A bill written before `isVoided` existed has no such key, and the index's
     * `isVoided: false` does not match an absent key. Two such live bills for one unit and period are
     * one duplicate; a legacy CANCELLED bill beside a live one is not.
     */
    const { ObjectId } = await import("mongodb");
    expect(await dropOneLiveBillPerUnitPeriodIndex(prisma)).toBe("DROPPED");
    const col = mongo.db(DB).collection(UTILITY_BILL_COLLECTION);
    await col.deleteMany({});
    const legacy = (unitId: string, status: string) => {
      const b = bill({ unitId, status }) as Record<string, unknown>;
      delete b.isVoided;
      return b;
    };
    const unitG = new ObjectId().toHexString();
    const unitH = new ObjectId().toHexString();
    await insert(legacy(unitG, "SENT"));
    await insert(legacy(unitG, "SENT"));
    await insert(legacy(unitH, "SENT"));
    await insert(legacy(unitH, "CANCELLED"));

    const snapshot = async () => JSON.stringify(await col.find({}).sort({ _id: 1 }).toArray());
    const before = await snapshot();
    const counted = await utilityBillIndexUp(prisma as never, { countOnly: true, log: () => undefined });
    expect(await snapshot(), "--count-only is a pure read").toBe(before);
    expect(counted.withoutIsVoided).toBe(4);
    // What the backfill will correct, shown BEFORE it writes: unit H's cancelled bill; the three live ones.
    expect([counted.cancelledNotVoided, counted.liveNotUnvoided]).toEqual([1, 3]);
    expect(counted.duplicates, "the two legacy live bills are one duplicate; the cancelled one is not").toBe(1);
    expect((await countLiveBillDuplicates(prisma)).sample[0]).toMatchObject({ unitId: unitG, count: 2 });

    // Resolve the duplicate the way the script says to, then run it for real.
    await col.updateOne({ unitId: new ObjectId(unitG) }, { $set: { status: "CANCELLED" } });
    const made = await utilityBillIndexUp(prisma as never, { log: () => undefined });
    expect(made.legacy, "every legacy bill is given a flag").toBe(4);
    expect(
      made.legacy + made.voided + made.unvoided,
      "the pre-write report predicted exactly the number of bills the backfill rewrote",
    ).toBe(made.cancelledNotVoided + made.liveNotUnvoided);
    expect(await col.countDocuments({ isVoided: { $nin: [true, false] } }), "and none is left without one").toBe(0);
    for (const r of await col.find({}).toArray()) expect(r.isVoided).toBe(r.status === "CANCELLED");
    expect(made.index).toBe("CREATED");
    // And the index now covers what used to be legacy: a second live bill for unit H is refused.
    await expect(insert(bill({ unitId: unitH }))).rejects.toThrow(/E11000|duplicate key/i);
  });

  it("the down script: --to none and --to previous, and the corrected up script stops on the previous index with 86", async () => {
    const { ObjectId } = await import("mongodb");
    // Index created by the case above. Back to the pre-ticket-81 definition:
    expect(await utilityBillIndexDown(prisma, "previous", { log: () => undefined })).toEqual({ dropped: "DROPPED", restored: "PREVIOUS" });
    const spec = (await mongo.db(DB).collection(UTILITY_BILL_COLLECTION).indexes()).find(
      (i) => i.name === ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX.name,
    );
    expect(spec?.partialFilterExpression, "the old definition, exactly").toEqual(PREVIOUS_ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX.partialFilterExpression);
    // ...which guards nothing for a Prisma-shaped bill: a second live one is ACCEPTED. That is why it went.
    const unitJ = new ObjectId().toHexString();
    await insert(bill({ unitId: unitJ }));
    await insert(bill({ unitId: unitJ }));
    await mongo.db(DB).collection(UTILITY_BILL_COLLECTION).updateOne({ unitId: new ObjectId(unitJ) }, { $set: { status: "CANCELLED", isVoided: true } });

    const lines: string[] = [];
    const blocked = await utilityBillIndexUp(prisma as never, { log: (s) => lines.push(s) });
    expect(blocked.index, "the corrected up script will not replace it silently").toBe("CONFLICT");
    expect(blocked.existingIndex, "found by a READ, before the backfill").toBe("OTHER");
    expect(blocked.voided + blocked.unvoided + blocked.legacy, "and it stopped having written nothing").toBe(0);
    expect(lines.join("\n")).toMatch(/--to none/);

    expect(await utilityBillIndexDown(prisma, "none", { log: () => undefined })).toEqual({ dropped: "DROPPED", restored: null });
    expect(await indexNames()).not.toContain(ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX.name);
    expect((await utilityBillIndexUp(prisma as never, { log: () => undefined })).index).toBe("CREATED");
    expect(await inspectOneLiveBillIndex(prisma), "and the read recognises the current definition").toBe("CURRENT");
  });

  it("the duplicate TOTAL is not cut short at the first batch (101): 120 groups are 120", async () => {
    const { ObjectId } = await import("mongodb");
    expect(await dropOneLiveBillPerUnitPeriodIndex(prisma)).toBe("DROPPED");
    const col = mongo.db(DB).collection(UTILITY_BILL_COLLECTION);
    await col.deleteMany({});
    const rows: Record<string, unknown>[] = [];
    for (let g = 0; g < 120; g++) {
      const unitId = new ObjectId().toHexString();
      rows.push(bill({ unitId }), bill({ unitId }));
    }
    for (const r of rows) await insert(r);
    const counted = await countLiveBillDuplicates(prisma);
    expect(counted.total).toBe(120);
    expect(counted.sample).toHaveLength(DUPLICATE_SAMPLE_LIMIT);
    const lines: string[] = [];
    expect((await utilityBillIndexUp(prisma as never, { countOnly: true, log: (s) => lines.push(s) })).duplicates).toBe(120);
    expect(lines.join("\n")).toContain(`… and ${120 - DUPLICATE_SAMPLE_LIMIT} more`);
  });
});
