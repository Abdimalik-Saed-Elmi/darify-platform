#!/usr/bin/env node
/*
 * M2 (worker `m2-sales-settings`) - THE MONGODB SIDE'S ROW COUNTS AND CHECKSUMS, PER COLLECTION.
 *
 * The PostgreSQL side is measured inside PostgreSQL (render-measure.mjs: count and sha256 over
 * every row's `to_jsonb(row)::text`). This is the same measurement for the MongoDB side, so that
 * "did a GET write?" can be asked of BOTH databases with a before and an after, and a plant can be
 * shown to have moved exactly one collection and then returned it exactly.
 *
 * One line per collection, sorted by name:  <collection>|<documents>|<sha256>
 * The sha256 is over the canonical Extended JSON of every document, in `_id` order.
 *
 *   node scripts/m2/measure-mongo.mjs > before.txt
 *
 * Environment: AB_MONGO_URL (the lane's MongoDB side, WITH a database name).
 */
import { createHash } from "node:crypto";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { MongoClient } = require("mongodb");
const { EJSON } = require("bson");

const URL_ = process.env.AB_MONGO_URL || "mongodb://127.0.0.1:27224/m2_sales_settings_mongo?replicaSet=m2ss&directConnection=true";
const client = new MongoClient(URL_);
await client.connect();
const db = client.db();
const names = (await db.listCollections().toArray()).filter((c) => c.type !== "view").map((c) => c.name).sort();
for (const name of names) {
  const h = createHash("sha256");
  let n = 0;
  for await (const doc of db.collection(name).find({}).sort({ _id: 1 })) {
    h.update(EJSON.stringify(doc, { relaxed: false }));
    h.update("\n");
    n += 1;
  }
  process.stdout.write(`${name}|${n}|${h.digest("hex")}\n`);
}
await client.close();
