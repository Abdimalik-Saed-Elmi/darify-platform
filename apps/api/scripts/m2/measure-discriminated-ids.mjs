#!/usr/bin/env node
/*
 * M2 (worker `m2-pos`) - A POLYMORPHIC ID COLUMN'S MAP, MEASURED FROM THE DATA, VALUE BY VALUE.
 *
 * For each declared (collection, idField, discriminatorField) it takes EVERY document - not a
 * sample - and asks every collection in the database which one holds that id as its `_id`. The
 * output is, per discriminator value: how many ids, and how many landed in which collection. A
 * value whose ids land in two collections, or in none, is printed as such and the exit code is 1:
 * the map for that value cannot be declared from this data.
 *
 *   AB_MONGO_URL=mongodb://host/db node measure-discriminated-ids.mjs Coll.idField:byField [...]
 *
 * Why every document: the hrm lane sampled one id per value and declared SHOP_SALE -> PosSale. A
 * sample cannot see a value whose ids are split across two tables.
 */
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(HERE, "..", "..", "package.json"));
const { MongoClient } = require("mongodb");

const url = process.env.AB_MONGO_URL;
if (!url) { console.error("AB_MONGO_URL is not set (it must carry a database name)"); process.exit(2); }
const specs = process.argv.slice(2);
if (!specs.length) { console.error("usage: measure-discriminated-ids.mjs Coll.idField:byField ..."); process.exit(2); }

const client = new MongoClient(url);
await client.connect();
const db = client.db();
const names = (await db.listCollections().toArray()).map((c) => c.name).sort();
// every _id in the database -> the collection(s) holding it
const home = new Map();
for (const n of names) {
  for await (const d of db.collection(n).find({}, { projection: { _id: 1 } })) {
    const k = String(d._id);
    if (!home.has(k)) home.set(k, []);
    home.get(k).push(n);
  }
}
const out = {};
let bad = 0;
for (const spec of specs) {
  const [left, by] = spec.split(":");
  const [coll, field] = left.split(".");
  const perValue = new Map();
  for await (const d of db.collection(coll).find({})) {
    const kind = String(d[by] ?? "(absent)");
    if (!perValue.has(kind)) perValue.set(kind, { ids: 0, nullIds: 0, homes: {} });
    const v = perValue.get(kind);
    if (d[field] == null) { v.nullIds++; continue; }
    v.ids++;
    const h = (home.get(String(d[field])) || ["(NO COLLECTION HOLDS IT)"]).join("+");
    v.homes[h] = (v.homes[h] || 0) + 1;
  }
  out[spec] = {};
  for (const [kind, v] of [...perValue.entries()].sort()) {
    const homes = Object.keys(v.homes);
    const single = homes.length === 1 && !homes[0].includes("(") && !homes[0].includes("+");
    if (v.ids > 0 && !single) bad++;
    out[spec][kind] = { ...v, declarable: v.ids === 0 ? "no id to measure" : single ? homes[0] : "NOT DECLARABLE" };
  }
}
await client.close();
process.stdout.write(JSON.stringify(out, null, 2) + "\n");
process.exit(bad ? 1 : 0);
