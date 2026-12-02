/*
 * M2 ticket 59 - ONE AFFECTED MOUNT, BOOTED: GET /api/v1/admin/inventory/items on both harness sides
 * (m2-inventory mount, lane 27411 m2_iis_mongo / m2_iis_pg loaded from the PLANTED copy).
 *
 * The route calls ensureStockSetup -> mapLegacyItemUnits, which reads SaleProduct and InventoryItem
 * through nullOrUnsetArms("baseUnitId", <model>) - BROKEN-81-CAUSES A2, 500 on PostgreSQL before the port.
 * The planted copy holds, per model, one document with baseUnitId ABSENT and one with it NULL. The
 * probe counts "no base unit" rows on each side BEFORE and AFTER the request: the filter selected the
 * planted rows iff the count falls to 0 on that side. (It is a write path - mapLegacyItemUnits assigns
 * a unit - on this lane's own scratch databases.)
 *
 * Usage: node scripts/m2/probe-inline-isset-boot.cjs <apps/api path> <mongoBase> <pgBase>
 * Exit 0 = both sides 200 AND every planted row selected on both sides; 1 otherwise; 2 = could not run.
 */
const API = process.argv[2];
const [MONGO_BASE, PG_BASE] = [process.argv[3], process.argv[4]];
const { MongoClient } = require(API + "/node_modules/mongodb");
const { PrismaClient } = require(API + "/node_modules/.prisma/client-postgres");

(async () => {
  const m = new MongoClient("mongodb://127.0.0.1:27411/?replicaSet=m2iis");
  await m.connect();
  const mdb = m.db("m2_iis_mongo");
  const pg = new PrismaClient({ datasourceUrl: "postgresql://sukaan:sukaan@localhost:5432/m2_iis_pg" });
  const company = await mdb.collection("Company").findOne({});
  const legacy = company._id.toHexString();
  const pgCompany = (await pg.$queryRawUnsafe("select id from company where legacy_id = $1", legacy))[0];
  const count = async () => ({
    mongo: {
      SaleProduct: await mdb.collection("SaleProduct").countDocuments({ $or: [{ baseUnitId: null }, { baseUnitId: { $exists: false } }] }),
      InventoryItem: await mdb.collection("InventoryItem").countDocuments({ $or: [{ baseUnitId: null }, { baseUnitId: { $exists: false } }] }),
    },
    postgres: {
      SaleProduct: Number((await pg.$queryRawUnsafe("select count(*)::int as n from sale_product where base_unit_id is null"))[0].n),
      InventoryItem: Number((await pg.$queryRawUnsafe("select count(*)::int as n from inventory_item where base_unit_id is null"))[0].n),
    },
  });
  const before = await count();
  const get = async (base, companyId) => {
    const r = await fetch(`${base}/api/v1/admin/inventory/items`, {
      headers: { "x-harness-company-id": companyId, "x-harness-user-role": "ADMIN" },
    });
    const text = await r.text();
    return { status: r.status, bodyHead: text.slice(0, 300) };
  };
  const mongo = await get(MONGO_BASE, legacy);
  const postgres = await get(PG_BASE, pgCompany.id);
  const after = await count();
  const selectedAll = Object.values(after).every((s) => Object.values(s).every((n) => n === 0));
  const plantedPresent = Object.values(before).every((s) => Object.values(s).every((n) => n >= 2));
  const out = {
    note: "COMPUTED by scripts/m2/probe-inline-isset-boot.cjs. 'no base unit' = null or absent (Mongo) / NULL (PostgreSQL).",
    company: { mongo: legacy, postgres: pgCompany.id },
    noBaseUnitBefore: before,
    request: "GET /api/v1/admin/inventory/items",
    mongo,
    postgres,
    noBaseUnitAfter: after,
    plantedPresent,
    selectedAll,
    verdict: mongo.status === 200 && postgres.status === 200 && plantedPresent && selectedAll ? "PASS" : "FAIL",
  };
  console.log(JSON.stringify(out, null, 2));
  await m.close();
  await pg.$disconnect();
  process.exit(out.verdict === "PASS" ? 0 : 1);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
