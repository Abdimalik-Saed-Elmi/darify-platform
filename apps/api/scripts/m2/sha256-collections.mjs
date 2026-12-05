#!/usr/bin/env node
/*
 * TICKET 78 — THE UNTOUCHED-COLLECTION CHECKSUM (the Phase 0 step-8/9 precedent).
 *
 * "The backfill only writes the 247 sites it claims" is an assertion until the collections it
 * does NOT claim are shown byte-identical across the whole run. This takes a sha256 per
 * collection over canonical EJSON of every document, sorted by `_id` so the hash cannot move
 * with a storage-order change that is not a content change.
 *
 *   node scripts/m2/sha256-collections.mjs <mongoUrl> <db> [out.json]
 *
 * It only READS. Verdict is the exit code: 0 taken, 2 could not answer.
 */
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { MongoClient } from "mongodb";
import { EJSON } from "bson";

const [url, dbName, outJson] = process.argv.slice(2);
if (!url || !dbName) { console.error("usage: <mongoUrl> <db> [out.json]"); process.exit(2); }

const client = new MongoClient(url);
try {
  await client.connect();
  const db = client.db(dbName);
  const names = (await db.listCollections().toArray()).map((c) => c.name).sort();
  const out = {};
  for (const name of names) {
    const docs = await db.collection(name).find({}).sort({ _id: 1 }).toArray();
    const h = createHash("sha256");
    for (const d of docs) h.update(EJSON.stringify(d, { relaxed: false }));
    out[name] = { documents: docs.length, sha256: h.digest("hex") };
  }
  /* A checksum set over NO collection compares equal to any other empty set, so every judge above
   * it would pass vacuously. Measured, in this ticket's own tooling: see ejson-backup-database.mjs. */
  if (!names.length) { console.error(`CHECKSUMS CANNOT ANSWER: ${dbName} names no collection.`); process.exit(2); }
  const report = { verdict: "CHECKSUMS TAKEN", db: dbName, collections: names.length, collection: out };
  const text = JSON.stringify(report, null, 1);
  if (outJson) writeFileSync(outJson, text); else console.log(text);
  console.error(`CHECKSUMS TAKEN: ${names.length} collections of ${dbName}`);
  process.exit(0);
} catch (e) {
  console.error("CHECKSUMS CANNOT ANSWER: " + String(e.message || e).split("\n")[0]);
  process.exit(2);
} finally { await client.close().catch(() => {}); }
