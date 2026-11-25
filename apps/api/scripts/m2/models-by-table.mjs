#!/usr/bin/env node
/*
 * M2 (m2-core-admin) — model <-> table, both ways, out of the generated PostgreSQL client's DMMF.
 *
 * A MongoDB collection is named by its `@@map`, and a PostgreSQL table by the same `@@map`, so the
 * source collection name and the target table name are the SAME string and the Prisma model name
 * is often neither. This prints the three together so nothing in this lane is guessed from a name.
 *
 *   node scripts/m2/models-by-table.mjs [substring ...]
 */
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const API_ROOT = path.resolve(new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), '..', '..');
const { Prisma } = require(path.join(API_ROOT, 'node_modules', '.prisma', 'client-postgres'));

const needles = process.argv.slice(2).map((s) => s.toLowerCase());
for (const m of Prisma.dmmf.datamodel.models) {
  const line = `${m.name}|${m.dbName}`;
  if (!needles.length || needles.some((n) => line.toLowerCase().includes(n))) console.log(line);
}
