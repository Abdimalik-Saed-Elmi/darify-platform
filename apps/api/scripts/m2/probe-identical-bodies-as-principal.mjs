#!/usr/bin/env node
/*
 * M2 (m2-core-manager) - IS AN "IDENTICAL" ROUTE'S ANSWER ACTUALLY AN ANSWER, asked AS THE PRINCIPAL.
 *
 * The accounting lane's probe-identical-bodies.mjs sends only the company header, and every one of
 * this lane's routes is scoped to a manager, so it answers 403 on both sides and files all of them
 * MATCHED ERROR - a property of the probe, not of the routes. This one resolves the manager named
 * in the request to his id and his assigned buildings ON EACH SIDE, the way run.ts does, re-issues
 * EVERY request of every identical route, and classifies the ROUTE by its best request:
 *
 *   ANSWERED       at least one request answered 2xx on both sides with records
 *   EMPTY          2xx on both sides, and no request returned a record
 *   MATCHED ERROR  no request answered 2xx on both sides
 *
 *   node scripts/m2/probe-identical-bodies-as-principal.mjs <comparator-report.json>
 *   env: AB_MONGO_BASE AB_POSTGRES_BASE AB_MONGO_URL AB_POSTGRES_URL [M2_PG_CONTAINER]
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { MongoClient } = require('mongodb');
const { execFileSync } = require('node:child_process');

const report = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const mongo = new MongoClient(process.env.AB_MONGO_URL);
await mongo.connect();
const db = mongo.db();
// PostgreSQL is asked through the container's own psql: this package has no `pg` driver of its own.
const PG_DB = new URL(process.env.AB_POSTGRES_URL).pathname.slice(1);
const pgId = async (table, legacy) => {
  if (!/^[0-9a-f]{24}$/.test(legacy) || !/^[a-z_]+$/.test(table)) throw new Error(`refusing to build SQL from ${table} / ${legacy}`);
  return execFileSync('docker', ['exec', process.env.M2_PG_CONTAINER || 'sukaan-pg', 'psql', '-U', 'sukaan', '-d', PG_DB, '-t', '-A', '-c', `select id from "${table}" where legacy_id = '${legacy}'`], { encoding: 'utf8' }).trim();
};

const company = await db.collection('Company').findOne({});
const companyIds = [String(company._id), await pgId('company', String(company._id))];
const principals = new Map();
async function principal(email) {
  if (principals.has(email)) return principals.get(email);
  const u = await db.collection('User').findOne({ email });
  if (!u) throw new Error(`no User ${email}`);
  const assignments = await db.collection('StaffAssignment').find({ userId: u._id }).toArray();
  // the same filter lanes.ts applies when it builds the manager's principal
  const buildings = [...new Set(assignments.filter((a) => a.isActive !== false && a.isDeleted !== true).map((a) => String(a.buildingId)).filter((b) => b !== 'undefined' && b !== 'null'))];
  const p = { mongo: { user: String(u._id), buildings }, pg: { user: await pgId('user', String(u._id)), buildings: await Promise.all(buildings.map((b) => pgId('building', b))) } };
  principals.set(email, p);
  return p;
}
function recordCount(body) {
  if (body === null || body === undefined) return 0;
  const data = typeof body === 'object' && 'data' in body ? body.data : body;
  if (data === null || data === undefined) return 0;
  if (Array.isArray(data)) return data.length;
  if (typeof data !== 'object') return 1;
  let arrays = 0, arrayRecords = 0, nonZeroLeaf = false;
  const walk = (n) => {
    if (n === null || n === undefined) return;
    if (Array.isArray(n)) { arrays += 1; arrayRecords += n.length; n.forEach(walk); return; }
    if (typeof n === 'object') { Object.values(n).forEach(walk); return; }
    if ((typeof n === 'number' && n !== 0) || (typeof n === 'string' && n !== '') || n === true) nonZeroLeaf = true;
  };
  walk(data);
  if (arrayRecords > 0) return arrayRecords;
  if (arrays > 0) return 0;
  return nonZeroLeaf ? 1 : 0;
}
const diffs = new Map();
for (const r of report.perRequest) diffs.set(r.route, (diffs.get(r.route) ?? 0) + r.differences);
const routes = new Map();
let disagreed = 0;
for (const r of report.perRequest) {
  if (diffs.get(r.route) !== 0) continue;
  const m = /^manager (\S+):/.exec(r.name);
  if (!m) throw new Error(`this probe only knows the manager principal, and met: ${r.name}`);
  const p = await principal(m[1]);
  const get = async (base, url, i, side) => {
    const res = await fetch(`${base}${url}`, { headers: { 'x-harness-company-id': companyIds[i], 'x-harness-user-id': side.user, 'x-harness-user-role': 'MANAGER', 'x-harness-building-ids': side.buildings.join(',') } });
    const text = await res.text();
    let body = null;
    try { body = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, records: recordCount(body) };
  };
  const l = await get(process.env.AB_MONGO_BASE, r.left, 0, p.mongo);
  const g = await get(process.env.AB_POSTGRES_BASE, r.right, 1, p.pg);
  // The probe must reproduce the statuses the judged pass recorded, or it is asking as somebody else.
  if (l.status !== r.status[0] || g.status !== r.status[1]) disagreed += 1;
  const ok = String(l.status).startsWith('2') && String(g.status).startsWith('2');
  const row = routes.get(r.route) ?? { requests: 0, bothOk: 0, withRecords: 0, statuses: new Set() };
  row.requests += 1;
  row.statuses.add(`${l.status}/${g.status}`);
  if (ok) row.bothOk += 1;
  if (ok && l.records > 0 && g.records > 0) row.withRecords += 1;
  routes.set(r.route, row);
}
await mongo.close();
const rows = [...routes.entries()].sort().map(([route, x]) => ({ route, kind: x.withRecords > 0 ? 'ANSWERED' : x.bothOk > 0 ? 'EMPTY' : 'MATCHED ERROR', requests: x.requests, bothSides2xx: x.bothOk, bothSides2xxWithRecords: x.withRecords, statuses: [...x.statuses] }));
const count = (k) => rows.filter((x) => x.kind === k).length;
console.log(JSON.stringify({ probe: 'probe-identical-bodies-as-principal', verdict: disagreed ? 'CANNOT ANSWER' : 'ANSWERED', statusesDisagreeingWithTheJudgedPass: disagreed, identicalRoutes: rows.length, answered: count('ANSWERED'), empty: count('EMPTY'), matchedError: count('MATCHED ERROR'), rows }, null, 2));
process.exit(disagreed ? 2 : 0);
