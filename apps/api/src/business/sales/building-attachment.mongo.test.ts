import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { BSON, MongoClient, type Db } from "mongodb";
import { PrismaClient } from "@prisma/client";
import { attachSalesBuilding, endSalesBuilding, listSalesBuildingAttachmentPeriods, readSalesBuildingPeriods } from "./building-attachment.service";
import { activeInventoryItem } from "./inventory-item.service";

/**
 * Brief 16 SA: the sales building attachment against a REAL local mongod (synthetic data only), in
 * the pattern of role-tables.mongo.test.ts. The tick goes through the real per-unit attach, an open
 * listing blocks the end, a finished sale does not, a second period is a new row, and the read counts
 * the units and the closed sale. Runs only when TIER2_INDEX_TEST_URL is set, and only against
 * 127.0.0.1, e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27145/?replicaSet=rs0&directConnection=true npx vitest run src/business/sales/building-attachment.mongo.test.ts
 * It uses its own database (b16_sa_sales_building_test), dropped before each case.
 */
const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "b16_sa_sales_building_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);

const oid = (n: number) => new BSON.ObjectId(n.toString(16).padStart(24, "0"));
const C = oid(0xc0f);
const B = oid(0xb01);
const OTHER_B = oid(0xb02);
const U1 = oid(0xa01);
const U2 = oid(0xa02);
const FOREIGN = oid(0xa09);
const companyId = C.toHexString();
const buildingId = B.toHexString();
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
/**
 * The SELLER, required with the tick since the owner's ruling of 18 November 2026, 21:10
 * (BUILDINGS-AND-OWNERS section 10.2: one owner record, and the kind is the attachment).
 */
const SELLER = oid(0xd50);
const SELLER_ACTOR = { userId: oid(0xad1).toHexString(), role: "ADMIN", companyId };
const base = { companyId, ownerPersonId: SELLER.toHexString(), actor: SELLER_ACTOR, buildingId, sellMode: "UNIT_BY_UNIT" as const, capacity: "PRINCIPAL" as const, currency: "USD" };

