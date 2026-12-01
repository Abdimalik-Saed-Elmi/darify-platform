#!/usr/bin/env node
/*
 * M2 (m2-associations) - THE SEED: an association graph written into THIS LANE'S OWN SOURCE COPY
 * through THE APPLICATION'S OWN WRITE ROUTES, before either compared side is loaded.
 *
 * WHY THERE IS A SEED AT ALL, measured rather than assumed (1 December 2026): the shared source
 * sukaan_b23_test has EVERY assoc_* collection empty, and its Company's `assoc` Entitlement is
 * `suspended`, which current-use.ts reads as use "none". Loaded as it stands, all 16 read routes of
 * this lane answer `403 MODULE_DISABLED` on both sides before any handler runs - identical, and
 * proving nothing about the association services, the money they compute, or the order they list in.
 *
 * WHAT MAKES THE SEED HONEST:
 *   - it writes ONLY to the lane's own copy (m2_associations_src on the lane's own mongod), never to
 *     the shared source, and never to either compared database: both are loaded from the seeded copy
 *     afterwards, so the A/B still compares ONE starting point on two providers;
 *   - every row is written by the APPLICATION, through its own routes, validation and services,
 *     served from the MongoDB provider - the same code path a person at the screen takes. Nothing is
 *     inserted by hand, so no row can hold a shape the product would never write;
 *   - every request and its answer is kept in the report this writes, and every expected status is
 *     asserted: a seed step that did not land fails the seed (exit 1), it is not skipped.
 *
 * WHAT IT WRITES, in order:
 *    1. the Company's `assoc` Entitlement suspended -> active, by platform staff (GLOBAL_ADMIN), with a
 *       reason - setEntitlement's own transaction, which also writes its EntitlementChange;
 *    2. Waberi Heights (14 units, every one owned, no Property Management role) attached as a NEW
 *       association, WHOLE_PERIOD, equal quotas, two shared parts and a committee of two;
 *    3. Bakara Plaza (12 units, two with no owner, no PM role) attached as a second, PRO_RATA;
 *    4. a NEW Cash & Bank account made on the Cash & Bank screen's own route, and given to association
 *       1 as its money account (PATCH): association-accounts.ts refuses an account that already holds
 *       Company money, so the source's four accounts cannot be used;
 *    5. budgets: association 1 for September-October 2026 (ONE budget of two months) and for November,
 *       association 2 for September (a levy period is its budget's period: levy-run.service.ts:159);
 *    6. a levy exclusion, for September, of one of association 2's two units that have no owner (only
 *       a unit with no owner may be excluded);
 *    7. levy runs: association 1 September (two months) and November, association 2 September;
 *    8. three levy payments on association 1: one part-payment, one settling, one later CANCELLED
 *       through the correction route (a reversal, never an edit);
 *    9. a three-way reconciliation of association 1 for September.
 *
 *   node scripts/m2/seed-associations.mjs --base=http://127.0.0.1:4701 --report=<path>
 *
 * 0 = every step landed with its expected status; 1 = a step did not (named); 2 = cannot answer.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { MongoClient } = require('mongodb');

const argv = process.argv.slice(2);
const flag = (n) => (argv.find((a) => a.startsWith(`--${n}=`)) || '').split('=').slice(1).join('=');
const BASE = flag('base');
const REPORT = flag('report');
const SRC_URL = process.env.AB_SOURCE_MONGO_URL;
const SRC_DB = process.env.AB_SOURCE_MONGO_DB;
if (!BASE || !REPORT || !SRC_URL || !SRC_DB) {
  console.error('SEED CANNOT ANSWER: --base, --report, AB_SOURCE_MONGO_URL and AB_SOURCE_MONGO_DB are all required');
  process.exit(2);
}
if (/sukaan_b23_test/.test(SRC_DB) || /:27017\b/.test(SRC_URL)) {
  console.error('SEED CANNOT ANSWER: refusing to seed the SHARED source; the seed writes only the lane copy');
  process.exit(2);
}

const steps = [];
const finish = (code, why) => {
  fs.writeFileSync(REPORT, `${JSON.stringify({ base: BASE, sourceCopy: SRC_DB, verdict: code === 0 ? 'SEEDED' : 'NOT SEEDED', why: why ?? null, steps }, null, 2)}\n`);
  if (why) console.error(why);
  process.exit(code);
};

// ---- what the seed is built from: the lane copy's own rows, READ ---------------------------
const client = new MongoClient(SRC_URL);
await client.connect();
const db = client.db(SRC_DB);
const company = (await db.collection('Company').find({}).toArray());
if (company.length !== 1) finish(2, `SEED CANNOT ANSWER: the copy holds ${company.length} companies`);
const companyId = String(company[0]._id);
const users = await db.collection('User').find({ isDeleted: { $ne: true } }).sort({ email: 1 }).toArray();
const admin = users.find((u) => u.role === 'ADMIN' && String(u.companyId) === companyId);
const platform = users.find((u) => u.role === 'GLOBAL_ADMIN');
if (!admin || !platform) finish(2, 'SEED CANNOT ANSWER: the copy has no ADMIN of the company or no GLOBAL_ADMIN');
const building = async (name) => {
  const b = await db.collection('Building').findOne({ name });
  if (!b) finish(2, `SEED CANNOT ANSWER: no building named ${name}`);
  const units = await db.collection('Unit').find({ buildingId: b._id, isDeleted: { $ne: true } }).sort({ unitNumber: 1 }).toArray();
  const owned = new Set((await db.collection('Ownership').find({ unitId: { $in: units.map((u) => u._id) }, isDeleted: { $ne: true } }).toArray()).map((o) => String(o.unitId)));
  return { id: String(b._id), units: units.map((u) => String(u._id)), unowned: units.map((u) => String(u._id)).filter((u) => !owned.has(u)) };
};
const waberi = await building('Waberi Heights');
const bakara = await building('Bakara Plaza');
const persons = await db.collection('core_persons').find({ userId: { $ne: null } }).sort({ _id: 1 }).toArray();
const accounts = await db.collection('Account').find({ companyId: company[0]._id }).sort({ _id: 1 }).toArray();
if (persons.length < 2) finish(2, 'SEED CANNOT ANSWER: the copy needs two Persons with users');
void accounts;
await client.close();

// ---- the requests -------------------------------------------------------------------------
const as = (user, role) => ({
  'content-type': 'application/json',
  'x-harness-company-id': companyId,
  'x-harness-user-id': String(user._id),
  'x-harness-user-role': role,
});
const ADMIN = as(admin, 'ADMIN');
async function call(name, method, path, body, expect, headers = ADMIN) {
  let res;
  try {
    res = await fetch(`${BASE}${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  } catch (e) {
    finish(2, `SEED CANNOT ANSWER: ${name}: the harness is not answering: ${e.message}`);
  }
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { '(unparseable)': text.slice(0, 2000) };
  }
  steps.push({ name, method, path, body: body ?? null, expected: expect, status: res.status, response: json });
  console.log(`${res.status} ${method} ${path}  (${name})`);
  if (!expect.includes(res.status)) finish(1, `SEED FAIL: ${name}: ${method} ${path} answered ${res.status}, expected ${expect.join('/')}: ${text.slice(0, 1500)}`);
  return json;
}

// The harness must be up before the first write.
let up = false;
for (let i = 0; i < 120 && !up; i++) {
  try {
    const r = await fetch(`${BASE}/__harness/identity`);
    up = r.ok;
  } catch {
    /* not yet */
  }
  if (!up) await new Promise((r) => setTimeout(r, 1000));
}
if (!up) finish(2, `SEED CANNOT ANSWER: the seed harness at ${BASE} never answered`);
const identity = await (await fetch(`${BASE}/__harness/identity`)).json();
steps.push({ name: 'seed harness identity, from its live connection', identity });
if (identity.provider !== 'mongodb' || identity.database !== SRC_DB)
  finish(2, `SEED CANNOT ANSWER: the seed harness is serving ${identity.provider}/${identity.database}, not mongodb/${SRC_DB}`);

