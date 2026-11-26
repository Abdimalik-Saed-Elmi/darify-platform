#!/usr/bin/env node
/*
 * M2 (m2-accounting, taken from m2-core-admin) — IS AN "IDENTICAL" ROUTE'S ANSWER ACTUALLY AN ANSWER?
 *
 * The owner's unlock: a read route byte-identical to the old system needs no human reviewer,
 * because a byte-comparison against the live old system is a stronger oracle than any reviewer.
 * That is true - and it is only true of a route that ANSWERED. Three agreements prove much less
 * than they look, and counting them with the rest is the way a coverage number becomes a lie:
 *
 *   MATCHED ERROR   both sides answered 4xx/5xx the same way. The port did not change the failure.
 *   EMPTY           both sides answered 200 with no records - `data: []`, `data: null`, `{}`. The
 *                   handler ran, the query ran, and nothing was compared but the envelope.
 *   ANSWERED        both sides answered 200 with records. THIS is the reviewer-free verdict.
 *
 * So this re-issues one request per identical route against BOTH harness sides, measures the
 * payload, and prints the classification per route. It is the companion to coverage-table.mjs,
 * which has the statuses but not the bodies.
 *
 * IT PERTURBS STATE AND SAYS SO: three of this lane's read routes WRITE (the occupancy cache and
 * the unit event log), so this must be run AFTER the judged pass, never before, and a reload must
 * follow it before any further comparison. That is a property of the routes, not of this script.
 *
 *   node scripts/m2/probe-identical-bodies.mjs <comparator-report.json>
 *
 * Environment: AB_MONGO_BASE, AB_POSTGRES_BASE.
 */
import fs from 'node:fs';

const MONGO = process.env.AB_MONGO_BASE || 'http://127.0.0.1:4651';
const POSTGRES = process.env.AB_POSTGRES_BASE || 'http://127.0.0.1:4652';
const reportPath = process.argv[2];
if (!reportPath) {
  console.error('usage: probe-identical-bodies.mjs <comparator-report.json>');
  process.exit(2);
}
const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));

// One request per route, taken from the report's own perRequest list: the SAME urls the judged pass
// used, so nothing here is a url this script invented.
const firstPerRoute = new Map();
const diffsPerRoute = new Map();
for (const r of report.perRequest) {
  diffsPerRoute.set(r.route, (diffsPerRoute.get(r.route) ?? 0) + r.differences);
  if (!firstPerRoute.has(r.route)) firstPerRoute.set(r.route, r);
}

/*
 * HOW MUCH OF AN ANSWER AN ANSWER IS - and the first version of this got it wrong in the direction
 * that matters, which is why the rule is written out.
 *
 * It counted `Object.keys(data).length` for a non-array `data`, so
 * `GET /accounting/manual-journals` answering `{"total":0,"entries":[]}` scored TWO RECORDS on both
 * sides and was filed ANSWERED - a reviewer-free pass over an empty list. For accounting that is
 * the single easiest lie to tell: a trial balance over no journal lines matches trivially, and so
 * does an empty manual-journal list.
 *
 * So the rule is:
 *   - `data` is an ARRAY        -> its length;
 *   - `data` is an OBJECT       -> the total length of EVERY array anywhere beneath it, and when
 *                                 there are no arrays at all, 1 if any numeric or string leaf is
 *                                 non-zero / non-empty and 0 otherwise. That second clause is what
 *                                 makes `/accounting/tenant-balances` - an object of SUMS with no
 *                                 array in it - count as an answer, while `{"total":0,"entries":[]}`
 *                                 counts as none.
 *   - anything else             -> 1.
 */
