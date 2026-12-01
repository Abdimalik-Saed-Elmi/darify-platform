#!/usr/bin/env node
/*
 * M2 lane `m2-inventory` - DID THE COMPARATOR'S READS WRITE ANYTHING?
 *
 * Three of this lane's GET handlers write on read: getInventoryItems and getInventoryItemById call
 * ensureStockSetup, and /:itemId, /batches and /history call openLegacySupplyIfNeeded. A second
 * comparator run "against the same databases" is only a stability proof if the first run left them
 * as it found them - or if what it changed is named. So this measures, after the comparator runs:
 *
 *   - the MongoDB side: every collection of the model set, sha256 over its documents in _id order
 *     (canonical EJSON), compared with the lane's own source copy it was loaded from;
 *   - the PostgreSQL side is measured by the runbook itself (the same in-PostgreSQL measure.sql) and
 *     compared with `cmp` against the post-load measurement.
 *
 *   node reads-wrote-nothing-inventory.mjs
 *   exit 0 = no MongoDB collection moved; 1 = one did, and it is named; 2 = could not answer.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(HERE, "..", "..", "package.json"));
const { MongoClient, BSON } = require("mongodb");
const SET = JSON.parse(fs.readFileSync(path.join(HERE, "model-set-inventory.json"), "utf8"));
const URL = process.env.M2_MONGO_URL || "mongodb://127.0.0.1:27311/?replicaSet=m2inv";
const SRC_DB = process.env.M2_LANE_MONGO_SRC_DB || "m2_inventory_src";
const SIDE_DB = process.env.M2_MONGO_DB || "m2_inventory_mongo";

let client;
try {
  client = new MongoClient(URL);
  await client.connect();
} catch (e) {
  console.error(`READS-WROTE-NOTHING CANNOT ANSWER: ${e.message}`);
  process.exit(2);
}
let moved = 0;
const digest = async (db, coll) => {
  const docs = await client.db(db).collection(coll).find({}).sort({ _id: 1 }).toArray();
  return { n: docs.length, sha: crypto.createHash("sha256").update(BSON.EJSON.stringify(docs, { relaxed: false })).digest("hex") };
};
for (const model of SET.models) {
  const a = await digest(SRC_DB, model);
  const b = await digest(SIDE_DB, model);
  const same = a.n === b.n && a.sha === b.sha;
  if (!same) moved++;
  console.log(`${same ? "same " : "MOVED"} ${model} source-copy=${a.n} mongo-side=${b.n} sha256=${b.sha}`);
}
await client.close();
console.log(`MongoDB collections moved by the comparator's reads: ${moved} of ${SET.models.length}`);
process.exit(moved === 0 ? 0 : 1);
