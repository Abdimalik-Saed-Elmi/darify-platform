import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { BSON, MongoClient, type Db } from "mongodb";
import { PrismaClient } from "@prisma/client";
import { activeInventoryItem, attachInventoryItem, detachInventoryItem, listInventoryItemPeriods } from "./inventory-item.service";
import { createListing } from "./listing.service";
import { attachRentalUnit, detachRentalUnit, listRentalUnitPeriods } from "@/business/pm/rental-unit.service";
import { activePeriod } from "@/business/core/unit-roles";

/**
 * Brief 8 F, reopened: the role tables against a REAL local mongod (synthetic data only). On MongoDB,
 * `where: { effectiveTo: null }` does not match a document that lacks the field, which the in-memory
 * fake hides. Runs only when TIER2_INDEX_TEST_URL is set, and only against 127.0.0.1 (the switch the
 * other *.mongo.test.ts files use), e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27145/?replicaSet=rs0&directConnection=true npx vitest run src/business/sales/role-tables.mongo.test.ts
 * It uses its own database (b8f_role_tables_test), dropped before each case.
 */
const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "b8f_role_tables_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);

const C = new BSON.ObjectId("000000000000000000000c0f");
const U = new BSON.ObjectId("000000000000000000000a0f");
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const companyId = C.toHexString();
const unitId = U.toHexString();

describe.skipIf(!local)("role tables on a real mongod (brief 8 F, reopened)", { timeout: 120_000 }, () => {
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
    for (const c of ["Unit", "sales_inventory_items", "pm_rental_units", "sales_listings", "core_unit_events"]) await db.createCollection(c);
    await db.collection("Unit").insertOne({ _id: U, companyId: C, unitNumber: "305", floorNumber: 3, isDeleted: false });
  });

  it("attach, then activeInventoryItem finds the row; detach, then reattach; a listing can be made at once", async () => {
    const a = await prisma.$transaction((tx) => attachInventoryItem(tx, { companyId, unitId, effectiveFrom: d("2026-01-01") }));
    const raw = await db.collection("sales_inventory_items").findOne({ _id: new BSON.ObjectId(a.id) });
    expect(raw).toHaveProperty("effectiveTo", null);
    expect((await activeInventoryItem(prisma, companyId, unitId))?.id).toBe(a.id);
    const listing = await prisma.$transaction((tx) => createListing(tx, { companyId, unitId, askingPriceMinor: 100, currency: "USD" }));
    expect(listing.salesInventoryItemId).toBe(a.id);
    expect(await db.collection("sales_listings").findOne({ _id: new BSON.ObjectId(listing.id) })).toMatchObject({ listedAt: null, availableFrom: null, notes: null });
    await db.collection("sales_listings").updateOne({ _id: new BSON.ObjectId(listing.id) }, { $set: { state: "WITHDRAWN" } });

    await prisma.$transaction((tx) => detachInventoryItem(tx, { companyId, unitId, effectiveTo: d("2026-04-01") }));
    expect(await activeInventoryItem(prisma, companyId, unitId)).toBeNull();
    const b = await prisma.$transaction((tx) => attachInventoryItem(tx, { companyId, unitId, effectiveFrom: d("2026-05-01") }));
    expect((await activeInventoryItem(prisma, companyId, unitId))?.id).toBe(b.id);
    expect((await listInventoryItemPeriods(prisma, companyId, unitId)).map((p) => p.effectiveTo)).toEqual([d("2026-04-01"), null]);
    expect(await db.collection("core_unit_events").countDocuments({ unitId: U, module: "sales" })).toBe(3);
  });

  it("still finds an open row written before the fix, with no effectiveTo field at all", async () => {
    const legacy = await db.collection("sales_inventory_items").insertOne({ companyId: C, unitId: U, effectiveFrom: d("2026-01-01"), createdAt: d("2026-01-01"), updatedAt: d("2026-01-01") });
    expect((await activeInventoryItem(prisma, companyId, unitId))?.id).toBe(legacy.insertedId.toHexString());
    await expect(prisma.$transaction((tx) => attachInventoryItem(tx, { companyId, unitId, effectiveFrom: d("2026-02-01") }))).rejects.toMatchObject({ code: "ALREADY_ATTACHED" });
    await prisma.$transaction((tx) => detachInventoryItem(tx, { companyId, unitId, effectiveTo: d("2026-03-01") }));
    expect(await activeInventoryItem(prisma, companyId, unitId)).toBeNull();
  });

  it("RentalUnit and SalesInventoryItem are both open on the same Unit, and RentalUnit detaches and reattaches", async () => {
    const r = await prisma.$transaction((tx) => attachRentalUnit(tx, { companyId, unitId, effectiveFrom: d("2026-01-01") }));
    expect(await db.collection("pm_rental_units").findOne({ _id: new BSON.ObjectId(r.id) })).toHaveProperty("effectiveTo", null);
    await prisma.$transaction((tx) => attachInventoryItem(tx, { companyId, unitId, effectiveFrom: d("2026-09-01") }));
    const on = d("2026-11-07");
    expect(activePeriod(await listRentalUnitPeriods(prisma, companyId, unitId), on)?.id).toBe(r.id);
    expect(activePeriod(await listInventoryItemPeriods(prisma, companyId, unitId), on)).not.toBeNull();
    await prisma.$transaction((tx) => detachRentalUnit(tx, { companyId, unitId, effectiveTo: d("2026-12-01") }));
    const r2 = await prisma.$transaction((tx) => attachRentalUnit(tx, { companyId, unitId, effectiveFrom: d("2026-12-01") }));
    expect(activePeriod(await listRentalUnitPeriods(prisma, companyId, unitId), d("2026-12-15"))?.id).toBe(r2.id);
  });
});
