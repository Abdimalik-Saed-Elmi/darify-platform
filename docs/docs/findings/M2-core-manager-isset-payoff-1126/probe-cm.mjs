// probe-cm.mjs : re-issue the three building-report requests of the judged pass to both sides AS THE MANAGER, save both bodies, list every numeric.
import fs from 'node:fs'; import { createRequire } from 'node:module'; import { execFileSync } from 'node:child_process';
const require = createRequire('C:/dev/sukaan-wt/hyg-cm/apps/api/package.json'); const { MongoClient } = require('mongodb');
const [,, rep, out, pgdb] = process.argv; const report = JSON.parse(fs.readFileSync(rep, 'utf8'));
const c = new MongoClient('mongodb://127.0.0.1:27234/?replicaSet=m2pay'); await c.connect(); const db = c.db('m2_core_manager_mongo_isset');
const psql = (q) => execFileSync('docker', ['exec', 'sukaan-pg', 'psql', '-U', 'sukaan', '-d', pgdb, '-t', '-A', '-c', q], { encoding: 'utf8' }).trim();
const company = await db.collection('Company').findOne({}); const MC = String(company._id); const PC = psql(`select id from company where legacy_id='${MC}'`);
const norm = (p) => p.replace(/\/\d+(?=\/|$)/g, '/[]'); const nums = new Map(); let i = 0;
const walk = (n, p, side) => { if (n === null || typeof n !== 'object') return; if (Array.isArray(n)) return n.forEach((e, k) => walk(e, `${p}/${k}`, side)); for (const [k, v] of Object.entries(n)) { const q = `${p}/${k}`; if (typeof v === 'number') { const e = nums.get(norm(q)) ?? { m: [], p: [] }; e[side].push(v); nums.set(norm(q), e); } walk(v, q, side); } };
const count = (d) => { let n = 0; const w = (x) => { if (Array.isArray(x)) { n += x.length; x.forEach(w); } else if (x && typeof x === 'object') Object.values(x).forEach(w); }; w(d); return n; };
for (const r of report.perRequest) { if (!/buildings\/:buildingId\/report$/.test(r.route)) continue; i++;
  const email = /manager (\S+):/.exec(r.name)[1]; const u = await db.collection('User').findOne({ email }); const MU = String(u._id); const PU = psql(`select id from "user" where legacy_id='${MU}'`);
  const MB = r.left.split('/')[5], PB = r.right.split('/')[5];
  const get = async (base, url, h) => { const res = await fetch(base + url, { headers: h }); return { status: res.status, body: await res.json() }; };
  const L = await get('http://127.0.0.1:4771', r.left, { 'x-harness-company-id': MC, 'x-harness-user-id': MU, 'x-harness-user-role': 'MANAGER', 'x-harness-building-ids': MB });
  const R = await get('http://127.0.0.1:4772', r.right, { 'x-harness-company-id': PC, 'x-harness-user-id': PU, 'x-harness-user-role': 'MANAGER', 'x-harness-building-ids': PB });
  fs.writeFileSync(`${out}/${i}-mongo.json`, JSON.stringify({ name: r.name, url: r.left, ...L }, null, 1)); fs.writeFileSync(`${out}/${i}-postgres.json`, JSON.stringify({ name: r.name, url: r.right, ...R }, null, 1));
  walk(L.body, '', 'm'); walk(R.body, '', 'p');
  console.log(`${L.status}/${R.status} array records ${count(L.body.data)}/${count(R.body.data)} top-level keys ${Object.keys(L.body.data ?? {}).length}/${Object.keys(R.body.data ?? {}).length} [${r.name}]`);
}
console.log('--NUMERIC (all three requests)');
for (const [k, e] of [...nums].sort()) { const eq = e.m.length === e.p.length && e.m.every((x, j) => x === e.p[j]); console.log(`${eq ? 'EQ  ' : 'DIFF'} ${k} n=${e.m.length}/${e.p.length} mongo=${JSON.stringify(e.m.slice(0, 6))} postgres=${JSON.stringify(e.p.slice(0, 6))}`); }
await c.close();
