#!/usr/bin/env node
/*
 * M2 (m2-associations) - DROP THIS LANE'S OWN DATABASES, so a run starts from nothing.
 *
 * Refuses anything that is not the lane's own: the URI must be M2_LANE_MONGO_URI and must not be the
 * shared mongod on 27017, and every database named must start with `m2_associations_`. After the
 * drop each database is listed again and must be gone.
 *
 *   node scripts/m2/drop-lane-databases.mjs m2_associations_src m2_associations_mongo
 *
 * 0 = every named database is absent afterwards; 2 = refused or could not answer.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { MongoClient } = require('mongodb');

const URI = process.env.M2_LANE_MONGO_URI;
const names = process.argv.slice(2);
// m2-leases: the lane's own prefix may be named (default: the associations lane's, unchanged).
const PREFIX = process.env.M2_DROP_PREFIX || 'm2_associations_';
if (!URI || /:27017\b/.test(URI) || !names.length || names.some((n) => !n.startsWith(PREFIX))) {
  console.error(`DROP-LANE CANNOT ANSWER: only ${PREFIX}* databases on the lane mongod (M2_LANE_MONGO_URI, never 27017) may be dropped`);
  process.exit(2);
}
const client = new MongoClient(URI);
try {
  await client.connect();
  for (const n of names) await client.db(n).dropDatabase();
  const left = (await client.db().admin().listDatabases({ nameOnly: true })).databases.map((d) => d.name).filter((n) => names.includes(n));
  if (left.length) {
    console.error(`DROP-LANE: still present after the drop: ${left.join(', ')}`);
    process.exit(2);
  }
  console.log(`dropped and confirmed absent: ${names.join(', ')}`);
} catch (e) {
  console.error(`DROP-LANE CANNOT ANSWER: ${e.message}`);
  process.exit(2);
} finally {
  await client.close();
}