function recordCount(body) {
  if (body === null || body === undefined) return 0;
  const data = typeof body === 'object' && 'data' in body ? body.data : body;
  if (data === null || data === undefined) return 0;
  if (Array.isArray(data)) return data.length;
  if (typeof data !== 'object') return 1;
  let arrays = 0;
  let arrayRecords = 0;
  let nonZeroLeaf = false;
  const walk = (node) => {
    if (node === null || node === undefined) return;
    if (Array.isArray(node)) {
      arrays += 1;
      arrayRecords += node.length;
      node.forEach(walk);
      return;
    }
    if (typeof node === 'object') {
      for (const v of Object.values(node)) walk(v);
      return;
    }
    if (typeof node === 'number' && node !== 0) nonZeroLeaf = true;
    if (typeof node === 'string' && node !== '') nonZeroLeaf = true;
    if (node === true) nonZeroLeaf = true;
  };
  walk(data);
  if (arrayRecords > 0) return arrayRecords;
  if (arrays > 0) return 0; // every array beneath it is empty: an empty list in an envelope
  return nonZeroLeaf ? 1 : 0;
}

/*
 * EACH SIDE'S COMPANY ID, read the way the comparator reads it: the MongoDB side's single Company
 * `_id`, and the PostgreSQL row whose `legacy_id` is that `_id`. Required, not optional - a probe
 * that sent one side's id to both would be measuring a scope miss, not an answer.
 */
const MONGO_COMPANY = process.env.M2_PROBE_MONGO_COMPANY_ID;
const POSTGRES_COMPANY = process.env.M2_PROBE_POSTGRES_COMPANY_ID;
if (!MONGO_COMPANY || !POSTGRES_COMPANY) {
  console.error('PROBE: M2_PROBE_MONGO_COMPANY_ID and M2_PROBE_POSTGRES_COMPANY_ID must both be set;');
  console.error('       they are different ids for the same company, which is the whole point.');
  process.exit(2);
}

const rows = [];
for (const [route, plan] of [...firstPerRoute.entries()].sort()) {
  if ((diffsPerRoute.get(route) ?? 0) !== 0) continue; // only the identical ones
  const get = async (base, url, companyId) => {
    // The same header the comparator sends, and it is DIFFERENT PER SIDE: the company's id is a
    // row id, so it is an ObjectId on one side and a cuid on the other. Sending one to both is how
    // a probe gets `200 {"data":[]}` from the side it did not scope - the silent empty answer this
    // lane's fixture already wrote its warning about.
    const res = await fetch(`${base}${url}`, { headers: { 'x-harness-company-id': companyId } });
    const text = await res.text();
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    return { status: res.status, bytes: text.length, records: recordCount(body) };
  };
  // The report's own left/right urls already carry each side's ids.
  const [l, r] = [await get(MONGO, plan.left, MONGO_COMPANY), await get(POSTGRES, plan.right, POSTGRES_COMPANY)];
  const kind = !String(l.status).startsWith('2') || !String(r.status).startsWith('2')
    ? 'MATCHED ERROR'
    : l.records === 0 && r.records === 0
      ? 'EMPTY'
      : 'ANSWERED';
  rows.push({ route, kind, l, r, name: plan.name });
}

const by = (k) => rows.filter((x) => x.kind === k);
console.log(`# ${rows.length} identical route(s), re-probed one request each against both sides`);
console.log('kind|route|mongoStatus|mongoRecords|postgresStatus|postgresRecords|sampleRequest');
for (const kind of ['ANSWERED', 'EMPTY', 'MATCHED ERROR']) {
  for (const x of by(kind)) {
    console.log(`${x.kind}|${x.route}|${x.l.status}|${x.l.records}|${x.r.status}|${x.r.records}|${x.name}`);
  }
}
console.log('#');
console.log(`# ANSWERED      ${by('ANSWERED').length}  <- reviewer-free: identical, 200, and records on both sides`);
console.log(`# EMPTY         ${by('EMPTY').length}  <- identical but nothing compared beyond the envelope`);
console.log(`# MATCHED ERROR ${by('MATCHED ERROR').length}  <- identical only because both sides failed the same way`);
console.log("# Two of this worker's read routes write: /accounting/opening-balances and");
console.log('# /accounting/reports/health-check. NEITHER is in the identical set above, so this');
console.log('# probe perturbs nothing it reports on.');
