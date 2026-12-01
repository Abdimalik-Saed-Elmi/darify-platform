#!/usr/bin/env node
/*
 * M2 (m2-core-admin) — THE MONGO COLLECTION NAME OF A MODEL, read out of the MongoDB client's own
 * DMMF rather than assumed to equal the PostgreSQL table name.
 *
 * The first copy this lane ran took the names from the PostgreSQL side's `@@map` and read ZERO
 * documents out of thirteen collections that hold 48 units and 14 users, because the two schemas
 * do not agree on them: the legacy models keep the model name as the collection name (`Company`,
 * `Unit`), while Phase 0's keep a snake_case map on both sides (`core_addresses`). A copy that
 * reports `read=0 landed` for a collection that exists under another name is exactly the silent
 * empty answer M1c's fixture wrote its warning about, so the name is now read from the schema
 * that owns it.
 *
 *   node scripts/m2/mongo-collections-of-models.mjs Model [Model ...]      -> one name per line
 */
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const API_ROOT = path.resolve(new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), '..', '..');
const { Prisma } = require(path.join(API_ROOT, 'node_modules', '@prisma', 'client'));

const byName = new Map(Prisma.dmmf.datamodel.models.map((m) => [m.name, m]));
const out = [];
for (const name of process.argv.slice(2)) {
  const model = byName.get(name);
  if (!model) {
    console.error(`the generated MongoDB client has no model ${name}`);
    process.exit(2);
  }
  // `dbName` is the @@map; a model with no @@map is stored under its own name.
  out.push(model.dbName || model.name);
}
console.log(out.join('\n'));
