#!/usr/bin/env node
/*
 * M2 (any lane; written for m2-associations, generalised for m2-owner-tenant-financials) - MONEY THE
 * COMPARATOR CANNOT SEE, PROVED ROW BY ROW.
 *
 * A comparator cannot prove what a response omits: a money column a route never returns, or every
 * money figure of a route that does not answer on one side (m2-associations: four routes answering
 * `400` on PostgreSQL), is never compared over HTTP. This compares the TABLES those figures are
 * computed from instead: for every model named (M2_MONEY_TABLE_MODELS, comma-separated; unset = the
 * m2-associations list below, unchanged), every row on the MongoDB side
 * is paired with the PostgreSQL row whose legacy_id is its _id, and EVERY numeric column (Int,
 * BigInt, Float, Decimal) is compared EXACTLY - no epsilon, no rounding, no normalisation.
 *
 * A value that differs is a FAIL unless it is DECLARED in --declared=<json> by model, row, field AND
 * both values, and a declaration is CHECKED, not trusted: each one names the BSON value, the
 * PostgreSQL value, and the value the APPLICATION'S OWN MongoDB Prisma client reads for that row,
 * and the declaration holds only while the application's read EQUALS PostgreSQL. A declaration that
 * no longer matches anything is stale and fails too.
 *
 *   node scripts/m2/compare-money-tables.mjs --report=<path> [--declared=<json>]
 *
 * 0 = every row paired and every value equal or declared-and-verified; 1 = not (named in the
 * report); 2 = cannot answer. Environment: AB_MONGO_URL, AB_POSTGRES_URL, optional M2_MONEY_TABLE_MODELS.
 * A lane's exact invocation lives in its retake script's `moneytables` step (retake-owner-tenant-financials.sh).
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API = path.resolve(HERE, '..', '..');
const require = createRequire(path.join(API, 'package.json'));
const { MongoClient } = require('mongodb');
const { PrismaClient, Prisma: P } = require(path.join(API, 'node_modules', '.prisma', 'client-postgres'));
const { Prisma: M, PrismaClient: MongoPrismaClient } = require('@prisma/client');

const REPORT = (process.argv.find((a) => a.startsWith('--report=')) || '').slice('--report='.length);
const DECLARED_PATH = (process.argv.find((a) => a.startsWith('--declared=')) || '').slice('--declared='.length);
const DECLARED = DECLARED_PATH ? JSON.parse(fs.readFileSync(DECLARED_PATH, 'utf8')).declared : [];
// The money-bearing models of this lane: the association area, the books, Cash & Bank.
// M2_MONEY_TABLE_MODELS (comma-separated) lets another lane name its own model set (m2-owner-tenant-financials
// passes its whole AB_FIXTURE_MODELS); unset, the list below is used and m2-associations is unmoved.
const MODELS = process.env.M2_MONEY_TABLE_MODELS ? process.env.M2_MONEY_TABLE_MODELS.split(',').map((s) => s.trim()).filter(Boolean) : [
  'AssocBudget', 'AssocBudgetMonth', 'LevyRun', 'Levy', 'AssocLevyExclusion', 'LevyPayment', 'LevyAllocation',
  'LevyReopening', 'AssocReconciliation', 'ParticipationQuota', 'Account', 'AccountTransaction', 'JournalEntry', 'JournalLine', 'LedgerAccount',
];
const NUMERIC = new Set(['Int', 'BigInt', 'Float', 'Decimal']);
const collOf = new Map(M.dmmf.datamodel.models.map((m) => [m.name, m.dbName || m.name]));
const pgModel = new Map(P.dmmf.datamodel.models.map((m) => [m.name, m]));
const num = (v) => (v === null || v === undefined ? null : typeof v === 'object' && typeof v.toString === 'function' ? v.toString() : String(v));

const mongo = new MongoClient(process.env.AB_MONGO_URL);
const pg = new PrismaClient({ datasources: { db: { url: process.env.AB_POSTGRES_URL } } });
const out = { takenAt: new Date().toISOString(), epsilon: false, models: [], mismatches: [], unpaired: [] };
try {
  await mongo.connect();
  const db = mongo.db();
  for (const model of MODELS) {
    const d = pgModel.get(model);
    if (!d) throw new Error(`no PostgreSQL model ${model}`);
    const fields = d.fields.filter((f) => f.kind === 'scalar' && NUMERIC.has(f.type)).map((f) => f.name);
    const docs = await db.collection(collOf.get(model)).find({}).toArray();
    const rows = await pg[model.charAt(0).toLowerCase() + model.slice(1)].findMany();
    const byLegacy = new Map(rows.map((r) => [r.legacyId, r]));
    let values = 0;
    for (const doc of docs) {
      const row = byLegacy.get(String(doc._id));
      if (!row) {
        out.unpaired.push({ model, mongoId: String(doc._id) });
        continue;
      }
      for (const f of fields) {
        values++;
        const l = num(doc[f]);
        const r = num(row[f]);
        if (l !== r) out.mismatches.push({ model, mongoId: String(doc._id), field: f, mongo: l, postgres: r });
      }
    }
    out.models.push({ model, numericColumns: fields, mongoRows: docs.length, postgresRows: rows.length, valuesCompared: values });
  }
} catch (e) {
  console.error(`MONEY-TABLES CANNOT ANSWER: ${e.message}`);
  process.exit(2);
} finally {
  await mongo.close();
  await pg.$disconnect();
}
// Each mismatch: is it declared, and does the declared reason still hold? The application's own read decides.
const appRead = new MongoPrismaClient({ datasourceUrl: process.env.AB_MONGO_URL });
const used = new Set();
try {
  for (const mm of out.mismatches) {
    const row = await appRead[mm.model.charAt(0).toLowerCase() + mm.model.slice(1)].findUnique({ where: { id: mm.mongoId } });
    mm.applicationReadsOnMongo = num(row?.[mm.field]);
    const i = DECLARED.findIndex((d) => d.model === mm.model && d.mongoId === mm.mongoId && d.field === mm.field && d.mongo === mm.mongo && d.postgres === mm.postgres);
    mm.declared = i >= 0 && mm.applicationReadsOnMongo === mm.postgres;
    if (i >= 0) {
      used.add(i);
      mm.reason = DECLARED[i].reason;
    }
  }
} finally {
  await appRead.$disconnect();
}
out.staleDeclarations = DECLARED.filter((_, i) => !used.has(i));
const undeclared = out.mismatches.filter((m) => !m.declared);
out.verdict = undeclared.length || out.unpaired.length || out.staleDeclarations.length ? 'FAIL' : 'PASS';
out.valuesCompared = out.models.reduce((a, m) => a + m.valuesCompared, 0);
if (REPORT) fs.writeFileSync(REPORT, `${JSON.stringify(out, null, 2)}\n`);
console.log(`money tables: ${out.verdict} - ${out.models.length} models, ${out.valuesCompared} numeric values compared exactly, ${out.mismatches.length} different (${undeclared.length} undeclared), ${out.unpaired.length} row(s) unpaired, ${out.staleDeclarations.length} stale declaration(s)`);
process.exit(out.verdict === 'PASS' ? 0 : 1);
