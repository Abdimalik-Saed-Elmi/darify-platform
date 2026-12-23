import { spawnSync } from "child_process";
import path from "path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { BSON, MongoClient, type Db } from "mongodb";
import { PrismaClient } from "@prisma/client";
import { attachSalesBuilding, endSalesBuilding } from "./building-attachment.service";

/**
 * Brief 16 review fix F1, sales, against a REAL local mongod (synthetic data only): two ticks on one
 * Building at the same moment. Both pass the read (neither sees the other's uncommitted row); the
 * unique index on (companyId, buildingId, openSlot) lets one period row in, the other transaction
 * is refused `ALREADY_ATTACHED` and rolls back whole, and there is ONE set of per-unit rows and
 * Unit Events. By pattern of reservation.service.mongo.test.ts's concurrent cases.
 *
 * The index is built the way every environment builds it: `prisma db push` (once, in beforeAll).
 * Each case then empties the collections, keeping the indexes. Runs only when
 * TIER2_INDEX_TEST_URL is set, and only against 127.0.0.1, e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27145/?replicaSet=rs0&directConnection=true npx vitest run src/business/sales/building-attachment.concurrent.mongo.test.ts
 * It uses its own database (b16_fix_sales_guard_test).
 */
const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "b16_fix_sales_guard_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);
const dbUrl = () => URL!.replace(/\/(\?|$)/, `/${DB}$1`);

const INDEX = "SalesBuildingAttachment_companyId_buildingId_openSlot_key";
const oid = (n: number) => new BSON.ObjectId(n.toString(16).padStart(24, "0"));
const C = oid(0xc0f);
const companyId = C.toHexString();
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
/**
 * The SELLER, required with the tick since the owner's ruling of 18 November 2026, 21:10
 * (BUILDINGS-AND-OWNERS section 10.2: one owner record, and the kind is the attachment).
 */
const SELLER = oid(0xd50);
const SELLER_ACTOR = { userId: oid(0xad1).toHexString(), role: "ADMIN", companyId };
const base = { companyId, ownerPersonId: SELLER.toHexString(), actor: SELLER_ACTOR, sellMode: "UNIT_BY_UNIT" as const, capacity: "PRINCIPAL" as const, currency: "USD" };
/** As the controller runs a bulk building call. */
const BULK_TX = { maxWait: 10_000, timeout: 60_000 };
const ROUNDS = 5;
const building = (round: number) => oid(0xb00 + round);

