#!/usr/bin/env node
/*
 * M2 (m2-core-admin) — TAKE THIS LANE'S OWN COPY OF THE SOURCE, so the lane owns its source too.
 *
 * Q5's rule, applied to databases: a worker owns its own. This lane is given its own mongod (port
 * 27201, its own --dbpath) and the shared mongod on 27017 is not to be written to or stopped. So
 * the source database the fixture loads FROM is this lane's own copy, taken once, by an exact
 * document copy with `_id`s preserved:
 *
 *   READ  mongodb://127.0.0.1:27017/<source>      one find() per collection, and nothing else
 *   WRITE mongodb://127.0.0.1:27201/<target>      this lane's own mongod, its own dbpath
 *
 * The copy is asserted to have landed by a count read back from the TARGET for every collection,
 * and a mismatch exits non-zero: a lane whose source is not the source it says it is would make
 * every comparison below it meaningless.
 *
 *   node scripts/m2/copy-source-collections.mjs Collection [Collection ...]
 *
 * Environment: M2_SOURCE_MONGO_URI/_DB (read), M2_LANE_MONGO_URI/_SRC_DB (write).
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { MongoClient } = require('mongodb');

const SRC_URI = process.env.M2_SOURCE_MONGO_URI || 'mongodb://127.0.0.1:27017';
const SRC_DB = process.env.M2_SOURCE_MONGO_DB || 'sukaan_b23_test';
const LANE_URI = process.env.M2_LANE_MONGO_URI || 'mongodb://127.0.0.1:27201';
const LANE_DB = process.env.M2_LANE_MONGO_SRC_DB || 'm2_core_admin_src';

const collections = process.argv.slice(2);
if (!collections.length) {
  console.error('COPY-SOURCE: no collections named; this would report success having copied nothing');
  process.exit(2);
}
if (SRC_URI === LANE_URI && SRC_DB === LANE_DB) {
  console.error('COPY-SOURCE: source and target are the same database; refusing');
  process.exit(2);
}

const src = new MongoClient(SRC_URI);
const lane = new MongoClient(LANE_URI);
await src.connect();
await lane.connect();
let bad = 0;
try {
  const from = src.db(SRC_DB);
  const to = lane.db(LANE_DB);
  console.log(`# read ${SRC_URI}/${SRC_DB} -> write ${LANE_URI}/${LANE_DB}`);
  for (const name of collections) {
    const docs = await from.collection(name).find({}).toArray();
    await to.collection(name).deleteMany({});
    if (docs.length) await to.collection(name).insertMany(docs);
    const readBack = await to.collection(name).countDocuments();
    const ok = readBack === docs.length;
    if (!ok) bad += 1;
    console.log(`${name}|read=${docs.length}|wroteAndReadBack=${readBack}|${ok ? 'landed' : 'DID NOT LAND'}`);
  }
} finally {
  await src.close();
  await lane.close();
}
if (bad) {
  console.error(`COPY-SOURCE: ${bad} collection(s) did not land`);
  process.exit(1);
}
console.log('# every collection landed, asserted by a count read back from the target.');
