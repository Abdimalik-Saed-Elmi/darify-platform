#!/usr/bin/env node
/*
 * M2 (m2-core-admin) — NO MONEY CARRIED WITHOUT ITS VERDICT, AND THE GATE IS AN EXIT CODE.
 *
 * The owner's rule: "No money transformed without its verdict for that field. A field with no
 * verdict is a STOP." This lane transforms no money at all - every Float is carried across
 * UNSCALED, which is the treatment M1b chose deliberately because ticket 34 has not run and the
 * integer minor-unit columns do not exist, so scaling into a column still typed `Float` would be
 * an undeclared scale change. Keeping scale 1 is what lets both sides stay in the same units and
 * money compare EXACTLY, with no epsilon anywhere.
 *
 * But "I did not transform it" is not the same claim as "it has a verdict", and the second is the
 * one the rule asks for. So this reads
 *
 *   - every Float field of every model this lane loads, out of the generated PostgreSQL client's
 *     own DMMF (not a schema file, not a list typed by hand), and
 *   - docs/scripts/money-verdicts/verdicts.json, the artifact MONEY-VERDICTS.md is rendered from,
 *
 * and exits non-zero naming every Float with no verdict. A field named here and missing there is
 * a STOP for a person, not something to assume.
 *
 *   node scripts/m2/assert-money-verdicts.mjs Model [Model ...]
 *
 *   exit 0 = every Float of every named model carries a verdict; the verdicts are printed.
 *   exit 1 = at least one does not, and it is named.
 *   exit 2 = the gate cannot answer (no client, no verdicts file), which is never exit 0.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const HERE = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const API_ROOT = path.resolve(HERE, '..', '..');
const REPO_ROOT = path.resolve(API_ROOT, '..', '..');
const VERDICTS = process.env.M2_VERDICTS_JSON || path.join(REPO_ROOT, 'docs', 'scripts', 'money-verdicts', 'verdicts.json');

function cannotAnswer(message) {
  console.log(JSON.stringify({ verdict: 'CANNOT ANSWER', reason: message }, null, 2));
  console.error(`ASSERT-MONEY-VERDICTS: ${message}`);
  process.exit(2);
}

const models = process.argv.slice(2);
if (!models.length) cannotAnswer('no models named; this gate must never pass with nothing checked');
if (!fs.existsSync(VERDICTS)) cannotAnswer(`the verdicts artifact is missing: ${VERDICTS}`);

let dmmf;
try {
  ({ Prisma: { dmmf } } = require(path.join(API_ROOT, 'node_modules', '.prisma', 'client-postgres')));
} catch (e) {
  cannotAnswer(`the generated PostgreSQL client could not be loaded: ${e.message}`);
}

const raw = JSON.parse(fs.readFileSync(VERDICTS, 'utf8'));
/*
 * verdicts.json is read in BOTH shapes it could plausibly have - a map keyed by "Model.field" and
 * a list of records - because reading it wrongly would make this gate pass by finding nothing,
 * which is the one failure a gate may not have. If neither shape yields a single verdict for a
 * field this lane carries, the gate cannot answer rather than passing.
 */
const verdictOf = new Map();
const collect = (node) => {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const el of node) collect(el);
    return;
  }
  for (const [key, value] of Object.entries(node)) {
    if (/^[A-Z][A-Za-z0-9]*\.[a-zA-Z0-9_]+$/.test(key)) {
      const v = typeof value === 'string' ? value : value && typeof value === 'object' ? value.verdict ?? value.kind : undefined;
      if (typeof v === 'string') verdictOf.set(key, v);
    }
    if (value && typeof value === 'object') {
      const field = value.field ?? value.name;
      const v = value.verdict ?? value.kind;
      if (typeof field === 'string' && /^[A-Z][A-Za-z0-9]*\.[a-zA-Z0-9_]+$/.test(field) && typeof v === 'string') verdictOf.set(field, v);
      collect(value);
    }
  }
};
collect(raw);
if (verdictOf.size === 0) cannotAnswer(`no verdict could be read out of ${VERDICTS}; this gate will not pass by finding nothing`);

const byName = new Map(dmmf.datamodel.models.map((m) => [m.name, m]));
const missing = [];
const carried = [];
for (const name of models) {
  const model = byName.get(name);
  if (!model) cannotAnswer(`the generated PostgreSQL client has no model ${name}`);
  for (const f of model.fields) {
    if (f.type !== 'Float') continue;
    const key = `${name}.${f.name}`;
    const verdict = verdictOf.get(key);
    if (!verdict) missing.push(key);
    else carried.push(`${key}|${verdict}|scale=1 (carried unscaled: ticket 34 has not run, the column is still Float)`);
  }
}

console.log(`# verdicts read: ${verdictOf.size} from ${VERDICTS}`);
console.log(`# Float fields this lane carries: ${carried.length + missing.length} across ${models.length} model(s)`);
for (const line of carried) console.log(line);
if (missing.length) {
  console.log(`\n# STOP - these Float fields have NO verdict and are not a guess for this lane to make:`);
  for (const key of missing) console.log(`#   ${key}`);
  console.error(`ASSERT-MONEY-VERDICTS: ${missing.length} Float field(s) with no verdict: ${missing.join(', ')}`);
  process.exit(1);
}
console.log(`\n# every Float carried by this lane has a verdict, and none is transformed (scale 1).`);
