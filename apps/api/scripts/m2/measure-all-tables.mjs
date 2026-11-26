#!/usr/bin/env node
/*
 * M2 worker `m2-reports-manager` - DOES A GET WRITE? Every table and every collection, measured.
 *
 * WHY THIS IS NOT `compare-row-counts.mjs`. That tool counts the DECLARED model set on both sides.
 * A read that writes does not have to write into the declared set: the two already known
 * (`unit-history.service.ts:117,:242` growing `core_unit_events` 109 -> 202 on reads alone, and the
 * waafi GET that settles a payment and posts the books) write an event log and a ledger. A count of
 * the tables a lane chose to load cannot see a write into a table it did not. So this measures
 * EVERY table of the PostgreSQL database's `public` schema and EVERY collection of the MongoDB
 * database, whether or not the lane loaded it, and prints one line per table:
 *
 *     <side>|<table>|<rows>|<sha256>
 *
 * THE CHECKSUMS. PostgreSQL's is computed INSIDE PostgreSQL - sha256 over every row's
 * `to_jsonb(row)::text`, concatenated in the order of that same text - which is render-measure.mjs's
 * statement, applied to every table instead of the declared ones. MongoDB has no server-side
 * equivalent a one-node replica set will run cheaply, so its checksum is sha256 over every
 * document's canonical Extended JSON, sorted, computed here; it is used ONLY to compare this side
 * with ITSELF before and after a pass, never with the other side.
 *
 * It is a measurement, not a verdict: run it before a comparator pass and after, and `diff` the two
 * files. An empty diff is "no row count and no checksum moved on either side".
 *
 *   node scripts/m2/measure-all-tables.mjs > before.txt      exit 0 = measured, 2 = cannot answer
 *
 * Environment: AB_MONGO_URL (must carry the database name), AB_POSTGRES_URL.
 */
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API_ROOT = path.resolve(HERE, "..", "..");
const require = createRequire(path.join(API_ROOT, "package.json"));
const { MongoClient } = require("mongodb");
const { EJSON } = require("bson");
const { PrismaClient } = require(path.join(API_ROOT, "node_modules", ".prisma", "client-postgres"));

const MONGO_URL = process.env.AB_MONGO_URL;
const POSTGRES_URL = process.env.AB_POSTGRES_URL;
if (!MONGO_URL || !POSTGRES_URL) {
  process.stderr.write("MEASURE-ALL-TABLES CANNOT ANSWER: AB_MONGO_URL and AB_POSTGRES_URL must both be set\n");
  process.exit(2);
}

const lines = [];
try {
  const pg = new PrismaClient({ datasources: { db: { url: POSTGRES_URL } } });
  try {
    const tables = await pg.$queryRawUnsafe(
      "select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name",
    );
    for (const { table_name: t } of tables) {
      const [row] = await pg.$queryRawUnsafe(
        `select count(*)::int as n, coalesce(encode(sha256(convert_to(coalesce(string_agg(s.j, '' order by s.j), ''), 'UTF8')), 'hex'), '') as h ` +
          `from (select to_jsonb(x.*)::text as j from "${t}" x) s`,
      );
      lines.push(`postgres|${t}|${row.n}|${row.h}`);
    }
  } finally {
    await pg.$disconnect();
  }

  const mongo = new MongoClient(MONGO_URL);
  await mongo.connect();
  try {
    const db = mongo.db();
    const names = (await db.listCollections().toArray()).map((c) => c.name).sort();
    for (const name of names) {
      const docs = await db.collection(name).find({}).toArray();
      const texts = docs.map((d) => EJSON.stringify(d, { relaxed: false })).sort();
      const h = createHash("sha256");
      for (const t of texts) h.update(t);
      lines.push(`mongo|${name}|${docs.length}|${h.digest("hex")}`);
    }
  } finally {
    await mongo.close();
  }
} catch (e) {
  process.stderr.write(`MEASURE-ALL-TABLES CANNOT ANSWER: ${String(e.stack || e)}\n`);
  process.exit(2);
}
process.stdout.write(`${lines.join("\n")}\n`);
