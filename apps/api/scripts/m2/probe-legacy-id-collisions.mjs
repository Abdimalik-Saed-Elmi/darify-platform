#!/usr/bin/env node
/*
 * M2 (m2-core-admin) — DOES ONE ObjectId BELONG TO MORE THAN ONE TABLE?
 *
 * The comparator resolves an id by looking the MongoDB `_id` up in a map built from the
 * PostgreSQL rows' `legacy_id`, and that map was keyed by the legacy_id ALONE. This probe asks
 * whether that key is unique across the lane's tables, because if it is not, one table's row
 * silently overwrites another's and a request plan for a Unit is told the Unit "has no id on the
 * PostgreSQL side" while 48 of 48 units carry a legacy_id.
 *
 *   node scripts/m2/probe-legacy-id-collisions.mjs       (reads AB_POSTGRES_URL)
 */
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const API_ROOT = path.resolve(new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), '..', '..');
const { PrismaClient, Prisma } = require(path.join(API_ROOT, 'node_modules', '.prisma', 'client-postgres'));

const url = process.env.AB_POSTGRES_URL || 'postgresql://sukaan:sukaan@localhost:5432/m2_core_admin_pg';
const models = (process.env.AB_FIXTURE_MODELS || '').split(',').map((s) => s.trim()).filter(Boolean);
if (!models.length) {
  console.error('PROBE: AB_FIXTURE_MODELS is not set, so there is no model set to probe');
  process.exit(2);
}

const pg = new PrismaClient({ datasources: { db: { url } } });
const byLegacy = new Map();
try {
  for (const model of models) {
    const delegate = pg[model.charAt(0).toLowerCase() + model.slice(1)];
    for (const row of await delegate.findMany({ select: { id: true, legacyId: true } })) {
      if (!row.legacyId) continue;
      byLegacy.set(row.legacyId, [...(byLegacy.get(row.legacyId) ?? []), model]);
    }
  }
} finally {
  await pg.$disconnect();
}
const collisions = [...byLegacy.entries()].filter(([, ms]) => ms.length > 1);
console.log(`# ${byLegacy.size} distinct legacy_id value(s) across ${models.length} table(s)`);
console.log(`# ${collisions.length} legacy_id value(s) belong to MORE THAN ONE table`);
const byShape = new Map();
for (const [, ms] of collisions) {
  const key = [...ms].sort().join('+');
  byShape.set(key, (byShape.get(key) ?? 0) + 1);
}
for (const [shape, n] of [...byShape.entries()].sort()) console.log(`${shape}|${n}`);
if (collisions.length) process.exit(1);
