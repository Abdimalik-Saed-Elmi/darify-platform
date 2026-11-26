#!/usr/bin/env node
/*
 * M2 (worker `m2-sales-settings`) - A WHOLE-DATABASE DOCUMENT COPY, `_id`s and INDEXES preserved.
 *
 * Step 0 of this lane's fixture: `sukaan_b23_test` on the shared mongod is copied, every collection
 * and every index, into `m2ss_source` on the lane's own mongod. The seed
 * (scripts/m2/seed-sales-settings.mjs) then drives the application's own write routes against the
 * copy. The INDEXES matter and are why this is not `insertMany` alone: the application's unique
 * indexes are what refuse a second open sales period for a Unit, and a seed run against a copy
 * without them would let the fixture hold rows the old system could never have written.
 *
 * The target database is DROPPED first: this is a fresh copy by construction, never a merge.
 *
 *   node scripts/m2/copy-source-database.mjs
 *
 * Environment: M2_SOURCE_MONGO_URL / M2_SOURCE_MONGO_DB (read-only), M2_SEED_MONGO_URL /
 * M2_SEED_MONGO_DB (dropped and rewritten). Prints JSON; exit 0 only if every collection's count
 * in the target equals the source's.
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { MongoClient } = require("mongodb");

const SRC_URL = process.env.M2_SOURCE_MONGO_URL || "mongodb://127.0.0.1:27017/?directConnection=true";
const SRC_DB = process.env.M2_SOURCE_MONGO_DB || "sukaan_b23_test";
const DST_URL = process.env.M2_SEED_MONGO_URL || "mongodb://127.0.0.1:27224/?replicaSet=m2ss&directConnection=true";
const DST_DB = process.env.M2_SEED_MONGO_DB || "m2ss_source";

if (SRC_URL === DST_URL && SRC_DB === DST_DB) {
  console.error("COPY-SOURCE STOP: the source and the target are the same database");
  process.exit(2);
}

const s = new MongoClient(SRC_URL);
const t = new MongoClient(DST_URL);
await s.connect();
await t.connect();
const sdb = s.db(SRC_DB);
const tdb = t.db(DST_DB);
await tdb.dropDatabase();

const out = { source: `${SRC_DB}`, target: `${DST_DB}`, collections: 0, documents: 0, indexes: 0, mismatches: [] };
const collections = (await sdb.listCollections().toArray()).filter((c) => c.type !== "view").sort((a, b) => a.name.localeCompare(b.name));
for (const c of collections) {
  const docs = await sdb.collection(c.name).find().toArray();
  await tdb.createCollection(c.name);
  if (docs.length) await tdb.collection(c.name).insertMany(docs);
  for (const idx of await sdb.collection(c.name).indexes()) {
    if (idx.name === "_id_") continue;
    const { key, v: _v, ns: _ns, ...options } = idx;
    await tdb.collection(c.name).createIndex(key, options);
    out.indexes += 1;
  }
  const landed = await tdb.collection(c.name).countDocuments();
  if (landed !== docs.length) out.mismatches.push({ collection: c.name, source: docs.length, target: landed });
  out.collections += 1;
  out.documents += docs.length;
}
await s.close();
await t.close();
console.log(JSON.stringify(out, null, 1));
process.exit(out.mismatches.length ? 1 : 0);
