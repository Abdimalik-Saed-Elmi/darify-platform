import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient, type Prisma } from "@prisma/client";
import { BSON, MongoClient, type Db as MongoDb } from "mongodb";
import { sharedPrismaClientOptions } from "@/lib/prisma-client-options";
import { companySelfPersonId, ensureCompanySelfPerson } from "@/business/core/person.service";

/**
 * Brief 16 P3-A (A1), against a REAL local mongod (synthetic data only): the Company's own Person is
 * one per Company however many requests ask for it at the same moment. The guarantee is the `_id`
 * index every collection has (the Person is created under an id fixed by the Company's id), which the
 * FakePrisma does not hold, so it is proved here.
 * Runs only when TIER2_INDEX_TEST_URL is set, and only against 127.0.0.1 (the switch the other
 * *.mongo.test.ts files use), e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27148/?replicaSet=rs0&directConnection=true npx vitest run src/business/core/person-company-self.mongo.test.ts
 * It uses its own database (b16_p3a_company_self_test). No index is built: none is needed.
 */
const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "b16_p3a_company_self_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);
type Tx = Prisma.TransactionClient;

const ROUNDS = 5;
const AT_ONCE = 8;
const company = () => new BSON.ObjectId().toHexString();

describe.skipIf(!local)("the Company's own Person under concurrent requests, on a real mongod (brief 16 P3-A)", { timeout: 180_000 }, () => {
  let mc: MongoClient;
  let raw: MongoDb;
  let db: PrismaClient;

  beforeAll(async () => {
    mc = new MongoClient(URL!);
    await mc.connect();
    raw = mc.db(DB);
    await raw.dropDatabase();
    // Transactions cannot create a collection on every server version: create it up front.
    await raw.createCollection("core_persons");
    db = new PrismaClient({ ...sharedPrismaClientOptions, datasourceUrl: URL!.replace(/\/(\?|$)/, `/${DB}$1`) });
  });
  afterAll(async () => {
    await db?.$disconnect();
    await raw?.dropDatabase();
    await mc?.close();
  });

  const selfRows = (companyId: string) => raw.collection("core_persons").find({ companyId: new BSON.ObjectId(companyId), isCompanySelf: true }).toArray();

  it("eight requests at once, outside a transaction (as the controllers call it): every one returns the same Person, and one row exists", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const C = company();
      const ids = await Promise.all(Array.from({ length: AT_ONCE }, () => ensureCompanySelfPerson(db as unknown as Tx, { companyId: C, name: "Hamar Homes" })));
      expect(new Set(ids).size).toBe(1);
      expect(ids[0]).toBe(companySelfPersonId(C));
      const rows = await selfRows(C);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ kind: "ORGANISATION", origin: "RECORDED", isCompanySelf: true, name: "Hamar Homes", isDeleted: false });
    }
  });

  it("two transactions at once: at least one commits, a refused one wrote nothing, and one row exists", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const C = company();
      const results = await Promise.allSettled(
        [0, 1].map(() => db.$transaction((tx) => ensureCompanySelfPerson(tx, { companyId: C, name: "Hamar Homes" }), { maxWait: 10_000, timeout: 30_000 })),
      );
      const ok = results.filter((r): r is PromiseFulfilledResult<string> => r.status === "fulfilled");
      expect(ok.length).toBeGreaterThanOrEqual(1);
      for (const r of ok) expect(r.value).toBe(companySelfPersonId(C));
      expect(await selfRows(C)).toHaveLength(1);
      // Asked again afterwards, by anyone: the same Person.
      expect(await ensureCompanySelfPerson(db as unknown as Tx, { companyId: C, name: "Hamar Homes" })).toBe(companySelfPersonId(C));
    }
  });

  it("a Company whose own Person the backfill wrote keeps that one", async () => {
    const C = company();
    const old = await db.person.create({ data: { companyId: C, origin: "BACKFILL_COMPANY", kind: "ORGANISATION", isCompanySelf: true, name: "Hamar Homes" }, select: { id: true } });
    const ids = await Promise.all(Array.from({ length: AT_ONCE }, () => ensureCompanySelfPerson(db as unknown as Tx, { companyId: C, name: "Hamar Homes" })));
    expect(new Set(ids)).toEqual(new Set([old.id]));
    expect(await selfRows(C)).toHaveLength(1);
  });
});