// 1. the entitlement, by platform staff
await call('assoc entitlement suspended -> active', 'PUT', `/api/v1/global/entitlements/companies/${companyId}/assoc`,
  { status: 'active', reason: 'M2 m2-associations lane seed: the association routes are compared, so the module is switched on in the lane copy' },
  [200], as(platform, 'GLOBAL_ADMIN'));

// 2-3. two associations, each by attaching a building
const equal = (units) => ({ basis: 'EQUAL', units: units.map((unitId) => ({ unitId })) });
const a1 = await call('attach Waberi Heights as a new association', 'POST', `/api/v1/admin/associations/buildings/${waberi.id}/attachment`, {
  effectiveFrom: '2026-08-01',
  companyOwnsIt: true,
  association: { name: 'Waberi Heights Owners Association', periodApportionment: 'WHOLE_PERIOD' },
  votingRule: 'BY_QUOTA',
  quorumBasisPoints: 5000,
  sharedParts: [
    { kind: 'LIFT', name: 'Main lift' },
    { kind: 'WATER_PUMP', name: 'Roof pump', note: 'Serves floors 3 and up' },
  ],
  committee: [
    { personId: String(persons[0]._id), office: 'CHAIR' },
    { personId: String(persons[1]._id), office: 'TREASURER' },
  ],
  quotaBasis: equal(waberi.units),
}, [201]);
const a2 = await call('attach Bakara Plaza as a new association', 'POST', `/api/v1/admin/associations/buildings/${bakara.id}/attachment`, {
  effectiveFrom: '2026-08-01',
  companyOwnsIt: true,
  association: { name: 'Bakara Plaza Owners Association', periodApportionment: 'PRO_RATA' },
  votingRule: 'ONE_PER_UNIT',
  quotaBasis: equal(bakara.units),
}, [201]);
const assocIdOf = (r) => r?.data?.associationId ?? r?.data?.association?.id ?? r?.data?.attachment?.associationId;
const A1 = assocIdOf(a1);
const A2 = assocIdOf(a2);
if (!A1 || !A2) finish(1, `SEED FAIL: the attachment answers did not name their association: ${JSON.stringify(a1?.data)?.slice(0, 600)}`);