describe.skipIf(!local)("two concurrent sales ticks on one building, on a real mongod (Brief 16 review F1)", { timeout: 180_000 }, () => {
  let client: MongoClient;
  let db: Db;
  let prisma: PrismaClient;

  beforeAll(async () => {
    const root = path.resolve(__dirname, "..", "..", "..");
    const push = spawnSync(process.execPath, [require.resolve("prisma/build/index.js"), "db", "push", "--skip-generate", "--accept-data-loss"], {
      cwd: root,
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, DATABASE_URL: dbUrl() },
      encoding: "utf8",
      timeout: 600_000,
    });
    if (push.status !== 0) throw new Error(`prisma db push failed: ${push.stderr || push.stdout}`);
    client = new MongoClient(URL!);
    await client.connect();
    db = client.db(DB);
    prisma = new PrismaClient({ datasources: { db: { url: dbUrl() } } });
    await prisma.$connect();
  }, 600_000);
  afterAll(async () => {
    await db?.dropDatabase();
    await prisma?.$disconnect();
    await client?.close();
  });
  beforeEach(async () => {
    // Empty every collection and KEEP its indexes (a dropDatabase would drop the index under test).
    for (const { name } of await db.listCollections({}, { nameOnly: true }).toArray()) await db.collection(name).deleteMany({});
    for (let round = 0; round < ROUNDS; round++) {
      await db
        .collection("core_persons")
        .updateOne(
          { _id: SELLER },
          // `C`, NOT `companyId` - the hex string. Person.companyId is `String @db.ObjectId`, so
          // Prisma looks it up as an ObjectId while this raw-driver write stores a plain string, and
          // the seller was never found. Here it showed up as the strangest of the four failures:
          // BOTH concurrent ticks lost, so the round reported `won: 0`, which reads like a locking
          // bug and was nothing of the kind. See the sibling file for the full note.
          { $set: { companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Hodan Yusuf", emailNeedsReview: false, isDeleted: false, createdAt: new Date(), updatedAt: new Date() } },
          { upsert: true },
        );
      await db.collection("Building").insertOne({ _id: building(round), companyId: C, name: `Hodan Tower ${round + 1}`, isDeleted: false });
      await db.collection("Unit").insertMany([
        { _id: oid(0xa000 + round * 16 + 1), companyId: C, buildingId: building(round), unitNumber: "101", floorNumber: 1, isDeleted: false },
        { _id: oid(0xa000 + round * 16 + 2), companyId: C, buildingId: building(round), unitNumber: "102", floorNumber: 1, isDeleted: false },
      ]);
    }
  });

  const tick = (round: number) => prisma.$transaction((tx) => attachSalesBuilding(tx, { ...base, buildingId: building(round).toHexString(), effectiveFrom: d("2026-01-01") }), BULK_TX);

  it("prisma db push builds the unique index on (companyId, buildingId, openSlot)", async () => {
    const index = (await db.collection("sales_building_attachments").indexes()).find((i) => i.unique && Object.keys(i.key).join() === "companyId,buildingId,openSlot");
    expect(index).toMatchObject({ unique: true, key: { companyId: 1, buildingId: 1, openSlot: 1 } });
  });

  it("two ticks at once, five times over: one wins, the other is ALREADY_ATTACHED, and there is one set of per-unit rows", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const results = await Promise.allSettled([tick(round), tick(round)]);
      const won = results.filter((r) => r.status === "fulfilled");
      const lost = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
      expect({ round, won: won.length, lost: lost.map((l) => (l.reason as { code?: string }).code ?? String(l.reason)) }).toEqual({ round, won: 1, lost: ["ALREADY_ATTACHED"] });
    }
    expect(await db.collection("sales_building_attachments").countDocuments()).toBe(ROUNDS);
    expect(await db.collection("sales_building_attachments").countDocuments({ openSlot: "OPEN", effectiveTo: null })).toBe(ROUNDS);
    // One open inventory item and one ROLE_ATTACHED Unit Event per Unit: the loser's were rolled back.
    expect(await db.collection("sales_inventory_items").countDocuments()).toBe(ROUNDS * 2);
    expect(await db.collection("core_unit_events").countDocuments()).toBe(ROUNDS * 2);
    for (let round = 0; round < ROUNDS; round++) {
      for (const n of [1, 2]) expect(await db.collection("sales_inventory_items").countDocuments({ unitId: oid(0xa000 + round * 16 + n) })).toBe(1);
    }
  });

  it("the index is the last word, and ending the period frees the slot", async () => {
    const first = await tick(0);
    /*
     * THE ROW IS BUILT FROM THE MODEL'S OWN COLUMNS, not by spreading `base`. `base` is the
     * SERVICE's argument object and carries `actor`, which is not a column - so this create was
     * refused by Prisma's own input validation ("Unknown argument `actor`") and THE WRITE NEVER
     * REACHED MONGO. The assertion then failed on the error text, and the unique index this case is
     * named after was never exercised once. Nobody saw it because the suite had never run: the
     * earlier cases died first, on a seller the fixture stored with a string companyId.
     */
    const pastTheService = () =>
      prisma.salesBuildingAttachment.create({
        data: {
          companyId,
          buildingId: building(0).toHexString(),
          ownerPersonId: SELLER.toHexString(),
          sellMode: "UNIT_BY_UNIT" as const,
          capacity: "PRINCIPAL" as const,
          currency: "USD",
          effectiveFrom: d("2026-02-01"),
          effectiveTo: null,
          openSlot: "OPEN",
        },
      });
    await expect(pastTheService()).rejects.toThrow(/Unique constraint|E11000/);
    // The service's own second tick, in sequence, is the rule's refusal as before.
    await expect(tick(0)).rejects.toMatchObject({ code: "ALREADY_ATTACHED" });

    const ended = await prisma.$transaction((tx) => endSalesBuilding(tx, { companyId, buildingId: building(0).toHexString(), effectiveTo: d("2026-04-01") }), BULK_TX);
    expect(ended.attachment).toMatchObject({ id: first.attachment.id, openSlot: first.attachment.id });
    const again = await prisma.$transaction((tx) => attachSalesBuilding(tx, { ...base, buildingId: building(0).toHexString(), effectiveFrom: d("2026-04-01") }), BULK_TX);
    expect(again.attachment).toMatchObject({ openSlot: "OPEN" });
    expect(await db.collection("sales_building_attachments").countDocuments({ buildingId: building(0) })).toBe(2);
  });
});
