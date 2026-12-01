#!/usr/bin/env node
/*
 * M2 lane `m2-settings` (copied from reads-wrote-nothing-inventory.mjs on m2-inventory, with ONE
 * correction) - DID THE COMPARATOR'S READS WRITE ANYTHING?
 *
 * Two of this lane's GET handlers can write on read: GET /global/settings/email-templates calls
 * ensureDefaultPlatformEmailTemplates (services/integration/platform-email-template.service.ts:168),
 * which creates the defaults when none exist and REWRITES a stored default whose body lacks the
 * current version marker; and every /global/settings/integrations/* GET calls
 * getOrCreatePlatformIntegrationSettings, which creates the singleton row when none exists. A
 * second comparator run "against the same databases" is only a stability proof if the first run
 * left them as it found them - or if what it changed is named. So this measures, after the
 * comparator runs:
 *
 *   - the MongoDB side: every collection of the model set, sha256 over its documents in _id order
 *     (canonical EJSON), compared with the lane's own source copy it was loaded from;
 *   - the PostgreSQL side is measured by the runbook itself (the same in-PostgreSQL measure.sql) and
 *     compared with `cmp` against the post-load measurement.
 *
 * THE CORRECTION: the inventory copy digested `collection(<model name>)`. That is right only where
 * the collection IS the model name. PlatformEmailTemplate lives in `platform_email_templates`, so
 * the model-name read would digest two EMPTY collections and print "same" for the one table this
 * lane most needs to watch. The collection name is taken here from the generated MongoDB client's
 * own `dbName`, as mongo-collections-of-models.mjs takes it, and an empty pair is printed as
 * `empty` rather than `same`, because two empty reads prove nothing about which collection was read.
 *
 *   node reads-wrote-nothing-settings.mjs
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
const { Prisma: MongoPrisma } = require("@prisma/client");
const SET = JSON.parse(fs.readFileSync(path.join(HERE, "model-set-settings.json"), "utf8"));
const URL = process.env.M2_MONGO_URL || "mongodb://127.0.0.1:27321/?replicaSet=m2set";
const SRC_DB = process.env.M2_LANE_MONGO_SRC_DB || "m2_settings_src";
const SIDE_DB = process.env.M2_MONGO_DB || "m2_settings_mongo";
const collectionOf = new Map(MongoPrisma.dmmf.datamodel.models.map((m) => [m.name, m.dbName || m.name]));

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
  const coll = collectionOf.get(model);
  if (!coll) {
    console.error(`READS-WROTE-NOTHING CANNOT ANSWER: the generated MongoDB client has no model ${model}`);
    process.exit(2);
  }
  const a = await digest(SRC_DB, coll);
  const b = await digest(SIDE_DB, coll);
  if (a.n === 0 && b.n === 0) {
    console.log(`empty ${model} (${coll}) source-copy=0 mongo-side=0`);
    continue;
  }
  const same = a.n === b.n && a.sha === b.sha;
  if (!same) moved++;
  console.log(`${same ? "same " : "MOVED"} ${model} (${coll}) source-copy=${a.n} mongo-side=${b.n} sha256=${b.sha}`);
}
await client.close();
console.log(`MongoDB collections moved by the comparator's reads: ${moved} of ${SET.models.length}`);
process.exit(moved === 0 ? 0 : 1);
