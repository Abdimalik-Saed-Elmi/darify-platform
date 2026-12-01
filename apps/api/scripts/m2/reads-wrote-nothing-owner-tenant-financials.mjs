#!/usr/bin/env node
/*
 * M2 lane `m2-owner-tenant-financials` - DID THE COMPARATOR'S READS WRITE ANYTHING? (m2-inventory's probe, this lane's model set)
 *
 * A second comparator run "against the same databases" is only a stability proof if the first run
 * left them as it found them. So this measures, after the comparator runs:
 *
 *   - the MongoDB side: every collection of the model set (model-set-owner-tenant-financials.txt, collection names
 *     read out of the MongoDB client's own DMMF), sha256 over its documents in _id order (canonical
 *     EJSON), compared with the lane's own source copy the MongoDB side was loaded from;
 *   - the PostgreSQL side is measured by the runbook itself (the same in-PostgreSQL measure.sql) and
 *     compared with `cmp` against the post-load measurement.
 *
 *   node reads-wrote-nothing-owner-tenant-financials.mjs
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
const { Prisma } = require("@prisma/client");
const MODELS = fs
  .readFileSync(path.join(HERE, "model-set-owner-tenant-financials.txt"), "utf8")
  .split(/\r?\n/)
  .map((s) => s.trim())
  .filter((s) => s && !s.startsWith("#"));
const collOf = new Map(Prisma.dmmf.datamodel.models.map((m) => [m.name, m.dbName || m.name]));
const URL = process.env.M2_MONGO_URL;
const SRC_DB = process.env.AB_SOURCE_MONGO_DB;
const SIDE_DB = process.env.AB_MONGO_DB;
if (!URL || !SRC_DB || !SIDE_DB) {
  console.error("READS-WROTE-NOTHING CANNOT ANSWER: M2_MONGO_URL, AB_SOURCE_MONGO_DB and AB_MONGO_DB must all be set");
  process.exit(2);
}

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
for (const model of MODELS) {
  const coll = collOf.get(model);
  if (!coll) {
    console.error(`READS-WROTE-NOTHING CANNOT ANSWER: the MongoDB client has no model ${model}`);
    process.exit(2);
  }
  const a = await digest(SRC_DB, coll);
  const b = await digest(SIDE_DB, coll);
  const same = a.n === b.n && a.sha === b.sha;
  if (!same) moved++;
  console.log(`${same ? "same " : "MOVED"} ${model} source-copy=${a.n} mongo-side=${b.n} sha256=${b.sha}`);
}
await client.close();
console.log(`MongoDB collections moved by the comparator's reads: ${moved} of ${MODELS.length}`);
process.exit(moved === 0 ? 0 : 1);
