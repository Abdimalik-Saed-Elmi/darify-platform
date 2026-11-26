#!/usr/bin/env node
/*
 * M2 (worker `m2-accounting`) — EVERY NUMERIC POINTER IN THIS LANE'S BODIES THAT IS *NOT* TAGGED
 * MONEY, so that the money map's completeness is a MEASUREMENT instead of a claim.
 *
 * WHY IT EXISTS, AND THE PLANT IS WHAT WROTE IT. `find-money-pointers.mjs` derives the money map
 * from the response bodies, which is a large improvement on a hand-written list - and it matches on
 * the LEAF KEY against the field names in docs/scripts/money-verdicts/verdicts.json. So it can only
 * ever find money that IS A COLUMN SOMEWHERE. The plant proved what that misses: changing ONE
 * `journal_line.debit` by 0.01 reddened four pointers and `/data/closingBalance` was not
 * money-tagged, because NO model has a Float field called `closingBalance` - it is a SUM, computed
 * in the handler, money that exists in no column and therefore in no verdict.
 *
 * An untagged money pointer is not compared loosely by this comparator - there is no epsilon
 * anywhere in it - but it is PRINTED as an ordinary value difference, and in a trial balance that is
 * the difference between "a money figure moved" and "a number moved".
 *
 * So this lists every numeric leaf the lane's bodies carry, splits it into TAGGED and UNTAGGED, and
 * leaves the untagged ones for a person: a count, a page number and a day count are numbers and are
 * not money, and only a reader can say which is which.
 *
 *   node scripts/m2/find-untagged-numeric-pointers.mjs <comparator-report.json>
 *
 * Environment: AB_MONGO_BASE, M2_PROBE_MONGO_COMPANY_ID. The MongoDB side alone, deliberately: it
 * answers 200 on all 27 routes, where the PostgreSQL side 500s on fifteen of them.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const HERE = path.dirname(new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const reportPath = process.argv[2];
if (!reportPath) {
  console.error('usage: find-untagged-numeric-pointers.mjs <comparator-report.json>');
  process.exit(2);
}
const BASE = process.env.AB_MONGO_BASE || 'http://127.0.0.1:4651';
const COMPANY = process.env.M2_PROBE_MONGO_COMPANY_ID;
if (!COMPANY) {
  console.error('FIND-UNTAGGED: M2_PROBE_MONGO_COMPANY_ID is not set');
  process.exit(2);
}

const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
const tagged = new Set(Object.keys(report.money.pointers));

const firstPerRoute = new Map();
for (const r of report.perRequest) if (!firstPerRoute.has(r.route)) firstPerRoute.set(r.route, r);

const norm = (p) => p.replace(/\/\d+(?=\/|$)/g, '/[]');
/** pointer -> { routes:Set, sample:number } */
const found = new Map();
function walk(node, pointer, route) {
  if (node === null || typeof node !== 'object') return;
  if (Array.isArray(node)) return node.forEach((el, i) => walk(el, `${pointer}/${i}`, route));
  for (const [key, value] of Object.entries(node)) {
    const child = `${pointer}/${key}`;
    if (typeof value === 'number') {
      const k = norm(child);
      const e = found.get(k) ?? { routes: new Set(), sample: value };
      e.routes.add(route);
      found.set(k, e);
    }
    walk(value, child, route);
  }
}

for (const [route, plan] of [...firstPerRoute.entries()].sort()) {
  try {
    const res = await fetch(`${BASE}${plan.left}`, { headers: { 'x-harness-company-id': COMPANY, ...(process.env.M2_PROBE_MONGO_USER_ID ? { 'x-harness-user-id': process.env.M2_PROBE_MONGO_USER_ID, 'x-harness-user-role': process.env.M2_PROBE_USER_ROLE || 'ADMIN' } : {}) } });
    walk(JSON.parse(await res.text()), '', route);
  } catch {
    // A route this probe cannot read shows up by its absence, not by a throw.
  }
}

const rows = [...found.entries()].sort();
const untagged = rows.filter(([p]) => !tagged.has(p));
console.log(`# ${rows.length} numeric pointer(s) across ${firstPerRoute.size} route(s); ${rows.length - untagged.length} TAGGED money, ${untagged.length} untagged`);
console.log('state|pointer|sample|route(s)');
for (const [p, e] of rows) {
  console.log(`${tagged.has(p) ? 'MONEY' : 'untagged'}|${p}|${e.sample}|${[...e.routes].sort().join(' ')}`);
}
console.log('#');
console.log('# An untagged pointer is a NUMBER. Only a reader can say whether it is MONEY: a count, a');
console.log('# page, a day count and a version are numbers too. Each one that IS money belongs in');
console.log('# ACCOUNTING_MONEY_POINTERS with the reason it has no verdict of its own - which, for a');
console.log('# computed total, is that it exists in no column.');
process.exit(0);
