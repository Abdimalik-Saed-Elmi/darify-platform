#!/usr/bin/env node
/*
 * M2 — survey the SOURCE MongoDB database's collection counts.
 *
 * TAKEN FROM THE m2-core-admin LANE by m2-financial-admin rather than written a second time.
 *
 * Read-only. It names the source in its own output so a count in a report can be traced to the
 * database it was taken from, and it writes nothing anywhere.
 *
 *   node scripts/m2/survey-source.mjs [collection ...]
 *
 * Environment: M2_SOURCE_MONGO_URI, M2_SOURCE_MONGO_DB.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { MongoClient } = require('mongodb');

const URI = process.env.M2_SOURCE_MONGO_URI || 'mongodb://127.0.0.1:27017';
const DB = process.env.M2_SOURCE_MONGO_DB || 'sukaan_b23_test';
const only = process.argv.slice(2);

const client = new MongoClient(URI);
await client.connect();
try {
  const db = client.db(DB);
  const names = (await db.listCollections().toArray()).map((c) => c.name).sort();
  const wanted = only.length ? only : names;
  const lines = [];
  for (const name of wanted) {
    const count = await db.collection(name).countDocuments();
    if (only.length || count > 0) lines.push(`${name}|${count}`);
  }
  console.log(`# source ${URI.replace(/\/\/[^@]*@/, '//***@')} database ${DB}, ${names.length} collection(s)`);
  for (const line of lines) console.log(line);
} finally {
  await client.close();
}
