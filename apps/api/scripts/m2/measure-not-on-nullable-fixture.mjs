#!/usr/bin/env node
/*
 * Ticket 93, READ ONLY: for every OPTIONAL field the census (sweep-not-on-nullable.mjs) finds under a
 * negation, how the shared fixture holds it today - set, explicit null, absent - and how many rows
 * the census site's own filter would reach. Only countDocuments is issued; nothing is written.
 *
 *   node scripts/m2/measure-not-on-nullable-fixture.mjs [mongodb://localhost:27017/sukaan_b23_test]
 *
 * Exit 0 = measured; 2 = could not answer.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MongoClient } from "mongodb";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const uri = process.argv[2] ?? "mongodb://localhost:27017/sukaan_b23_test";
const census = JSON.parse(execFileSync(process.execPath, [path.join(HERE, "sweep-not-on-nullable.mjs"), "--json"], { encoding: "utf8" }));
// the Mongo collection of a delegate: the legacy models keep the model name (mongo-collections-of-models.mjs)
const collectionOf = (delegate) =>
  execFileSync(process.execPath, [path.join(HERE, "mongo-collections-of-models.mjs"), delegate[0].toUpperCase() + delegate.slice(1)], { encoding: "utf8" }).trim();

const client = new MongoClient(uri, { readPreference: "secondaryPreferred" });
try {
  await client.connect();
  const db = client.db();
  const fields = [];
  for (const mf of census.optionalFields) {
    const [model, field] = mf.split(".");
    const c = db.collection(collectionOf(model));
    const row = {
      field: mf,
      collection: c.collectionName,
      total: await c.countDocuments({}),
      set: await c.countDocuments({ [field]: { $exists: true, $ne: null } }),
      explicitNull: await c.countDocuments({ [field]: { $type: "null" } }),
      absent: await c.countDocuments({ [field]: { $exists: false } }),
      sites: census.atRisk.filter((s) => `${s.model}.${s.field}` === mf).map((s) => `${s.file}:${s.line}`),
    };
    if (mf === "user.utilityCompanyId") {
      // listAssignableUtilityAdmins' own population: role UTILITY_ADMIN, not deleted
      row.utilityAdmins = await c.countDocuments({ role: "UTILITY_ADMIN", isDeleted: false });
      row.utilityAdminsWithNull = await c.countDocuments({ role: "UTILITY_ADMIN", isDeleted: false, [field]: { $type: "null" } });
    }
    fields.push(row);
  }
  console.log(JSON.stringify({ ticket: "93", database: db.databaseName, readOnly: "countDocuments only", fields }, null, 2));
} catch (e) {
  console.log(JSON.stringify({ verdict: "CANNOT-ANSWER", reason: String(e?.message ?? e) }));
  process.exit(2);
} finally {
  await client.close();
}
