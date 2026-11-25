#!/usr/bin/env node
/*
 * M2 (m2-core-admin) — WHICH REQUIRED PostgreSQL COLUMNS THE MongoDB DOCUMENTS DO NOT CARRY.
 *
 * This is the finding the loader hit on `LeaseTenant`: schema.postgres.prisma adds a REQUIRED
 * denormalised `companyId` (ADR-054 / ticket 19: "the Company scope, denormalised so the guard is
 * one rule over one column"), and the MongoDB document has no such field, so there is nothing to
 * carry and the row cannot be inserted. Prisma reports it as a missing RELATION argument, which
 * points at the wrong column, so this probe names the right one.
 *
 * For every model asked for, it prints each required scalar of the PostgreSQL model that is absent
 * from EVERY document of the corresponding MongoDB collection - absent from every one, not from
 * some, so that a column that is merely sparse is not reported as missing.
 *
 *   node scripts/m2/probe-required-columns.mjs Model [Model ...]
 *
 * Environment: M2_LANE_MONGO_URI, M2_LANE_MONGO_SRC_DB.
 */
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const API_ROOT = path.resolve(new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), '..', '..');
const { Prisma: PG } = require(path.join(API_ROOT, 'node_modules', '.prisma', 'client-postgres'));
const { Prisma: MG } = require(path.join(API_ROOT, 'node_modules', '.prisma', 'client'));
const { MongoClient } = require('mongodb');

const URI = process.env.M2_LANE_MONGO_URI || 'mongodb://127.0.0.1:27201';
const DB = process.env.M2_LANE_MONGO_SRC_DB || 'm2_core_admin_src';

const pgByName = new Map(PG.dmmf.datamodel.models.map((m) => [m.name, m]));
const mgByName = new Map(MG.dmmf.datamodel.models.map((m) => [m.name, m]));

const client = new MongoClient(URI);
await client.connect();
try {
  const db = client.db(DB);
  for (const name of process.argv.slice(2)) {
    const pg = pgByName.get(name);
    const mg = mgByName.get(name);
    if (!pg || !mg) {
      console.error(`model ${name} is not in both generated clients`);
      process.exit(2);
    }
    const required = pg.fields.filter(
      (f) => (f.kind === 'scalar' || f.kind === 'enum') && f.isRequired && !f.isList && f.name !== 'id' && !f.hasDefaultValue,
    );
    const collection = mg.dbName || mg.name;
    const docs = await db.collection(collection).find({}, { limit: 200 }).toArray();
    // The MongoDB model's own @map decides the document key; a field with no @map keeps its name.
    const keyOf = (field) => mg.fields.find((f) => f.name === field)?.dbName || field;
    const missing = required
      .filter((f) => docs.length > 0 && docs.every((d) => d[keyOf(f.name)] === undefined))
      .map((f) => `${f.name}(doc key ${keyOf(f.name)})`);
    if (missing.length) console.log(`${name}|collection=${collection}|docs=${docs.length}|missingRequired=[${missing.join(' ')}]`);
  }
} finally {
  await client.close();
}
