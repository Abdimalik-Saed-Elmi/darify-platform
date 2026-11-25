#!/usr/bin/env node
/*
 * M2 — WHAT A GIVEN MODEL SET DRAGS IN, read out of the generated PostgreSQL
 * client's own DMMF rather than guessed from a schema file.
 *
 * TAKEN FROM THE m2-core-admin LANE by m2-financial-admin rather than written a second time. The
 * only edit is the sentence below: this tree's migration is scripts/m2/migrate-core-manager.mjs
 * (with --set), not fixture.ts, and it makes the same two distinctions for the same reason.
 *
 * The migration (scripts/m2/migrate-core-manager.mjs --set=<set>) nulls an OPTIONAL scalar foreign key
 * whose target is outside the loaded set, but a REQUIRED one is a hard stop: the row cannot exist
 * in PostgreSQL without its parent. So before loading anything, this prints, for each model asked
 * for:
 *
 *   - its table name (@@map), so a count can be taken from the database by its real name;
 *   - every REQUIRED scalar foreign key whose target is not in the asked-for set (a hard stop);
 *   - every OPTIONAL one (nulled by the loader, and counted there);
 *   - its Float fields, because a Float carried without a MONEY-VERDICTS.md verdict is a stop.
 *
 * It also prints a LOAD ORDER: parents before children, computed by a topological sort over the
 * asked-for set's own relations, which is the order the loader needs and the order a human gets
 * wrong by hand.
 *
 *   node scripts/m2/plan-fixture-models.mjs Model [Model ...]
 */
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const API_ROOT = path.resolve(new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), '..', '..');
const { Prisma } = require(path.join(API_ROOT, 'node_modules', '.prisma', 'client-postgres'));

const models = new Map(Prisma.dmmf.datamodel.models.map((m) => [m.name, m]));
const asked = process.argv.slice(2);
const unknown = asked.filter((a) => !models.has(a));
if (unknown.length) {
  console.error(`no such model in the generated PostgreSQL client: ${unknown.join(', ')}`);
  process.exit(2);
}
const set = new Set(asked);

/** model -> Map(scalar fk column -> {target, required}) */
function foreignKeys(model) {
  const out = new Map();
  for (const f of model.fields) {
    if (f.kind === 'object' && f.relationFromFields?.length === 1) {
      const scalar = model.fields.find((s) => s.name === f.relationFromFields[0]);
      out.set(f.relationFromFields[0], { target: f.type, required: Boolean(scalar?.isRequired) });
    }
  }
  return out;
}

const hardStops = [];
const edges = new Map(asked.map((a) => [a, new Set()]));
for (const name of asked) {
  const model = models.get(name);
  const fks = foreignKeys(model);
  const outside = [];
  for (const [column, { target, required }] of fks) {
    if (set.has(target)) {
      if (target !== name) edges.get(name).add(target);
      continue;
    }
    outside.push(`${column}->${target}${required ? ' REQUIRED' : ' optional'}`);
    if (required) hardStops.push(`${name}.${column} -> ${target} (REQUIRED)`);
  }
  const floats = model.fields.filter((f) => f.type === 'Float').map((f) => f.name);
  const undeclaredIds = model.fields
    .filter((f) => (f.kind === 'scalar' || f.kind === 'enum') && f.type === 'String' && /Id$/.test(f.name) && !fks.has(f.name))
    .map((f) => f.name);
  console.log(
    [
      name,
      `table=${model.dbName}`,
      outside.length ? `outside=[${outside.join(' ')}]` : 'outside=[]',
      floats.length ? `floats=[${floats.join(' ')}]` : '',
      undeclaredIds.length ? `opaqueIdCandidates=[${undeclaredIds.join(' ')}]` : '',
    ]
      .filter(Boolean)
      .join(' | '),
  );
}

// Topological load order: a parent before anything that points at it.
const order = [];
const state = new Map();
const visit = (n, stack) => {
  if (state.get(n) === 'done') return;
  if (state.get(n) === 'open') {
    console.log(`# CYCLE, so the order cannot be total: ${[...stack, n].join(' -> ')}`);
    return;
  }
  state.set(n, 'open');
  for (const dep of edges.get(n)) visit(dep, [...stack, n]);
  state.set(n, 'done');
  order.push(n);
};
for (const n of asked) visit(n, []);

console.log(`\n# LOAD ORDER (${order.length}): ${order.join(' ')}`);
if (hardStops.length) {
  console.log(`\n# HARD STOPS - a REQUIRED foreign key whose target is not in the set:`);
  for (const s of hardStops) console.log(`#   ${s}`);
  process.exit(1);
}
console.log('\n# no hard stop: every REQUIRED foreign key has its target in the set.');