// 4. the money account
const made = await call('a Cash and Bank account of association 1, its own', 'POST', '/api/v1/admin/financial/accounts',
  { name: 'Waberi Heights OA - Salaam Bank', type: 'BANK', bankName: 'Salaam Bank', accountNumber: 'OA-0001', openingBalance: 0, openingDate: '2026-08-01' }, [201]);
const bank = { _id: made?.data?.id };
if (!bank._id) finish(1, `SEED FAIL: the account answer did not name the account: ${JSON.stringify(made)?.slice(0, 600)}`);
await call('association 1 banks into it', 'PATCH', `/api/v1/admin/associations/${A1}`, { moneyAccountId: String(bank._id) }, [200]);

// 5. budgets
await call('association 1 budget, Sep-Oct 2026', 'POST', `/api/v1/admin/assoc/associations/${A1}/budgets`, { periodStart: '2026-09-01', periodMonths: 2, totalMinor: 700000, memo: 'Lift service and cleaning' }, [201]);
await call('association 1 budget, Nov 2026', 'POST', `/api/v1/admin/assoc/associations/${A1}/budgets`, { periodStart: '2026-11-01', periodMonths: 1, totalMinor: 350003, memo: 'Pump repair' }, [201]);
await call('association 2 budget, Sep 2026', 'POST', `/api/v1/admin/assoc/associations/${A2}/budgets`, { periodStart: '2026-09-01', periodMonths: 1, totalMinor: 120001, memo: 'Guard and lights' }, [201]);

// 6. an exclusion
if (!bakara.unowned.length) finish(2, 'SEED CANNOT ANSWER: Bakara Plaza has no unit without an owner to exclude');
await call('association 2 excludes an unowned unit from September', 'POST', `/api/v1/admin/assoc/associations/${A2}/levy-exclusions`, { periodStart: '2026-09-01', unitIds: [bakara.unowned[0]], reason: 'Unsold unit; the committee waived September' }, [201]);

