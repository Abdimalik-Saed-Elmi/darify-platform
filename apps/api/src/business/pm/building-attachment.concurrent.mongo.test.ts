import { spawnSync } from "child_process";
import path from "path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { BSON, MongoClient, type Db } from "mongodb";
import { PrismaClient } from "@prisma/client";

// The service's reads of PM's own records import services that import the global client: it is a
// proxy onto this test's client (as reservation.service.mongo.test.ts does).
const h = vi.hoisted(() => ({ client: null as unknown as import("@prisma/client").PrismaClient }));
vi.mock("@/lib/prisma", () => ({ default: new Proxy({}, { get: (_t, p) => (h.client as unknown as Record<string | symbol, unknown>)[p] }) }));

import { attachPmBuilding } from "./building-attachment.service";

/**
 * Brief 16 review fix F1, pm, against a REAL local mongod (synthetic data only): two Property
 * Management ticks on one Building at the same moment. Both pass the read; the unique index on
 * (companyId, buildingId, openSlot) lets one period row in, the other transaction is refused
 * `ALREADY_ATTACHED` and rolls back whole, and there is ONE open RentalUnit row and ONE Unit Event
 * per Unit. By pattern of reservation.service.mongo.test.ts's concurrent cases.
 *
 * The index is built the way every environment builds it: `prisma db push` (once, in beforeAll).
 * Each case then empties the collections, keeping the indexes. Runs only when
 * TIER2_INDEX_TEST_URL is set, and only against 127.0.0.1, e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27145/?replicaSet=rs0&directConnection=true npx vitest run src/business/pm/building-attachment.concurrent.mongo.test.ts
 * It uses its own database (b16_fix_pm_guard_test).
 */
const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "b16_fix_pm_guard_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);
const dbUrl = () => URL!.replace(/\/(\?|$)/, `/${DB}$1`);

const INDEX = "PmBuildingAttachment_companyId_buildingId_openSlot_key";
const oid = (n: number) => new BSON.ObjectId(n.toString(16).padStart(24, "0"));
const C = oid(0xc0f);
const companyId = C.toHexString();
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
/** As the controller runs a bulk building call. */
const TX = { maxWait: 10_000, timeout: 30_000 };
const ROUNDS = 5;
const building = (round: number) => oid(0xb00 + round);
const unit = (round: number, n: number) => oid(0xa000 + round * 16 + n);
const unitIds = (round: number) => [unit(round, 1).toHexString(), unit(round, 2).toHexString()];
/**
 * The building's owner, required with the tick since the owner's ruling of 18 November 2026, 21:10.
 * It is written in the SAME transaction as the period row and under its own unique index on
 * (companyId, buildingId, openSlot), so the loser of this race writes neither.
 */
const OWNER_PERSON = oid(0xd50);
const PM_OWNER = { ownerPersonId: OWNER_PERSON.toHexString(), actor: { userId: oid(0xad1).toHexString(), role: "ADMIN", companyId } };

describe.skipIf(!local)("two concurrent Property Management ticks on one building, on a real mongod (Brief 16 review F1)", { timeout: 180_000 }, () => {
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
    h.client = prisma;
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
      await db.collection("Building").insertOne({ _id: building(round), companyId: C, name: `Waberi Heights ${round + 1}`, isDeleted: false });
      await db
        .collection("core_persons")
        .updateOne({ _id: OWNER_PERSON }, { $set: { companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Hodan Yusuf", emailNeedsReview: false, isDeleted: false, createdAt: new Date(), updatedAt: new Date() } }, { upsert: true });
      await db.collection("Unit").insertMany([
        { _id: unit(round, 1), companyId: C, buildingId: building(round), unitNumber: "101", floorNumber: 1, isDeleted: false },
        { _id: unit(round, 2), companyId: C, buildingId: building(round), unitNumber: "102", floorNumber: 1, isDeleted: false },
      ]);
    }
  });

  const tick = (round: number) =>
    prisma.$transaction((tx) => attachPmBuilding(tx, { owner: PM_OWNER, companyId, buildingId: building(round).toHexString(), effectiveFrom: d("2026-01-01"), unitIds: unitIds(round) }), TX);

  it("prisma db push builds the unique index on (companyId, buildingId, openSlot)", async () => {
    const index = (await db.collection("pm_building_attachments").indexes()).find((i) => i.unique && Object.keys(i.key).join() === "companyId,buildingId,openSlot");
    expect(index).toMatchObject({ unique: true, key: { companyId: 1, buildingId: 1, openSlot: 1 } });
  });

  it("two ticks at once, five times over: one wins, the other is ALREADY_ATTACHED, and there is one set of per-unit rows", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const results = await Promise.allSettled([tick(round), tick(round)]);
      const won = results.filter((r) => r.status === "fulfilled");
      const lost = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
      expect({ round, won: won.length, lost: lost.map((l) => (l.reason as { code?: string }).code ?? String(l.reason)) }).toEqual({ round, won: 1, lost: ["ALREADY_ATTACHED"] });
    }
    expect(await db.collection("pm_building_attachments").countDocuments()).toBe(ROUNDS);
    expect(await db.collection("pm_building_attachments").countDocuments({ openSlot: "OPEN", effectiveTo: null })).toBe(ROUNDS);
    // One open RentalUnit row and one ROLE_ATTACHED Unit Event per Unit: the loser's were rolled back.
    expect(await db.collection("pm_rental_units").countDocuments()).toBe(ROUNDS * 2);
    expect(await db.collection("core_unit_events").countDocuments()).toBe(ROUNDS * 2);
    for (let round = 0; round < ROUNDS; round++) {
      for (const n of [1, 2]) expect(await db.collection("pm_rental_units").countDocuments({ unitId: unit(round, n) })).toBe(1);
    }
  });

  it("the index is the last word: a second open row written past the service is refused", async () => {
    await tick(0);
    const pastTheService = () => prisma.pmBuildingAttachment.create({ data: { companyId, buildingId: building(0).toHexString(), effectiveFrom: d("2026-02-01"), effectiveTo: null, openSlot: "OPEN" } });
    await expect(pastTheService()).rejects.toThrow(/Unique constraint|E11000/);
    // The service's own second tick, in sequence, is the rule's refusal as before.
    await expect(tick(0)).rejects.toMatchObject({ code: "ALREADY_ATTACHED" });
    expect(await db.collection("pm_building_attachments").countDocuments({ buildingId: building(0) })).toBe(1);
    // Ending (which frees the slot) reads PM's money and is proven on the in-memory client: building-attachment.guard.test.ts.
  });
});
