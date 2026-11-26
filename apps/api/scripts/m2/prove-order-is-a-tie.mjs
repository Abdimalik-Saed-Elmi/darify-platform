#!/usr/bin/env node
/*
 * M2 (m2-core-manager) - IS A DECLARED `(order)` DIFFERENCE ONLY THE ORDER OF TIED ROWS?
 *
 * The three `(order)` classes on the owner reads declare ONE cause: the handler orders by
 * `{ startDate: 'desc' }` alone, the rows tie on startDate, and each engine breaks the tie its own
 * way. That is a claim about every member, and until 26 November it was a sentence. This measures
 * it, per member, from the comparator's own report and the lane's own MongoDB side:
 *
 *   1. left and right hold THE SAME rows (the same resolved identities, each once), and
 *   2. BOTH sequences are non-increasing in `Ownership.startDate` - so each side honoured the
 *      ORDER BY it was given, and the two can differ only inside a run of equal startDates.
 *
 * A member that fails either is NOT explained by the tie, and the declaration's cause is false for
 * it: exit 1, and it is named. A member whose rows cannot be found is exit 2 - "could not tell".
 *
 *   node scripts/m2/prove-order-is-a-tie.mjs <comparator-report.json> <expected-differences.json>
 *   env: AB_MONGO_URL (the lane's MongoDB side, with its database name)
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { MongoClient, ObjectId } = require('mongodb');

const [reportPath, expectedPath] = process.argv.slice(2);
const out = (verdict, extra, code) => { console.log(JSON.stringify({ probe: 'prove-order-is-a-tie', verdict, ...extra }, null, 2)); process.exit(code); };
if (!reportPath || !expectedPath || !process.env.AB_MONGO_URL) out('CANNOT ANSWER', { reason: 'usage: prove-order-is-a-tie.mjs <report> <expected>, with AB_MONGO_URL set' }, 2);
const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
const expected = JSON.parse(fs.readFileSync(expectedPath, 'utf8'));

// The classes this answers for are chosen BY THEIR DECLARED CAUSE, not by a list typed here.
const CAUSE = 'the-order-of-rows-tied-on-startDate';
const classes = Object.entries(expected.classes).filter(([, c]) => c.cause === CAUSE);
if (!classes.length) out('CANNOT ANSWER', { reason: `no class declares the cause ${CAUSE}` }, 2);
// `*` stands for any run of characters; everything else is literal (no regular expression is built).
const rx = (p) => ({ test: (v) => { const parts = p.split('*'); if (parts.length === 1) return v === p; if (!v.startsWith(parts[0]) || !v.endsWith(parts[parts.length - 1])) return false; let at = parts[0].length; for (const part of parts.slice(1, -1)) { const k = v.indexOf(part, at); if (k < 0) return false; at = k + part.length; } return at <= v.length - parts[parts.length - 1].length; } });

const client = new MongoClient(process.env.AB_MONGO_URL);
await client.connect();
const ownership = client.db().collection('Ownership');
const members = [];
let bad = 0;
let unknown = 0;
for (const [name, klass] of classes) {
  const match = rx(klass.keyPattern);
  for (const d of report.differences.filter((x) => match.test(x.key))) {
    const row = { class: name, key: d.key, rows: d.left.length };
    const same = d.left.length === d.right.length && [...d.left].sort().join() === [...d.right].sort().join() && new Set(d.left).size === d.left.length;
    const docs = await ownership.find({ _id: { $in: d.left.map((id) => new ObjectId(id)) } }, { projection: { startDate: 1 } }).toArray();
    const at = new Map(docs.map((x) => [String(x._id), x.startDate?.getTime()]));
    const missing = [...d.left, ...d.right].filter((id) => !Number.isFinite(at.get(id)));
    if (missing.length) { row.verdict = 'ROWS NOT FOUND'; row.missing = [...new Set(missing)]; unknown += 1; members.push(row); continue; }
    const desc = (ids) => ids.every((id, i) => i === 0 || at.get(ids[i - 1]) >= at.get(id));
    row.sameRows = same;
    row.leftHonoursOrderBy = desc(d.left);
    row.rightHonoursOrderBy = desc(d.right);
    row.positionsThatDiffer = d.left.filter((id, i) => id !== d.right[i]).length;
    const runs = new Map();
    for (const id of d.left) runs.set(at.get(id), (runs.get(at.get(id)) ?? 0) + 1);
    row.tiedRuns = [...runs.entries()].map(([t, n]) => `${new Date(t).toISOString()} x${n}`);
    row.verdict = same && row.leftHonoursOrderBy && row.rightHonoursOrderBy ? 'ONLY TIED ROWS MOVED' : 'NOT EXPLAINED BY THE TIE';
    if (row.verdict !== 'ONLY TIED ROWS MOVED') bad += 1;
    members.push(row);
  }
}
await client.close();
const summary = { classes: classes.length, members: members.length, onlyTiedRowsMoved: members.filter((m) => m.verdict === 'ONLY TIED ROWS MOVED').length, notExplained: bad, rowsNotFound: unknown };
if (!members.length) out('CANNOT ANSWER', { reason: 'the report holds no member of those classes', summary }, 2);
if (unknown) out('CANNOT ANSWER', { summary, members }, 2);
out(bad ? 'FAIL' : 'PASS', { takenAt: new Date().toISOString(), report: reportPath, cause: CAUSE, summary, members }, bad ? 1 : 0);
