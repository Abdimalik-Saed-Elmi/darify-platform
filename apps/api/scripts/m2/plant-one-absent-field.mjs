#!/usr/bin/env node
/*
 * TICKET 78 - PLANT A SINGLE ABSENT FIELD, so the fixture-state gate's RED arm stays reproducible
 * now that `sukaan_b23_test` is normalised.
 *
 * Before the write, the gate's red arm was free: a copy of the fixture WAS ragged. That is no
 * longer true, and a proof whose red arm depends on a state that no longer exists is the stale
 * verdict this programme keeps finding - a pass about a run that cannot happen again. So the red
 * arm plants its own raggedness: ONE document of one collection loses ONE optional field, which is
 * also the sensitivity claim worth making (1 absent document out of 48, at 1 site out of 487, has
 * to be enough to redden the gate).
 *
 *   node scripts/m2/plant-one-absent-field.mjs <mongoUrl> <db> <collection> <field> [out.json]
 *
 * It refuses port 27017 and `sukaan_b23_test` unless SUKAAN_BACKFILL_ALLOW_SHARED=yes - the
 * positive refusal ticket 84 asks every plant for. It asserts the field was PRESENT before and is
 * ABSENT after, so it cannot report success having changed nothing.
 *
 * Verdict is the exit code: 0 planted, 1 an assertion failed, 2 could not answer.
 */
import { writeFileSync } from "node:fs";
import { MongoClient } from "mongodb";

const [url, dbName, collName, field, outJson] = process.argv.slice(2);
if (!url || !dbName || !collName || !field) { console.error("usage: <mongoUrl> <db> <collection> <field> [out.json]"); process.exit(2); }
if (process.env.SUKAAN_BACKFILL_ALLOW_SHARED !== "yes") {
  if (/(^|[^0-9])27017([^0-9]|$)/.test(url)) { console.error("PLANT REFUSES: port 27017 is the shared mongod."); process.exit(2); }
  if (dbName === "sukaan_b23_test") { console.error("PLANT REFUSES: sukaan_b23_test is the shared fixture."); process.exit(2); }
}

const client = new MongoClient(url);
try {
  await client.connect();
  const c = client.db(dbName).collection(collName);
  const total = await c.countDocuments();
  if (!total) { console.error(`PLANT CANNOT ANSWER: ${collName} holds no document`); process.exit(2); }
  const absentBefore = await c.countDocuments({ [field]: { $exists: false } });
  if (absentBefore) { console.error(`PLANT CANNOT ANSWER: ${absentBefore} document(s) already lack ${field}, so this plant would prove nothing`); process.exit(2); }
  const doc = await c.find({}).sort({ _id: 1 }).limit(1).next();
  const res = await c.updateOne({ _id: doc._id }, { $unset: { [field]: "" } });
  const absentAfter = await c.countDocuments({ [field]: { $exists: false } });
  const report = { verdict: "PLANTED", db: dbName, site: `${collName}.${field}`, plantedId: String(doc._id), total, absentBefore, absentAfter, modified: res.modifiedCount };
  if (res.modifiedCount !== 1 || absentAfter !== 1) {
    console.error(`PLANT FAIL: modified ${res.modifiedCount}, ${absentAfter} document(s) now lack ${field} (want 1 and 1)`);
    process.exit(1);
  }
  if (outJson) writeFileSync(outJson, JSON.stringify(report, null, 1));
  console.error(`PLANTED: ${collName}.${field} is now ABSENT from exactly 1 of ${total} documents (_id ${report.plantedId})`);
  process.exit(0);
} catch (e) {
  console.error("PLANT CANNOT ANSWER: " + String(e.message || e).split(String.fromCharCode(10))[0]);
  process.exit(2);
} finally { await client.close().catch(() => {}); }
