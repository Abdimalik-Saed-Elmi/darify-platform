#!/usr/bin/env node
/*
 * M2 - MEASURE THE MONGODB SIDE: one line per collection, `name|documents|md5`, with the md5
 * COMPUTED INSIDE MONGODB by its own `dbHash` command rather than by anything this script reads.
 *
 * WHY. "Do the GETs write?" is a question about both databases across a whole comparator pass. The
 * PostgreSQL side already has its answer (render-measure.mjs: counts and checksums computed inside
 * PostgreSQL). This is the same measurement for the other side, so the two can be diffed before
 * and after a pass. A GET that writes moves a line here; a GET that does not leaves the file
 * byte-identical.
 *
 *   node scripts/m2/measure-mongo-side.mjs > mongo-before.txt
 *
 * Reads AB_MONGO_URL (which MUST name a database). Exit 0 having printed; 2 if it cannot answer.
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { MongoClient } = require("mongodb");

const url = process.env.AB_MONGO_URL;
if (!url) {
  process.stderr.write("MEASURE-MONGO-CANNOT-ANSWER: AB_MONGO_URL is not set\n");
  process.exit(2);
}
const client = new MongoClient(url, { serverSelectionTimeoutMS: 8000 });
try {
  await client.connect();
  const db = client.db();
  if (!db.databaseName || db.databaseName === "test") {
    process.stderr.write(`MEASURE-MONGO-CANNOT-ANSWER: AB_MONGO_URL names no database of its own (got ${JSON.stringify(db.databaseName)})\n`);
    process.exit(2);
  }
  const hash = await db.command({ dbHash: 1 });
  const names = Object.keys(hash.collections).sort();
  for (const name of names) {
    const n = await db.collection(name).countDocuments();
    process.stdout.write(`${name}|${n}|${hash.collections[name]}\n`);
  }
  process.stdout.write(`#database|${db.databaseName}|${hash.md5}\n`);
  process.exit(0);
} catch (e) {
  process.stderr.write(`MEASURE-MONGO-CANNOT-ANSWER: ${String(e.message)}\n`);
  process.exit(2);
} finally {
  await client.close().catch(() => {});
}
