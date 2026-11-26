#!/usr/bin/env node
/*
 * M2 (worker `m2-admin-reports`) - BOTH DATABASES, WHOLE, RIGHT NOW: a row count and a checksum for
 * EVERY table of the PostgreSQL side and EVERY collection of the MongoDB side, so that "do this
 * lane's GETs write?" is answered by two snapshots and a diff instead of by reading handlers.
 *
 * WHY EVERY TABLE AND NOT THE LANE'S SET. compare-row-counts.mjs counts the models a lane loaded.
 * A read that writes need not write into a table the lane thought to load - an audit row, a cache,
 * a guard - and a count cannot see an UPDATE at all. The unit-history finding (109 -> 202 rows on
 * reads alone) was an INSERT; the occupancy cache was an UPDATE and moved no count.
 *
 * BOTH CHECKSUMS ARE COMPUTED INSIDE THE DATABASE:
 *   PostgreSQL  sha256 over every row's to_jsonb(row)::text, sorted by that text - the same
 *               statement render-measure.mjs renders, here over information_schema's table list.
 *   MongoDB     the server's own `dbHash` command: one md5 per collection, computed by mongod.
 * This script only carries the two answers out; it hashes nothing itself.
 *
 *   node scripts/m2/measure-both-sides.mjs <out.json>
 *   node scripts/m2/measure-both-sides.mjs --diff <before.json> <after.json> [--out <diff.json>]
 *
 * --diff exit: 0 nothing moved on either side - 1 something moved (named) - 2 could not answer.
 * Environment: AB_MONGO_URL, AB_POSTGRES_URL.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API_ROOT = path.resolve(HERE, "..", "..");
const require = createRequire(path.join(API_ROOT, "package.json"));
const argv = process.argv.slice(2);

function cannot(message) {
  process.stderr.write(`MEASURE-BOTH-SIDES CANNOT ANSWER: ${message}\n`);
  process.exit(2);
}

if (argv[0] === "--diff") {
  const [, beforePath, afterPath] = argv;
  if (!beforePath || !afterPath) cannot("usage: --diff <before.json> <after.json> [--out <diff.json>]");
  for (const p of [beforePath, afterPath]) if (!fs.existsSync(p)) cannot(`${p} does not exist`);
  const before = JSON.parse(fs.readFileSync(beforePath, "utf8"));
  const after = JSON.parse(fs.readFileSync(afterPath, "utf8"));
  const moved = [];
  for (const side of ["postgres", "mongo"]) {
    const names = new Set([...Object.keys(before[side].tables), ...Object.keys(after[side].tables)]);
    for (const name of [...names].sort()) {
      const b = before[side].tables[name];
      const a = after[side].tables[name];
      if (!b || !a) moved.push({ side, table: name, change: b ? "DISAPPEARED" : "APPEARED", before: b ?? null, after: a ?? null });
      else if (b.rows !== a.rows || b.checksum !== a.checksum)
        moved.push({ side, table: name, change: b.rows !== a.rows ? "ROW COUNT MOVED" : "CONTENT MOVED, same row count", before: b, after: a });
    }
  }
  const out = {
    gate: "m2-reads-do-not-write",
    verdict: moved.length ? "FAIL" : "PASS",
    before: { file: beforePath, takenAt: before.takenAt },
    after: { file: afterPath, takenAt: after.takenAt },
    measured: {
      postgresTables: Object.keys(after.postgres.tables).length,
      mongoCollections: Object.keys(after.mongo.tables).length,
    },
    moved,
  };
  const outFlag = argv.indexOf("--out");
  if (outFlag >= 0 && argv[outFlag + 1]) fs.writeFileSync(argv[outFlag + 1], `${JSON.stringify(out, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
  process.exit(moved.length ? 1 : 0);
}

const outPath = argv[0];
if (!outPath) cannot("usage: measure-both-sides.mjs <out.json>");
const MONGO_URL = process.env.AB_MONGO_URL;
const POSTGRES_URL = process.env.AB_POSTGRES_URL;
if (!MONGO_URL || !POSTGRES_URL) cannot("AB_MONGO_URL and AB_POSTGRES_URL must both be set");

const { PrismaClient } = require(path.join(API_ROOT, "node_modules", ".prisma", "client-postgres"));
const { MongoClient } = require("mongodb");

const result = { takenAt: new Date().toISOString(), postgres: { tables: {} }, mongo: { tables: {} } };

const pg = new PrismaClient({ datasources: { db: { url: POSTGRES_URL } } });
try {
  const tables = await pg.$queryRawUnsafe(
    "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name",
  );
  for (const { name } of tables) {
    if (!/^[A-Za-z0-9_]+$/.test(name)) cannot(`a table name this script will not interpolate: ${name}`);
    const rows = await pg.$queryRawUnsafe(
      `SELECT (SELECT count(*)::int FROM "${name}") AS rows,
              (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\\n' ORDER BY sig), ''), 'UTF8')), 'hex')
                 FROM (SELECT to_jsonb(t.*)::text AS sig FROM "${name}" t) s) AS checksum`,
    );
    result.postgres.tables[name] = { rows: Number(rows[0].rows), checksum: rows[0].checksum };
  }
} finally {
  await pg.$disconnect();
}

const mongo = new MongoClient(MONGO_URL);
await mongo.connect();
try {
  const db = mongo.db();
  const hash = await db.command({ dbHash: 1 });
  for (const name of Object.keys(hash.collections).sort()) {
    result.mongo.tables[name] = { rows: await db.collection(name).countDocuments(), checksum: hash.collections[name] };
  }
  result.mongo.dbHashMd5 = hash.md5;
} finally {
  await mongo.close();
}

fs.writeFileSync(outPath, `${JSON.stringify(result, null, 2)}\n`);
process.stdout.write(
  `measured ${Object.keys(result.postgres.tables).length} PostgreSQL table(s) and ${Object.keys(result.mongo.tables).length} MongoDB collection(s) -> ${outPath}\n`,
);
