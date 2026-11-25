#!/usr/bin/env node
/*
 * M2 — IS AN "IDENTICAL" ROUTE'S ANSWER ACTUALLY AN ANSWER?
 *
 * TAKEN FROM THE m2-core-admin LANE by m2-financial-admin rather than written a second time, with
 * ONE change, and it is a tightening: that lane classified a route from its FIRST request, and this
 * one classifies it from EVERY request the judged pass made on it. On this group the difference is
 * the whole answer - `GET /invoices/:invoiceId` is 93 requests and `GET /payments/:paymentId` is 90,
 * and a route is only ANSWERED here if at least one of its requests returned records on BOTH sides,
 * EMPTY if every one of them returned none, and MATCHED ERROR if any of them failed on both sides.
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
 * IT RE-ISSUES REQUESTS, SO IT RUNS AFTER THE JUDGED PASS, NEVER BEFORE. On this group seven of the
 * 28 reads CAN write (getOrCreateCompanySettings and ensureDefaultEmailTemplates, and the WaafiPay
 * settlement path), and scripts/m2/compare-row-counts.mjs is the measurement that says whether they
 * did: it is run before and after. That is a property of the routes, not of this script.
 *
 *   node scripts/m2/probe-identical-bodies.mjs <comparator-report.json>
 *
 * Environment: AB_MONGO_BASE, AB_POSTGRES_BASE.
 */
import fs from 'node:fs';

const MONGO = process.env.AB_MONGO_BASE || 'http://127.0.0.1:4631';
const POSTGRES = process.env.AB_POSTGRES_BASE || 'http://127.0.0.1:4632';
const reportPath = process.argv[2];
if (!reportPath) {
  console.error('usage: probe-identical-bodies.mjs <comparator-report.json>');
  process.exit(2);
}
const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));

// One request per route, taken from the report's own perRequest list: the SAME urls the judged pass
// used, so nothing here is a url this script invented.
const plansPerRoute = new Map();
const diffsPerRoute = new Map();
for (const r of report.perRequest) {
  diffsPerRoute.set(r.route, (diffsPerRoute.get(r.route) ?? 0) + r.differences);
  plansPerRoute.set(r.route, [...(plansPerRoute.get(r.route) ?? []), r]);
}

/** How many records an answer carries, by the two envelope shapes this API uses. */
function recordCount(body) {
  if (body === null || body === undefined) return 0;
  const data = typeof body === 'object' && 'data' in body ? body.data : body;
  if (data === null || data === undefined) return 0;
  if (Array.isArray(data)) return data.length;
  if (typeof data === 'object') return Object.keys(data).length;
  return 1;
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
for (const [route, plans] of [...plansPerRoute.entries()].sort()) {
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
  /*
   * EVERY request of this route, not the first. The report's own left/right urls already carry each
   * side's ids. A route is ANSWERED only if some request returned records on BOTH sides; it is
   * MATCHED ERROR if any request failed on both; otherwise every request was empty on both, and
   * EMPTY is the honest word for it.
   */
  let answered = 0;
  let empty = 0;
  let errored = 0;
  let sample = plans[0];
  let worst = { l: null, r: null };
  for (const plan of plans) {
    const [l, r] = [await get(MONGO, plan.left, MONGO_COMPANY), await get(POSTGRES, plan.right, POSTGRES_COMPANY)];
    if (!String(l.status).startsWith('2') || !String(r.status).startsWith('2')) {
      errored += 1;
      if (!worst.l) { worst = { l, r }; sample = plan; }
      continue;
    }
    if (l.records === 0 && r.records === 0) { empty += 1; if (!worst.l) { worst = { l, r }; sample = plan; } continue; }
    answered += 1;
    worst = { l, r };
    sample = plan;
  }
  const kind = errored > 0 ? 'MATCHED ERROR' : answered > 0 ? 'ANSWERED' : 'EMPTY';
  rows.push({ route, kind, l: worst.l, r: worst.r, name: `${sample.name} [${plans.length} request(s): ${answered} answered, ${empty} empty, ${errored} matched-error]` });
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
console.log('# Run scripts/m2/compare-row-counts.mjs before and after this probe: seven of these 28 reads CAN write.');
