#!/usr/bin/env node
/*
 * M2 (m2-associations) - NAME EVERY COLLECTION OF THE SOURCE, one per line, so the lane copies the
 * whole source rather than a chosen list. READ-ONLY: listCollections on the source and nothing else.
 *
 *   node scripts/m2/list-source-collections.mjs
 *
 * Environment: M2_SOURCE_MONGO_URI, M2_SOURCE_MONGO_DB. Exit 2 if the source names no collection,
 * because a copy of nothing would report success having copied nothing.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { MongoClient } = require('mongodb');

const SRC_URI = process.env.M2_SOURCE_MONGO_URI || 'mongodb://127.0.0.1:27017';
const SRC_DB = process.env.M2_SOURCE_MONGO_DB || 'sukaan_b23_test';

const client = new MongoClient(SRC_URI);
try {
  await client.connect();
  const names = (await client.db(SRC_DB).listCollections({ type: 'collection' }, { nameOnly: true }).toArray())
    .map((c) => c.name)
    .filter((n) => !n.startsWith('system.'))
    .sort();
  if (!names.length) {
    console.error(`LIST-SOURCE: ${SRC_DB} names no collection`);
    process.exit(2);
  }
  process.stdout.write(`${names.join('\n')}\n`);
} catch (e) {
  console.error(`LIST-SOURCE: ${e.message}`);
  process.exit(2);
} finally {
  await client.close();
}
