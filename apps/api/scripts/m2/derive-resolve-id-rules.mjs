#!/usr/bin/env node
/*
 * M2 (m2-associations) - WHICH DIFFERENCES ARE ONLY AN ID'S SPELLING, measured, never guessed.
 *
 * Every row has a 24-hex ObjectId on the MongoDB side and a derived 25-character surrogate on the
 * PostgreSQL side, so every id in every answer differs by spelling. A `resolve-id` rule makes two
 * ids compare equal ONLY when the PostgreSQL row's legacy_id IS the MongoDB id - so a route answering
 * with THE WRONG RECORD'S id is still a difference.
 *
 * This reads a comparator report, and for every `value` difference whose right side is a string,
 * looks that string up as a PostgreSQL `id` across EVERY table of the lane's model set. A
 * (route, pointer) becomes a rule only if EVERY one of its differences resolves, to the SAME model,
 * with legacy_id equal to the left side. Anything else - an id that resolves to a different record,
 * to two models, or not at all - is left alone, to be seen and declared. The model in each rule is
 * therefore READ OUT OF THE DATABASE, as in rules-core-manager.ts.
 *
 *   node scripts/m2/derive-resolve-id-rules.mjs <comparator-report.json>   (prints the rule lines)
 *
 * Environment: AB_POSTGRES_URL, AB_FIXTURE_MODELS.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API = path.resolve(HERE, '..', '..');
const require = createRequire(path.join(API, 'package.json'));
const { PrismaClient } = require(path.join(API, 'node_modules', '.prisma', 'client-postgres'));

const report = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const models = (process.env.AB_FIXTURE_MODELS || '').split(',').map((s) => s.trim()).filter(Boolean);
if (!models.length) {
  console.error('DERIVE CANNOT ANSWER: AB_FIXTURE_MODELS is empty');
  process.exit(2);
}
const pg = new PrismaClient({ datasources: { db: { url: process.env.AB_POSTGRES_URL } } });
const byPg = new Map();
for (const m of models) {
  const rows = await pg[m.charAt(0).toLowerCase() + m.slice(1)].findMany({ select: { id: true, legacyId: true } });
  for (const r of rows) byPg.set(r.id, { model: m, legacyId: r.legacyId });
}
await pg.$disconnect();

const norm = (p) => p.replace(/\/\d+(?=\/|$)/g, '/[]');
const groups = new Map();
for (const d of report.differences) {
  const route = d.key.split(' | ')[0].replace(/^GET /, '');
  const k = `${route}\u0000${norm(d.pointer)}`;
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k).push(d);
}
const rules = [];
const notIds = [];
for (const [k, ds] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
  const [route, pointer] = k.split('\u0000');
  const hits = ds.map((d) => (d.kind === 'value' && typeof d.right === 'string' ? byPg.get(d.right) : undefined));
  const ok = hits.every((h, i) => h && h.legacyId === String(ds[i].left));
  const modelsSeen = [...new Set(hits.filter(Boolean).map((h) => h.model))];
  if (ok && modelsSeen.length === 1) rules.push({ route, pointer, model: modelsSeen[0], n: ds.length });
  else notIds.push({ route, pointer, n: ds.length, kinds: [...new Set(ds.map((d) => d.kind))] });
}
for (const r of rules)
  console.log(`  { kind: "resolve-id", route: ${JSON.stringify(r.route)}, pointer: ${JSON.stringify(r.pointer)}, model: ${JSON.stringify(r.model)}, reason: ${JSON.stringify(`${r.n} id(s) on this route; every PostgreSQL value resolves through legacy_id to the ${r.model} row the MongoDB side names.`)} },`);
console.error(`${rules.length} resolve-id rule(s); ${notIds.length} (route, pointer) group(s) are NOT id spellings and stay differences:`);
for (const n of notIds) console.error(`  ${n.route} ${n.pointer}  (${n.n}, ${n.kinds.join('/')})`);
