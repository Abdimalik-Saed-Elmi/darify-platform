#!/usr/bin/env node
/*
 * P2-12 (#110) - THE PLANT THAT LETS SalesInventoryItem.effectiveTo BE MEASURED.
 *
 * `sukaan_b23_test` holds 0 SalesInventoryItem rows, so "what does the import write where MongoDB never wrote
 * effectiveTo" cannot be read off the fixture (plant-isset-source.mjs plants on documents that exist; here none do).
 * This inserts six documents into a LANE COPY of the source, never the fixture: on the first six fixture Units (by
 * _id) of the copy's first Company, with fixed `_id`s (ticket 69's lesson: two builds must be comparable), holding the
 * three states activeInventoryItem's filter distinguishes:
 *   6b12...01, 6b12...02  effectiveTo KEY ABSENT  (the pre-backfill shape a legacy writer could leave)
 *   6b12...03             effectiveTo an EXPLICIT null
 *   6b12...04..06         effectiveTo a date
 * Each is read back with the raw driver - the only reader that tells ABSENT from null - and the census of the
 * three states is printed and written to --out. Exit 0 only when all six landed by value.
 *
 * Usage: node scripts/m2/plant-sales-inventory-items.mjs --url=<mongodb url, no db> --db=<lane copy> --out=<json>
 */
import { createRequire } from "node:module";
import fs from "node:fs";

const require = createRequire(import.meta.url);
const { MongoClient, ObjectId } = require("mongodb");

const flag = (n) => {
  const a = process.argv.find((x) => x.startsWith(`--${n}=`));
  return a ? a.slice(n.length + 3) : null;
};
const URL = flag("url");
const DB = flag("db");
const OUT = flag("out");
if (!URL || !DB || !OUT) {
  console.error("usage: --url= --db= --out=");
  process.exit(2);
}
if (DB === "sukaan_b23_test") {
  console.error("refusing to plant into the shared fixture: give the lane copy");
  process.exit(2);
}

const client = new MongoClient(URL, { serverSelectionTimeoutMS: 8000 });
await client.connect();
const db = client.db(DB);
const company = await db.collection("Company").find({}, { projection: { _id: 1 } }).sort({ _id: 1 }).limit(1).next();
if (!company) {
  console.error("the lane copy holds no Company");
  process.exit(2);
}
const units = await db.collection("Unit").find({ companyId: company._id }, { projection: { _id: 1 } }).sort({ _id: 1 }).limit(6).toArray();
if (units.length < 6) {
  console.error(`the lane copy holds ${units.length} Units of the first Company; six are needed`);
  process.exit(2);
}
const coll = db.collection("sales_inventory_items");
if ((await coll.countDocuments({})) !== 0) {
  console.error("sales_inventory_items is not empty on the lane copy; this plant starts from the fixture's 0 rows");
  process.exit(2);
}
const day = (s) => new Date(`${s}T00:00:00.000Z`);
const STATES = ["ABSENT", "ABSENT", "NULL", "set", "set", "set"];
const docs = STATES.map((state, i) => {
  const d = {
    _id: new ObjectId(`6b1200000000000000000${String(i + 1).padStart(3, "0")}`),
    companyId: company._id,
    unitId: units[i]._id,
    effectiveFrom: day("2026-01-01"),
    attachedByUserId: null,
    detachedByUserId: null,
    createdAt: day("2026-01-01"),
    updatedAt: day("2026-01-01"),
  };
  if (state === "NULL") d.effectiveTo = null;
  if (state === "set") d.effectiveTo = day(`2026-0${i}-15`);
  return d;
});
await coll.insertMany(docs);

const cls = (d) => (!("effectiveTo" in d) ? "ABSENT" : d.effectiveTo === null ? "NULL" : "set");
const back = await coll.find({}).sort({ _id: 1 }).toArray();
const landed = back.map((d, i) => ({ _id: String(d._id), unitId: String(d.unitId), planted: STATES[i], read: cls(d), landedByValue: cls(d) === STATES[i] }));
const census = back.reduce((m, d) => ({ ...m, [cls(d)]: (m[cls(d)] || 0) + 1 }), {});
const ok = landed.length === 6 && landed.every((l) => l.landedByValue);
fs.writeFileSync(OUT, JSON.stringify({ note: "WRITTEN by scripts/m2/plant-sales-inventory-items.mjs", db: DB, companyId: String(company._id), census, documents: landed, verdict: ok ? "LANDED" : "NOT-LANDED" }, null, 2) + "\n");
console.log(`SalesInventoryItem.effectiveTo plant on ${DB}: ${JSON.stringify(census)} - ${ok ? "LANDED" : "NOT-LANDED"}`);
await client.close();
process.exit(ok ? 0 : 1);
