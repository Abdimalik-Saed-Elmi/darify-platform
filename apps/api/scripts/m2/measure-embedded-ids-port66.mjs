#!/usr/bin/env node
/*
 * M2 ticket 66 - WHICH STRING COLUMNS OF A LANE'S MODEL SET EMBED THE ID OF A FIXTURE ROW?
 *
 * Found on the m2-accounting port's first contact (M2-accounting-port66-1202/first-contact): the
 * PostgreSQL side's GET /chart re-seeded every built-in Ledger Account, because
 * LedgerAccount.uniqueKey is `${companyId}:${systemKey}` (services/books/chart-of-accounts.ts:115)
 * and the lane's own loader carried the MongoDB Company id inside it verbatim, so
 * ensureChartOfAccounts found no existing key that matched the translated Company id. That is the
 * m2-associations finding (fixture-lane.ts `rewriteEmbedded`: bookRef, postingKey, uniqueKey) in
 * a lane whose loader predates it.
 *
 * This MEASURES rather than guesses: for every model of the set (read from the lane copy on the
 * lane's own mongod) and every top-level String field that is not the document's own id, it counts
 * the documents whose value CONTAINS a 24-hex token naming a document of the set (any model). Only a
 * column measured here is declared for rewriting.
 *
 *   node measure-embedded-ids-port66.mjs <model-set.json>     (env: M2_MONGO_URL, AB_SOURCE_MONGO_DB)
 *   exit 0 = measured (the table is printed); 2 = could not answer.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(HERE, "..", "..", "package.json"));
const { MongoClient, ObjectId } = require("mongodb");
const { Prisma } = require("@prisma/client");

const setPath = process.argv[2];
if (!setPath || !process.env.M2_MONGO_URL || !process.env.AB_SOURCE_MONGO_DB) {
  console.error("usage: M2_MONGO_URL=... AB_SOURCE_MONGO_DB=... node measure-embedded-ids-port66.mjs <model-set.json>");
  process.exit(2);
}
const SET = JSON.parse(fs.readFileSync(setPath, "utf8"));
const derived = SET.derivedTables || {};
const MODELS = SET.models.filter((m) => !(m in derived));
const collOf = new Map(Prisma.dmmf.datamodel.models.map((m) => [m.name, m.dbName || m.name]));
const fieldsOf = new Map(Prisma.dmmf.datamodel.models.map((m) => [m.name, m.fields]));

const client = new MongoClient(process.env.M2_MONGO_URL);
try {
  await client.connect();
} catch (e) {
  console.error(`CANNOT ANSWER: ${e.message}`);
  process.exit(2);
}
const db = client.db(process.env.AB_SOURCE_MONGO_DB);
const owner = new Map(); // hex -> first model in load order holding it as _id
const docs = new Map();
for (const m of MODELS) {
  const rows = await db.collection(collOf.get(m)).find({}).toArray();
  docs.set(m, rows);
  for (const d of rows) {
    const h = d._id instanceof ObjectId ? d._id.toHexString() : String(d._id);
    if (!owner.has(h)) owner.set(h, m);
  }
}
const HEX = /[0-9a-f]{24}/gi;
const out = [];
for (const m of MODELS) {
  for (const f of fieldsOf.get(m) || []) {
    if (f.kind !== "scalar" || f.type !== "String" || f.isId || f.name === "id") continue;
    if (/Ids?$/.test(f.name)) continue; // an id column is the opaque-id declaration's business, not this one's
    let rows = 0;
    const models = new Map();
    for (const d of docs.get(m)) {
      const v = d[f.dbName || f.name];
      const vals = Array.isArray(v) ? v : [v];
      let hit = false;
      for (const s of vals) {
        if (typeof s !== "string") continue;
        for (const tok of s.match(HEX) || []) {
          const o = owner.get(tok.toLowerCase());
          if (o) {
            hit = true;
            models.set(o, (models.get(o) || 0) + 1);
          }
        }
      }
      if (hit) rows += 1;
    }
    if (rows) out.push({ column: `${m}.${f.name}`, rows, of: docs.get(m).length, namesRowsOf: Object.fromEntries(models) });
  }
}
await client.close();
console.log(JSON.stringify({ set: path.basename(setPath), measuredOn: process.env.AB_SOURCE_MONGO_DB, columns: out }, null, 2));
process.exit(0);
