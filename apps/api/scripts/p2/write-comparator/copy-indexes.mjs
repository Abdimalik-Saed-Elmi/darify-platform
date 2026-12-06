#!/usr/bin/env node
/*
 * P2-02 (issue #100) - GIVE THE MongoDB ARM THE SOURCE'S INDEXES.
 *
 * fixture-lane.ts copies DOCUMENTS into the MongoDB arm's database and no index. A read comparison
 * never noticed; a write comparison does: without `Facility_companyId_name_key` the MongoDB arm would
 * accept a duplicate facility name that production (and the PostgreSQL arm) refuses with 409, and the
 * comparator would report a property of this harness's copy as a difference between the databases.
 * So every index of every named collection is read from the SOURCE (listIndexes only - the shared
 * fixture on 27017 is never written) and created on the arm's database. run.ts independently refuses
 * to run (exit 2) when a declared model's @@unique has no unique index on the MongoDB arm.
 *
 *   P2_SOURCE_MONGO_URI=mongodb://127.0.0.1:27017 P2_SOURCE_MONGO_DB=sukaan_b23_test \
 *   P2_ARM_MONGO_URI=mongodb://127.0.0.1:27811/?replicaSet=p202 P2_ARM_MONGO_DB=p202_mongo \
 *     node scripts/p2/write-comparator/copy-indexes.mjs <collection> ...
 *
 * Prints one JSON line per collection; exit 0 every index landed, 2 could not.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { MongoClient } = require('mongodb');

const SRC_URI = process.env.P2_SOURCE_MONGO_URI || 'mongodb://127.0.0.1:27017';
const SRC_DB = process.env.P2_SOURCE_MONGO_DB || 'sukaan_b23_test';
const ARM_URI = process.env.P2_ARM_MONGO_URI;
const ARM_DB = process.env.P2_ARM_MONGO_DB;
const cols = process.argv.slice(2);
const die = (why) => {
  console.error(`copy-indexes: CANNOT - ${why}`);
  process.exit(2);
};
if (!ARM_URI || !ARM_DB) die('P2_ARM_MONGO_URI and P2_ARM_MONGO_DB are required');
if (/:27017\b/.test(ARM_URI)) die('refusing to write to 27017');
if (!cols.length) die('name at least one collection');

const src = new MongoClient(SRC_URI, { directConnection: true });
const arm = new MongoClient(ARM_URI);
try {
  await src.connect();
  await arm.connect();
  for (const name of cols) {
    const idx = (await src.db(SRC_DB).collection(name).listIndexes().toArray()).filter((i) => i.name !== '_id_');
    const target = arm.db(ARM_DB).collection(name);
    for (const i of idx) {
      const { key, name: iname, v: _v, ns: _ns, ...opts } = i;
      await target.createIndex(key, { name: iname, ...opts });
    }
    const have = (await target.listIndexes().toArray()).map((i) => i.name).sort();
    const missing = idx.map((i) => i.name).filter((n) => !have.includes(n));
    console.log(JSON.stringify({ collection: name, copied: idx.length, unique: idx.filter((i) => i.unique).map((i) => i.name), missing }));
    if (missing.length) die(`${name}: ${missing.join(', ')} did not land`);
  }
} catch (e) {
  die(e.message);
} finally {
  await src.close().catch(() => {});
  await arm.close().catch(() => {});
}
