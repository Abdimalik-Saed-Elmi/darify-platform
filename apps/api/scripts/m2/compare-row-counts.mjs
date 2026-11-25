#!/usr/bin/env node
/*
 * M2 — THE ROW COUNTS OF BOTH SIDES, RIGHT NOW, side by side.
 *
 * TAKEN FROM THE m2-core-admin LANE by m2-financial-admin rather than written a second time.
 *
 * The comparator asserts the two sides hold the same starting point BEFORE it sends a request. It
 * does not re-assert it afterwards, and this lane found out why that matters: three of its read
 * routes WRITE (the occupancy cache, and the unit event log), so a comparison can move the thing
 * it is comparing. This prints both sides' counts for the loaded model set so that drift during a
 * run is visible as drift rather than as a difference in an answer.
 *
 *   node scripts/m2/compare-row-counts.mjs
 *
 * Environment: AB_FIXTURE_MODELS, AB_MONGO_URL, AB_POSTGRES_URL.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const API_ROOT = path.resolve(new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), '..', '..');
const { PrismaClient } = require(path.join(API_ROOT, 'node_modules', '.prisma', 'client-postgres'));
const { Prisma: MG } = require(path.join(API_ROOT, 'node_modules', '.prisma', 'client'));
const { MongoClient } = require('mongodb');

const models = (process.env.AB_FIXTURE_MODELS || '').split(',').map((s) => s.trim()).filter(Boolean);
if (!models.length) {
  console.error('COMPARE-ROW-COUNTS: AB_FIXTURE_MODELS is not set');
  process.exit(2);
}

/*
 * THE DECLARED DRIFT, so that "a read route writes" is a PINNED CLAIM and not a sentence.
 *
 * With --declared=<file>, the drift this finds must be EXACTLY the drift that file declares:
 * the same tables, the same counts on both sides. A drift that grew, shrank, or turned up on a
 * table nobody declared fails - it would mean a read route started writing something undeclared,
 * which is the only way this finding could quietly get worse.
 */
const declaredFlag = process.argv.find((a) => a.startsWith('--declared='));
const declared = declaredFlag
  ? JSON.parse(fs.readFileSync(declaredFlag.slice('--declared='.length), 'utf8')).afterOnePassFromTheDeclaredStartingPoint
  : null;
const collectionOf = new Map(MG.dmmf.datamodel.models.map((m) => [m.name, m.dbName || m.name]));

const mongo = new MongoClient(process.env.AB_MONGO_URL || 'mongodb://127.0.0.1:27211/m2_financial_admin_mongo?replicaSet=m2fin');
const pg = new PrismaClient({ datasources: { db: { url: process.env.AB_POSTGRES_URL || 'postgresql://sukaan:sukaan@localhost:5432/m2_financial_admin_pg' } } });
await mongo.connect();
let drift = 0;
const seen = new Map();
try {
  const db = mongo.db();
  for (const model of models) {
    const m = await db.collection(collectionOf.get(model) || model).countDocuments();
    const p = await pg[model.charAt(0).toLowerCase() + model.slice(1)].count();
    seen.set(model, { mongo: m, postgres: p });
    if (m !== p) drift += 1;
    console.log(`${model}|mongo=${m}|postgres=${p}|${m === p ? 'equal' : 'DRIFTED'}`);
  }
} finally {
  await mongo.close();
  await pg.$disconnect();
}
console.log(`# ${drift} model(s) drifted`);

if (!declared) {
  // No declaration given: this is the bare survey, and any drift at all is a finding to look at.
  if (drift) process.exit(1);
  process.exit(0);
}

const problems = [];
for (const [model, want] of Object.entries(declared)) {
  const got = seen.get(model);
  if (!got) problems.push(`${model} is declared to drift and was not measured at all`);
  else if (got.mongo !== want.mongo || got.postgres !== want.postgres) {
    problems.push(`${model}: declared mongo=${want.mongo} postgres=${want.postgres}, measured mongo=${got.mongo} postgres=${got.postgres}`);
  }
}
for (const [model, got] of seen) {
  if (got.mongo !== got.postgres && !(model in declared)) {
    problems.push(`${model} drifted (mongo=${got.mongo} postgres=${got.postgres}) and NOTHING DECLARES IT - a read route is writing something undeclared`);
  }
}
console.log(`# ${Object.keys(declared).length} declared drift(s), checked against ${declaredFlag.slice('--declared='.length)}`);
for (const [model, want] of Object.entries(declared)) {
  console.log(`#   ${model}: mongo=${want.mongo} postgres=${want.postgres} (+${want.appendedOnPostgresOnly} appended on PostgreSQL only) - ${want.writtenBy}`);
}
if (problems.length) {
  console.log('# THE DRIFT IS NOT THE DECLARED DRIFT:');
  for (const p of problems) console.log(`#   ${p}`);
  console.error(`COMPARE-ROW-COUNTS: ${problems.length} problem(s) with the declared drift`);
  process.exit(1);
}
console.log('# the drift is EXACTLY the declared drift, on exactly the declared table(s).');
process.exit(0);
