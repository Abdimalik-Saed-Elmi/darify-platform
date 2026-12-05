/*
 * TICKET 78's FIRST ACCEPTANCE CRITERION: enumerate the optional scalars from the SCHEMA,
 * not from a sample of documents.
 *
 * Why it matters. The 5 Dec measurement that opened ticket 78 read field NAMES from up to 60
 * documents per collection. A field absent from EVERY document is therefore invisible to it -
 * and that is the worst case, not a safe one: a Prisma filter `{ field: null }` matches NOTHING
 * on MongoDB when the field is absent, while after migration the column is NULL and PostgreSQL
 * matches EVERY row. Sampling cannot see the sites where the divergence is total.
 *
 * This script takes every optional scalar out of schema.prisma (via @@map for the collection
 * name) and asks MongoDB, per field, how many documents lack it. It only READS.
 *
 * Verdict is the exit code: 0 when the audit completed, 2 when it could not answer.
 *
 *   node apps/api/scripts/m2/audit-optional-scalars.mjs <mongoUrl> <db> [outJson]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { MongoClient } from "mongodb";

const [url, dbName, outJson] = process.argv.slice(2);
if (!url || !dbName) {
  console.error("usage: <mongoUrl> <db> [outJson]");
  process.exit(2);
}

const SCALARS = new Set(["String","Int","Float","Boolean","DateTime","BigInt","Decimal","Json","Bytes"]);
const schemaPath = new URL("../../prisma/schema.prisma", import.meta.url);
const text = readFileSync(schemaPath, "utf8");

const models = {};
let cur = null;
for (const line of text.split(/\r?\n/)) {
  const open = /^model\s+(\w+)\s*\{/.exec(line);
  if (open) { cur = open[1]; models[cur] = { coll: cur, optional: [] }; continue; }
  if (cur && line.trim().startsWith("}")) { cur = null; continue; }
  if (!cur) continue;
  const mapped = /^\s+@@map\("([^"]+)"\)/.exec(line);
  if (mapped) { models[cur].coll = mapped[1]; continue; }
  const field = /^\s+(\w+)\s+(\w+)(\?)?(\[\])?/.exec(line);
  if (field) {
    const [, name, type, optional, list] = field;
    if (SCALARS.has(type) && optional && !list) models[cur].optional.push(name);
  }
}

const client = new MongoClient(url);
try {
  await client.connect();
  const db = client.db(dbName);
  const collections = new Set((await db.listCollections().toArray()).map((c) => c.name));

  const ragged = [], absentEverywhere = [], emptyCollection = [], noCollection = [];
  let fullyPresent = 0, measured = 0;

  for (const model of Object.values(models)) {
    if (!model.optional.length) continue;
    if (!collections.has(model.coll)) {
      for (const f of model.optional) noCollection.push(`${model.coll}.${f}`);
      continue;
    }
    const c = db.collection(model.coll);
    const total = await c.countDocuments();
    if (!total) {
      for (const f of model.optional) emptyCollection.push(`${model.coll}.${f}`);
      continue;
    }
    for (const f of model.optional) {
      measured += 1;
      const have = await c.countDocuments({ [f]: { $exists: true } });
      const missing = total - have;
      if (missing === 0) fullyPresent += 1;
      else if (have === 0) absentEverywhere.push({ site: `${model.coll}.${f}`, total, missing });
      else ragged.push({ site: `${model.coll}.${f}`, total, missing });
    }
  }

  ragged.sort((a, b) => b.missing - a.missing);
  absentEverywhere.sort((a, b) => b.total - a.total);

  const report = {
    verdict: "AUDIT COMPLETE",
    /* TICKET 78 adds takenAt, and it is not decoration: the backfill reads this file's own two
     * arrays as its scope, and an audit taken BEFORE a plant does not know about the plant's
     * absent field. (Measured: ticket 69's plant makes Unit.buildingId ragged; in an unplanted
     * audit that site is FULLY PRESENT and out of scope - the one site F11 turns on.) The backfill
     * refuses an audit with no takenAt and one older than its freshness window, and by default it
     * takes its own. */
    takenAt: new Date().toISOString(),
    db: dbName,
    schemaOptionalScalarSites: Object.values(models).reduce((a, m) => a + m.optional.length, 0),
    measuredSites: measured,
    fullyPresent,
    raggedSites: ragged.length,
    raggedDocuments: ragged.reduce((a, r) => a + r.missing, 0),
    absentFromEveryDocumentSites: absentEverywhere.length,
    absentFromEveryDocumentDocuments: absentEverywhere.reduce((a, r) => a + r.missing, 0),
    sitesInEmptyCollections: emptyCollection.length,
    sitesWithNoCollection: noCollection.length,
    ragged,
    absentEverywhere,
    emptyCollection,
    noCollection,
  };

  if (outJson) writeFileSync(outJson, JSON.stringify(report, null, 1));
  else console.log(JSON.stringify(report, null, 1));

  console.error(`measured ${measured} sites: ${fullyPresent} fully present, ${ragged.length} ragged (${report.raggedDocuments} docs), ${absentEverywhere.length} absent from every document, ${emptyCollection.length} in empty collections`);
  process.exit(0);
} catch (e) {
  console.error("AUDIT CANNOT ANSWER: " + String(e.message || e).split("\n")[0]);
  process.exit(2);
} finally {
  await client.close().catch(() => {});
}