// 7. levy runs
/*
 * A levy run refuses a period in which a Unit has no Owner, and its refusal names the remedy itself:
 * "Record the Owner, or record an exclusion of these Units for this period with a reason". So when a
 * run answers 400 with `details.unitIds`, the seed records exactly that exclusion, for exactly
 * those Units, and runs again - the product's own instruction, taken from its own answer, and both
 * requests are kept in the report.
 */
async function levyRun(label, assocId, periodStart) {
  const path = `/api/v1/admin/assoc/associations/${assocId}/levy-runs`;
  const first = await call(`${label} levy run, ${periodStart}`, 'POST', path, { periodStart }, [201, 400]);
  if (steps[steps.length - 1].status === 201) return;
  const unitIds = first?.details?.unitIds;
  if (!Array.isArray(unitIds) || !unitIds.length) finish(1, `SEED FAIL: ${label} levy run ${periodStart} was refused for a reason other than unowned Units: ${JSON.stringify(first).slice(0, 800)}`);
  await call(`${label} excludes the unowned Units the run named, for ${periodStart}`, 'POST', `/api/v1/admin/assoc/associations/${assocId}/levy-exclusions`,
    { periodStart, unitIds, reason: 'No Owner recorded for this period; the committee excludes these Units' }, [201]);
  await call(`${label} levy run, ${periodStart}, after the exclusion`, 'POST', path, { periodStart }, [201]);
}
await levyRun('association 1', A1, '2026-09-01');
await levyRun('association 1', A1, '2026-11-01');
await levyRun('association 2', A2, '2026-09-01');

// 8. levy payments: pick the first owner of association 1 who owes for two periods
const levies = (await call('association 1 levies, read to choose a payer', 'GET', `/api/v1/admin/assoc/associations/${A1}/levies`, undefined, [200])).data ?? [];
const byPerson = new Map();
for (const l of levies) if (l.personId) byPerson.set(l.personId, [...(byPerson.get(l.personId) ?? []), l]);
const payers = [...byPerson.entries()].filter(([, ls]) => ls.length >= 2).sort(([a], [b]) => a.localeCompare(b));
if (payers.length < 2) finish(1, `SEED FAIL: association 1 has ${payers.length} owner(s) levied twice; the payment steps need two`);
const [p1, l1] = payers[0];
const [p2, l2] = payers[1];
const amountOf = (l) => l.amountMinor ?? l.totalMinor ?? l.amount;
const part = Math.max(1, Math.floor(Number(amountOf(l1[0])) / 3));
await call('owner 1 part-pays', 'POST', `/api/v1/admin/associations/${A1}/levy-payments`, { personId: p1, amountMinor: part, paidAt: '2026-09-15T09:00:00.000Z', accountId: String(bank._id), notes: 'Part payment at the office' }, [201]);
await call('owner 2 settles September', 'POST', `/api/v1/admin/associations/${A1}/levy-payments`, { personId: p2, amountMinor: Number(amountOf(l2[0])), paidAt: '2026-09-20T09:00:00.000Z', accountId: String(bank._id), levyIds: [l2[0].id] }, [201]);
const wrong = await call('owner 2 pays again, in error', 'POST', `/api/v1/admin/associations/${A1}/levy-payments`, { personId: p2, amountMinor: 5000, paidAt: '2026-11-05T09:00:00.000Z', accountId: String(bank._id) }, [201]);
const wrongId = wrong?.data?.payment?.id ?? wrong?.data?.id ?? wrong?.data?.levyPayment?.id;
if (!wrongId) finish(1, `SEED FAIL: the payment answer did not name the payment: ${JSON.stringify(wrong?.data)?.slice(0, 600)}`);
await call('the mistaken payment is cancelled by correction (a reversal, never an edit)', 'POST', `/api/v1/admin/associations/${A1}/levy-payments/${wrongId}/correct`, { reason: 'Recorded twice; the owner paid once' }, [200, 201]);

// 9. reconciliation
await call('association 1 three-way reconciliation, September', 'POST', `/api/v1/admin/associations/${A1}/reconciliations`, { periodStart: '2026-09-01', periodEnd: '2026-09-30' }, [200, 201]);

finish(0);