describe.skipIf(!local)("sales building attachment on a real mongod (Brief 16 SA)", { timeout: 120_000 }, () => {
  let client: MongoClient;
  let db: Db;
  let prisma: PrismaClient;

  beforeAll(async () => {
    client = new MongoClient(URL!);
    await client.connect();
    db = client.db(DB);
    prisma = new PrismaClient({ datasourceUrl: URL!.replace(/\/(\?|$)/, `/${DB}$1`) });
  });
  afterAll(async () => {
    await db?.dropDatabase();
    await prisma?.$disconnect();
    await client?.close();
  });
  beforeEach(async () => {
    await db.dropDatabase();
    // Collections must exist before a multi-document transaction writes to them.
    for (const c of ["Building", "Unit", "sales_building_attachments", "sales_inventory_items", "sales_listings", "sales_deals", "core_unit_events"]) await db.createCollection(c);
    await db
      .collection("core_persons")
      .updateOne(
        { _id: SELLER },
        // `C`, NOT `companyId`. Person.companyId is `String @db.ObjectId`, so Prisma queries it as
        // an ObjectId, while this write goes through the RAW driver and stores exactly what it is
        // handed. Seeded with the hex STRING, `livePerson` matched nothing and every tick in this
        // file died on OWNER_NOT_FOUND - which it has done since the day the seller became
        // required, unnoticed, because this suite had never once run. Same trap as a mongosh
        // `find` on a string id returning nothing while `$group` prints that very hex.
        { $set: { companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Hodan Yusuf", emailNeedsReview: false, isDeleted: false, createdAt: new Date(), updatedAt: new Date() } },
        { upsert: true },
      );
    await db.collection("Building").insertMany([
      { _id: B, companyId: C, name: "Hodan Tower", isDeleted: false },
      { _id: OTHER_B, companyId: C, name: "Kaah Court", isDeleted: false },
    ]);
    await db.collection("Unit").insertMany([
      { _id: U1, companyId: C, buildingId: B, unitNumber: "101", floorNumber: 1, isDeleted: false },
      { _id: U2, companyId: C, buildingId: B, unitNumber: "102", floorNumber: 1, isDeleted: false },
      { _id: FOREIGN, companyId: C, buildingId: OTHER_B, unitNumber: "9A", floorNumber: 1, isDeleted: false },
    ]);
  });

  it("the tick attaches each unit once, a foreign unit is refused with nothing written, and the end is blocked by an open listing", async () => {
    await expect(prisma.$transaction((tx) => attachSalesBuilding(tx, { ...base, effectiveFrom: d("2026-01-01"), unitIds: [U1.toHexString(), FOREIGN.toHexString()] }))).rejects.toMatchObject({ code: "UNIT_NOT_IN_BUILDING" });
    expect(await db.collection("sales_building_attachments").countDocuments()).toBe(0);
    expect(await db.collection("sales_inventory_items").countDocuments()).toBe(0);

    const r = await prisma.$transaction((tx) => attachSalesBuilding(tx, { ...base, effectiveFrom: d("2026-01-01"), costMinor: 400_000_00 }));
    expect(r.attachedUnitIds.sort()).toEqual([U1.toHexString(), U2.toHexString()].sort());
    expect(await db.collection("sales_inventory_items").countDocuments({ effectiveTo: null })).toBe(2);
    expect(await db.collection("sales_building_attachments").findOne({ _id: new BSON.ObjectId(r.attachment.id) })).toMatchObject({ effectiveTo: null, costMinor: 400_000_00 });
    await expect(prisma.$transaction((tx) => attachSalesBuilding(tx, { ...base, effectiveFrom: d("2026-02-01") }))).rejects.toMatchObject({ code: "ALREADY_ATTACHED" });

    const item1 = await activeInventoryItem(prisma, companyId, U1.toHexString());
    const listing = await db.collection("sales_listings").insertOne({
      companyId: C,
      salesInventoryItemId: new BSON.ObjectId(item1!.id),
      unitId: U1,
      askingPriceMinor: 100_000_00,
      currency: "USD",
      state: "LISTED",
      stateChangedAt: d("2026-02-01"),
      listedAt: null,
      availableFrom: null,
      notes: null,
      createdAt: d("2026-02-01"),
      updatedAt: d("2026-02-01"),
    });
    await expect(prisma.$transaction((tx) => endSalesBuilding(tx, { companyId, buildingId, effectiveTo: d("2026-04-01") }))).rejects.toMatchObject({
      code: "BUILDING_HAS_OPEN_SALES",
      details: { units: [{ unitId: U1.toHexString(), unitNumber: "101", reasons: ["OPEN_LISTING"] }] },
    });
    expect(await db.collection("sales_inventory_items").countDocuments({ effectiveTo: null })).toBe(2);

    await db.collection("sales_listings").updateOne({ _id: listing.insertedId }, { $set: { state: "WITHDRAWN" } });
    const ended = await prisma.$transaction((tx) => endSalesBuilding(tx, { companyId, buildingId, effectiveTo: d("2026-04-01") }));
    expect(ended.detachedUnitIds.sort()).toEqual([U1.toHexString(), U2.toHexString()].sort());
    expect(await db.collection("sales_inventory_items").countDocuments({ effectiveTo: null })).toBe(0);
    expect((await listSalesBuildingAttachmentPeriods(prisma, companyId, buildingId)).map((p) => p.effectiveTo)).toEqual([d("2026-04-01")]);
  });

  it("a second period is a new row; the read counts the units and the closed sale in each period", async () => {
    const first = await prisma.$transaction((tx) => attachSalesBuilding(tx, { ...base, effectiveFrom: d("2026-01-01") }));
    const item1 = await activeInventoryItem(prisma, companyId, U1.toHexString());
    const listing = await db.collection("sales_listings").insertOne({
      companyId: C,
      salesInventoryItemId: new BSON.ObjectId(item1!.id),
      unitId: U1,
      askingPriceMinor: 1,
      currency: "USD",
      state: "SOLD",
      stateChangedAt: d("2026-02-10"),
      listedAt: null,
      availableFrom: null,
      notes: null,
      createdAt: d("2026-02-01"),
      updatedAt: d("2026-02-10"),
    });
    await db.collection("sales_deals").insertOne({
      companyId: C,
      listingId: listing.insertedId,
      unitId: U1,
      buyerPersonId: oid(0xbb1),
      state: "CLOSED",
      offerPriceMinor: 1,
      agreedPriceMinor: 150_000_00,
      currency: "USD",
      depositMinor: 0,
      stateChangedAt: d("2026-02-10"),
      version: 3,
      createdAt: d("2026-02-01"),
      updatedAt: d("2026-02-10"),
    });
    await db.collection("sales_inventory_items").updateOne({ unitId: U1 }, { $set: { effectiveTo: d("2026-02-10") } });
    await prisma.$transaction((tx) => endSalesBuilding(tx, { companyId, buildingId, effectiveTo: d("2026-04-01") }));
    const second = await prisma.$transaction((tx) => attachSalesBuilding(tx, { ...base, effectiveFrom: d("2026-05-01"), sellMode: "WHOLE", capacity: "AGENT" }));
    expect(second.attachment.id).not.toBe(first.attachment.id);

    const periods = await readSalesBuildingPeriods(prisma, companyId, buildingId);
    expect(periods.map((p) => [p.id, p.effectiveFrom, p.effectiveTo, p.unitCount, p.soldCount, p.soldTotalMinor])).toEqual([
      [first.attachment.id, "2026-01-01T00:00:00.000Z", "2026-04-01T00:00:00.000Z", 2, 1, 150_000_00],
      [second.attachment.id, "2026-05-01T00:00:00.000Z", null, 2, 0, 0],
    ]);
  });
});
