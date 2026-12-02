#!/usr/bin/env node
/*
 * M2 lane `m2-auth-audit` (ticket 52) - ARE THE AUDIT-LOG IMAGES STILL THE BYTES THAT WERE WRITTEN?
 *
 * An AuditLog's oldData / newData / metadata is a verbatim record. On PostgreSQL they are `jsonb`
 * today (ticket 62 is filed to move them to byte-preserving `@db.Json`), and jsonb re-orders object
 * keys (shorter keys first, then bytewise) and drops duplicate keys. The comparator cannot see that:
 * it compares JSON by name and content, not by key order. So this measures it directly, per image,
 * pairing each MongoDB document with the PostgreSQL row whose legacy_id is its _id:
 *
 *   identical-order  every object at every depth lists its keys in the same order on both sides
 *   reordered        same keys and values, different key order (the jsonb conversion - ticket 62)
 *   value-differs    a key or value differs once key order is ignored (would be a real defect)
 *
 * Read only. Nothing is printed from inside an image: counts, column names and legacy ids only.
 *
 *   node scripts/m2/measure-audit-images-auth-audit.mjs
 *   Environment: M2_MONGO_URL, AB_MONGO_DB, AB_POSTGRES_URL.
 *   exit 0 = measured (reordering is RECORDED, not failed - ticket 62 owns it); 1 = a value differs;
 *   2 = could not answer.
 */
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API = path.resolve(HERE, "..", "..");
const require = createRequire(path.join(API, "package.json"));
const { MongoClient, BSON } = require("mongodb");
const { PrismaClient } = require(path.join(API, "node_modules", ".prisma", "client-postgres"));

const { M2_MONGO_URL, AB_MONGO_DB, AB_POSTGRES_URL } = process.env;
if (!M2_MONGO_URL || !AB_MONGO_DB || !AB_POSTGRES_URL) {
  console.error("MEASURE-AUDIT-IMAGES CANNOT ANSWER: M2_MONGO_URL, AB_MONGO_DB and AB_POSTGRES_URL must all be set");
  process.exit(2);
}
const COLUMNS = [["oldData", "old_data"], ["newData", "new_data"], ["metadata", "metadata"]];

const keyOrder = (v) => {
  if (Array.isArray(v)) return v.map(keyOrder);
  if (v && typeof v === "object") return Object.entries(v).map(([k, x]) => [k, keyOrder(x)]);
  return null;
};
const canonical = (v) => {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]));
  return v;
};

let mongo;
const pg = new PrismaClient({ datasources: { db: { url: AB_POSTGRES_URL } } });
try {
  mongo = new MongoClient(M2_MONGO_URL);
  await mongo.connect();
  const docs = await mongo.db(AB_MONGO_DB).collection("AuditLog").find({}).sort({ _id: 1 }).toArray();
  const counts = {};
  const reorderedRows = new Set();
  const valueDiffers = [];
  let unpaired = 0;
  for (const [, col] of COLUMNS)
    counts[col] = { mongoMissing: 0, mongoNull: 0, pgSqlNull: 0, pgJsonNull: 0, images: 0, identicalOrder: 0, reordered: 0, valueDiffers: 0 };
  for (const doc of docs) {
    const legacy = String(doc._id);
    // The PostgreSQL side's text, exactly as stored, parsed by JSON.parse (which keeps text order).
    const rows = await pg.$queryRawUnsafe(
      `SELECT old_data::text AS old_data, new_data::text AS new_data, metadata::text AS metadata FROM audit_log WHERE legacy_id = $1`,
      legacy,
    );
    if (rows.length !== 1) { unpaired++; continue; }
    for (const [field, col] of COLUMNS) {
      const m = doc[field];
      const p = rows[0][col];
      // ABSENT is measured on its own: a field the document never had, an explicit null, SQL NULL and
      // the JSON value `null` are four different stored facts even where the API answers null for all.
      if (!(field in doc)) counts[col].mongoMissing++;
      else if (m === null) counts[col].mongoNull++;
      if (p === null) counts[col].pgSqlNull++;
      else if (p === "null") counts[col].pgJsonNull++;
      if (m === null || m === undefined) {
        if (p !== null && p !== "null") { counts[col].valueDiffers++; valueDiffers.push(`${legacy}.${col}`); }
        continue;
      }
      counts[col].images++;
      // The MongoDB image in its STORED key order (BSON preserves insertion order), as relaxed EJSON.
      const mv = m === null || m === undefined ? null : JSON.parse(BSON.EJSON.stringify(m, { relaxed: true }));
      const pv = p === null ? null : JSON.parse(p);
      if (JSON.stringify(canonical(mv)) !== JSON.stringify(canonical(pv))) {
        counts[col].valueDiffers++;
        valueDiffers.push(`${legacy}.${col}`);
      } else if (JSON.stringify(keyOrder(mv)) !== JSON.stringify(keyOrder(pv))) {
        counts[col].reordered++;
        reorderedRows.add(legacy);
      } else counts[col].identicalOrder++;
    }
  }
  console.log(`AuditLog rows: ${docs.length} on the MongoDB side, ${unpaired} unpaired with a PostgreSQL row by legacy_id`);
  for (const [, col] of COLUMNS) {
    const c = counts[col];
    console.log(
      `${col}: MongoDB field absent ${c.mongoMissing}, explicit null ${c.mongoNull} | PostgreSQL SQL NULL ${c.pgSqlNull}, JSON null ${c.pgJsonNull} | ` +
        `${c.images} MongoDB image(s) with a value: key order identical ${c.identicalOrder}, REORDERED ${c.reordered}, value differs ${c.valueDiffers}`,
    );
  }
  console.log(`rows with at least one reordered image: ${reorderedRows.size}`);
  if (valueDiffers.length) console.log(`VALUE DIFFERS (legacy_id.column): ${valueDiffers.join(", ")}`);
  console.log(
    `verdict: ${valueDiffers.length || unpaired ? "FAIL - an image's content differs or a row is unpaired" : "every image's content is identical"}` +
      `${reorderedRows.size ? "; key order is NOT preserved by jsonb on the rows counted above - recorded under ticket 62, parked nothing" : ""}`,
  );
  process.exit(valueDiffers.length || unpaired ? 1 : 0);
} catch (e) {
  console.error(`MEASURE-AUDIT-IMAGES CANNOT ANSWER: ${e.message}`);
  process.exit(2);
} finally {
  await pg.$disconnect().catch(() => {});
  await mongo?.close().catch(() => {});
}
