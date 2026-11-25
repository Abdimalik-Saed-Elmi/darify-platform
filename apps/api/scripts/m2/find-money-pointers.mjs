#!/usr/bin/env node
/*
 * M2 — EVERY MONEY-VERDICT FIELD THAT REACHES A RESPONSE BODY, BY POINTER.
 *
 * TAKEN FROM THE m2-core-admin LANE by m2-financial-admin rather than written a second time, and
 * for a FINANCIAL group it matters more than for any group so far: an untagged money pointer is a
 * money difference compared loosely. That lane's plant reddened 4 pointers and only 1 was tagged
 * MONEY, because the map was hand-typed. This lane's map is DERIVED by this script, from its own
 * response bodies, before a single money pointer is written down.
 *
 * WHY THIS EXISTS, AND IT IS THE PLANT'S DOING. This lane's money pointer map was written by hand
 * from the field names in MONEY-VERDICTS.md, and the plant proved it incomplete: changing ONE
 * `lease.rent_amount` in the database reddened FOUR pointers, and only one of them
 * (`/data/[]/rentAmount`) was tagged MONEY. The other three - `/data/currentLease/rentAmount`,
 * `/data/activeLease/rentAmount`, `/data/leases/[]/rentAmount` - are the SAME ruled Float reached
 * through an `include`, and a money difference on any of them would have been printed as an
 * ordinary value difference. "Money is never read as noise" was therefore not true of this lane
 * until the plant said so.
 *
 * A hand-written list cannot be trusted for this, because the pointer depends on every handler's
 * `include`. So the map is DERIVED: this walks the actual response bodies of the lane's routes,
 * and reports every JSON pointer whose LEAF KEY is a field carrying a verdict in
 * docs/scripts/money-verdicts/verdicts.json. The output is the map, with each pointer's verdict.
 *
 *   node scripts/m2/find-money-pointers.mjs <comparator-report.json>
 *
 * Environment: AB_POSTGRES_BASE, M2_PROBE_POSTGRES_COMPANY_ID (and the mongo pair, to cross-check
 * that the two sides expose the same money pointers - a field on one side only is itself a finding).
 */
import fs from 'node:fs';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const REPO = path.resolve(HERE, '..', '..', '..', '..');
const VERDICTS = path.join(REPO, 'docs', 'scripts', 'money-verdicts', 'verdicts.json');

const reportPath = process.argv[2];
if (!reportPath) {
  console.error('usage: find-money-pointers.mjs <comparator-report.json>');
  process.exit(2);
}
if (!fs.existsSync(VERDICTS)) {
  console.error(`CANNOT ANSWER: the verdicts artifact is missing: ${VERDICTS}`);
  process.exit(2);
}

// field name -> the set of "Model.field|VERDICT" entries that bear it. A bare field name can be
// ruled on more than one model (`rentAmount` on Lease, `monthlyRent` on Unit AND RentalProfile), so
// every candidate is printed rather than one being chosen.
const raw = JSON.parse(fs.readFileSync(VERDICTS, 'utf8'));
const verdictByField = new Map();
const collect = (node) => {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) return node.forEach(collect);
  for (const [key, value] of Object.entries(node)) {
    const m = /^([A-Z][A-Za-z0-9]*)\.([a-zA-Z0-9_]+)$/.exec(key);
    if (m) {
      const v = typeof value === 'string' ? value : value?.verdict ?? value?.kind;
      if (typeof v === 'string') {
        if (!verdictByField.has(m[2])) verdictByField.set(m[2], new Set());
        verdictByField.get(m[2]).add(`${m[1]}.${m[2]} - ${v}`);
      }
    }
    if (value && typeof value === 'object') collect(value);
  }
};
collect(raw);
if (!verdictByField.size) {
  console.error(`CANNOT ANSWER: no verdict could be read out of ${VERDICTS}`);
  process.exit(2);
}

const BASES = {
  mongo: { base: process.env.AB_MONGO_BASE || 'http://127.0.0.1:4611', company: process.env.M2_PROBE_MONGO_COMPANY_ID },
  postgres: { base: process.env.AB_POSTGRES_BASE || 'http://127.0.0.1:4612', company: process.env.M2_PROBE_POSTGRES_COMPANY_ID },
};
for (const [side, cfg] of Object.entries(BASES)) {
  if (!cfg.company) {
    console.error(`CANNOT ANSWER: the ${side} side's company id is not set`);
    process.exit(2);
  }
}

const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
// One request per route, from the report's own plans: the urls the judged pass actually used.
const firstPerRoute = new Map();
for (const r of report.perRequest) if (!firstPerRoute.has(r.route)) firstPerRoute.set(r.route, r);

const norm = (p) => p.replace(/\/\d+(?=\/|$)/g, '/[]');
/** pointer -> { routes:Set, sides:Set, fields:Set } */
const found = new Map();

function walk(node, pointer, route, side) {
  if (node === null || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    node.forEach((el, i) => walk(el, `${pointer}/${i}`, route, side));
    return;
  }
  for (const [key, value] of Object.entries(node)) {
    const child = `${pointer}/${key}`;
    if (typeof value === 'number' && verdictByField.has(key)) {
      const k = norm(child);
      const e = found.get(k) ?? { routes: new Set(), sides: new Set(), fields: verdictByField.get(key) };
      e.routes.add(route);
      e.sides.add(side);
      found.set(k, e);
    }
    walk(value, child, route, side);
  }
}

for (const [route, plan] of [...firstPerRoute.entries()].sort()) {
  for (const [side, cfg] of Object.entries(BASES)) {
    const url = side === 'mongo' ? plan.left : plan.right;
    try {
      const res = await fetch(`${cfg.base}${url}`, { headers: { 'x-harness-company-id': cfg.company } });
      const text = await res.text();
      walk(JSON.parse(text), '', route, side);
    } catch {
      // A route that cannot be read here is reported by its absence from the map, not by a throw:
      // the comparator already judged every route, and this is a survey of the bodies it saw.
    }
  }
}

console.log(`# ${found.size} pointer(s) carrying a money-verdict field, across ${firstPerRoute.size} route(s)`);
console.log('pointer|sides|verdict(s)|route(s)');
for (const [pointer, e] of [...found.entries()].sort()) {
  console.log(`${pointer}|${[...e.sides].sort().join('+')}|${[...e.fields].join(' / ')}|${[...e.routes].sort().join(' ')}`);
}
console.log('#');
console.log('# A pointer present on ONE SIDE ONLY is a finding in itself - a ruled money field that');
console.log('# the port stopped returning, or started:');
let oneSided = 0;
for (const [pointer, e] of found) if (e.sides.size === 1) {
  console.log(`#   ${pointer} on ${[...e.sides][0]} only`);
  oneSided += 1;
}
console.log(`# ${oneSided} one-sided money pointer(s)`);
