#!/usr/bin/env node
/*
 * M2 (m2-associations) - THE SEED, MADE REPRODUCIBLE.
 *
 * seed-associations.mjs writes through the application's own routes, and the application mints new
 * ObjectIds and new timestamps every time it runs. Those ids appear in request names (a receipt is
 * asked for by its payment's id) and in the declared differences' content, so a live re-seed would
 * move every pinned class without anything about the comparison having changed. So the seed is run
 * ONCE, and what it wrote is CAPTURED here, document for document, and every later run applies the
 * captured documents instead of re-running the seed:
 *
 *   capture  read the lane's seeded copy and the shared source (READ-ONLY) and write every document
 *            that is NEW or DIFFERENT in the copy, whole, as canonical EJSON with `_id`s preserved.
 *            A source document MISSING from the copy fails the capture: nothing is hard-deleted.
 *   apply    upsert every captured document into a fresh source copy, then read each one back and
 *            require it to EQUAL the captured document (canonical EJSON). The copy is then the seeded
 *            copy, byte for byte, and its sha256 is printed.
 *
 *   node scripts/m2/seed-delta-associations.mjs capture <delta.ejson>
 *   node scripts/m2/seed-delta-associations.mjs apply   <delta.ejson>
 *
 * Environment: M2_SOURCE_MONGO_URI/_DB (read only), M2_LANE_MONGO_URI, M2_LANE_MONGO_SRC_DB.
 * 0 = done and verified; 1 = a document did not land or a source document vanished; 2 = cannot answer.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { MongoClient, BSON } = require('mongodb');
const { EJSON } = BSON;

const [mode, file] = process.argv.slice(2);
const SRC_URI = process.env.M2_SOURCE_MONGO_URI || 'mongodb://127.0.0.1:27017';
const SRC_DB = process.env.M2_SOURCE_MONGO_DB || 'sukaan_b23_test';
const LANE_URI = process.env.M2_LANE_MONGO_URI;
const LANE_DB = process.env.M2_LANE_MONGO_SRC_DB;
if (!['capture', 'apply'].includes(mode) || !file || !LANE_URI || !LANE_DB) {
  console.error('SEED-DELTA CANNOT ANSWER: usage capture|apply <file>, with M2_LANE_MONGO_URI and M2_LANE_MONGO_SRC_DB set');
  process.exit(2);
}
if (LANE_DB === SRC_DB || /:27017\b/.test(LANE_URI)) {
  console.error('SEED-DELTA CANNOT ANSWER: the lane copy names the shared source; refusing');
  process.exit(2);
}
const canon = (d) => EJSON.stringify(d, { relaxed: false });
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

const lane = new MongoClient(LANE_URI);
await lane.connect();
const ldb = lane.db(LANE_DB);
try {
  if (mode === 'capture') {
    const src = new MongoClient(SRC_URI);
    await src.connect();
    const sdb = src.db(SRC_DB);
    const out = {};
    let vanished = 0;
    for (const name of (await ldb.listCollections({ type: 'collection' }, { nameOnly: true }).toArray()).map((c) => c.name).sort()) {
      const seeded = await ldb.collection(name).find({}).sort({ _id: 1 }).toArray();
      const original = new Map((await sdb.collection(name).find({}).toArray()).map((d) => [canon(d._id), canon(d)]));
      const seededIds = new Set(seeded.map((d) => canon(d._id)));
      for (const k of original.keys()) if (!seededIds.has(k)) { vanished++; console.error(`VANISHED: ${name} ${k}`); }
      const changed = seeded.filter((d) => original.get(canon(d._id)) !== canon(d));
      if (changed.length) out[name] = changed;
    }
    await src.close();
    if (vanished) {
      console.error(`SEED-DELTA FAIL: ${vanished} source document(s) are missing from the seeded copy`);
      process.exit(1);
    }
    const text = `${EJSON.stringify(out, null, 1, { relaxed: false })}\n`;
    fs.writeFileSync(file, text);
    for (const [n, docs] of Object.entries(out)) console.log(`${n}|${docs.length}`);
    console.log(`captured ${Object.values(out).reduce((a, d) => a + d.length, 0)} document(s) in ${Object.keys(out).length} collection(s); sha256 ${sha(text)}`);
  } else {
    const text = fs.readFileSync(file, 'utf8');
    const delta = EJSON.parse(text, { relaxed: false });
    let bad = 0;
    let n = 0;
    for (const [name, docs] of Object.entries(delta)) {
      for (const d of docs) {
        await ldb.collection(name).replaceOne({ _id: d._id }, d, { upsert: true });
        const back = await ldb.collection(name).findOne({ _id: d._id });
        n++;
        if (canon(back) !== canon(d)) { bad++; console.error(`DID NOT LAND: ${name} ${canon(d._id)}`); }
      }
      console.log(`${name}|${docs.length}|applied and read back`);
    }
    if (bad) {
      console.error(`SEED-DELTA FAIL: ${bad} document(s) read back different from the captured delta`);
      process.exit(1);
    }
    console.log(`applied ${n} document(s) from ${file} (sha256 ${sha(text)}), every one read back equal`);
  }
} catch (e) {
  console.error(`SEED-DELTA CANNOT ANSWER: ${e.message}`);
  process.exit(2);
} finally {
  await lane.close();
}
