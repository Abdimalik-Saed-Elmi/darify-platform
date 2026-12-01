#!/usr/bin/env node
/*
 * M2 (m2-core-admin) — RENDER THE MEASUREMENT SQL for a model set, in M1b's shape.
 *
 * M1b's measure.sql is three tables written out by hand; this lane loads thirty-three, so the same
 * SQL is rendered from the generated PostgreSQL client's own DMMF - the table name is the `@@map`,
 * read from the schema that owns it, never guessed from the model name.
 *
 * THE CHECKSUM, and it is M1b's, unchanged in substance:
 *
 *     sha256( concat of every row's to_jsonb(row)::text, ordered by that same text )
 *
 * computed INSIDE PostgreSQL, so the number is taken from the database and not from a loader's own
 * memory. `to_jsonb(t.*)` renders every column of the row - the surrogate id, legacy_id, the
 * timestamps, the enums, the text[]s and every money/quantity Float - and jsonb normalises key
 * order, so the text is stable for a given row content and moves the moment one field moves. The
 * rows are ordered by that text, which is a total order, so the digest does not depend on heap or
 * insertion order.
 *
 * It is only a re-runnability claim because this lane loads with AB_FIXTURE_DERIVED_IDS=1: with
 * cuid() surrogate ids, two loads of one source differ in every id and the digest would move
 * without anything being wrong.
 *
 * One row per table, machine-readable with `psql -t -A -F'|'`:
 *     <table>|<rows>|<legacy_id not null>|<checksum>
 *
 *   node scripts/m2/render-measure-sql.mjs Model [Model ...]      -> SQL on stdout
 */
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const API_ROOT = path.resolve(new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), '..', '..');
const { Prisma } = require(path.join(API_ROOT, 'node_modules', '.prisma', 'client-postgres'));

const models = process.argv.slice(2);
if (!models.length) {
  console.error('RENDER-MEASURE-SQL: no models named; this would render SQL that measures nothing');
  process.exit(2);
}
const byName = new Map(Prisma.dmmf.datamodel.models.map((m) => [m.name, m]));

const parts = [];
for (const name of models) {
  const model = byName.get(name);
  if (!model) {
    console.error(`RENDER-MEASURE-SQL: the generated PostgreSQL client has no model ${name}`);
    process.exit(2);
  }
  const table = model.dbName;
  if (!table) {
    console.error(`RENDER-MEASURE-SQL: no @@map table name for ${name}`);
    process.exit(2);
  }
  const hasLegacy = model.fields.some((f) => f.name === 'legacyId');
  if (!hasLegacy) {
    console.error(`RENDER-MEASURE-SQL: ${name} has no legacyId field, so legacy_id coverage cannot be measured`);
    process.exit(2);
  }
  parts.push(
    `SELECT '${table}' AS tbl,\n` +
      `  (SELECT count(*) FROM "${table}") AS rows,\n` +
      `  (SELECT count(*) FROM "${table}" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,\n` +
      `  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\\n' ORDER BY sig), ''), 'UTF8')), 'hex')\n` +
      `     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "${table}" t) s) AS checksum`,
  );
}

console.log('-- RENDERED by scripts/m2/render-measure-sql.mjs; do not edit. One row per table.');
console.log(parts.join('\nUNION ALL\n') + '\nORDER BY 1;');
