#!/usr/bin/env node
/*
 * M2 (m2-financial-admin) - IS "THE LIST RETURNS A DIFFERENT PAGE" WHAT THE DECLARED CLASSES HOLD?
 *
 * The classes on `GET /admin/financial/invoices` declared under the cause
 * `a-page-boundary-inside-a-tie-returns-a-different-page` say: the two sides put DIFFERENT INVOICES
 * at the same address, every field of those rows then differs, and the money in the class is the
 * money of another invoice rather than a money defect. Their members are keyed by array index, so
 * the claim is about every member. This measures it from the comparator's report and the lane's
 * own MongoDB side, and it is three assertions:
 *
 *   A. EVERY MEMBER SITS ON A MISALIGNED ROW: a member at `/data/N/...` is explained only if the
 *      report also holds `/data/N/id` as "THE TWO IDS DENOTE DIFFERENT RECORDS" for the same
 *      request. A member on a row where both sides hold THE SAME invoice is a real difference in
 *      that invoice - a money one, if the pointer is money - and it is named and fails this.
 *   B. THE PAGE DIFFERS ONLY INSIDE A TIE: for each request, the invoices on the left page and on
 *      the right page carry the same MULTISET of `invoiceDate`. Both sides were given the same
 *      `orderBy invoiceDate desc`, skip and take; if they honoured it, the dates on the page are
 *      the same and only WHICH tied invoice made the page can differ.
 *   C. THE SAME INVOICE IS THE SAME MONEY: on `GET /invoices/:invoiceId`, asked once for EVERY
 *      invoice, the report holds no difference at a pointer the report's own `money.pointers`
 *      names. (The list cannot show this while its rows are misaligned; the by-id route can.)
 *
 *   node scripts/m2/prove-a-different-page-is-a-tie.mjs <comparator-report.json> <expected-differences.json>
 *   env: AB_MONGO_URL (the lane's MongoDB side, with its database name)
 *   exit 0 PASS, 1 FAIL (and what failed is named), 2 could not tell
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { MongoClient, ObjectId } = require('mongodb');

const [reportPath, expectedPath] = process.argv.slice(2);
const out = (verdict, extra, code) => { console.log(JSON.stringify({ probe: 'prove-a-different-page-is-a-tie', verdict, ...extra }, null, 2)); process.exit(code); };
if (!reportPath || !expectedPath || !process.env.AB_MONGO_URL) out('CANNOT ANSWER', { reason: 'usage: <report> <expected>, with AB_MONGO_URL set' }, 2);
const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
const expected = JSON.parse(fs.readFileSync(expectedPath, 'utf8'));

const CAUSE = 'a-page-boundary-inside-a-tie-returns-a-different-page';
const ROUTE = 'GET /api/v1/admin/financial/invoices';
const BY_ID = 'GET /api/v1/admin/financial/invoices/:invoiceId';
const classes = Object.entries(expected.classes).filter(([, c]) => c.cause === CAUSE);
if (!classes.length) out('CANNOT ANSWER', { reason: `no class declares the cause ${CAUSE}` }, 2);

// The comparator's own class key: a pointer with every array index replaced by `[]`.
const classPointer = (pointer) => pointer.split('/').map((s) => (s !== '' && String(Number(s)) === s ? '[]' : s)).join('/');
const split = (key) => { const [route, name, pointer] = key.split(' | '); return { route, name, pointer }; };

const onRoute = report.differences.filter((d) => split(d.key).route === ROUTE);
const misaligned = new Set();
for (const d of onRoute) {
  const { name, pointer } = split(d.key);
  const parts = pointer.split('/');
  if (parts.length === 4 && parts[1] === 'data' && parts[3] === 'id' && String(d.kind).includes('DIFFERENT RECORDS')) misaligned.add(`${name}#${parts[2]}`);
}

// ---- A ------------------------------------------------------------------------------------
const a = { members: 0, onMisalignedRows: 0, pageOrderMembers: 0, misalignedRows: misaligned.size, notExplained: [] };
for (const [name] of classes) {
  const wantPointer = name.slice(ROUTE.length + 1);
  for (const d of onRoute) {
    const { name: request, pointer } = split(d.key);
    // A class's keyPattern carries the pointer with `[]` for every index, so the member is matched
    // the way the comparator names its classes: same route, same index-free pointer.
    if (classPointer(pointer) !== wantPointer) continue;
    a.members += 1;
    if (pointer === '/data/(order)') { a.pageOrderMembers += 1; continue; }
    const parts = pointer.split('/');
    if (parts[1] === 'data' && misaligned.has(`${request}#${parts[2]}`)) a.onMisalignedRows += 1;
    else a.notExplained.push(d.key);
  }
}

// A PROBE THAT EXAMINED FEWER MEMBERS THAN THE COMPARATOR FOUND HAS PROVED NOTHING ABOUT THE REST.
// The count is checked against the report's own judgement of these same classes.
const judged = new Map([
  ...Object.entries(report.judgement.classesDeclared ?? {}).map(([n, c]) => [n, c.members]),
  ...(report.judgement.classesChanged ?? []).map((c) => [c.name, c.foundMembers]),
]);
a.membersTheComparatorFound = classes.reduce((sum, [n]) => sum + (judged.get(n) ?? 0), 0);

// ---- B ------------------------------------------------------------------------------------
const client = new MongoClient(process.env.AB_MONGO_URL);
await client.connect();
const invoice = client.db().collection('Invoice');
const b = [];
let unknown = 0;
for (const d of onRoute.filter((x) => split(x.key).pointer === '/data/(order)')) {
  const ids = [...new Set([...d.left, ...d.right])];
  const docs = await invoice.find({ _id: { $in: ids.map((i) => new ObjectId(i)) } }, { projection: { invoiceDate: 1 } }).toArray();
  const at = new Map(docs.map((x) => [String(x._id), x.invoiceDate?.toISOString()]));
  if (ids.some((i) => !at.get(i))) { unknown += 1; continue; }
  const dates = (side) => side.map((i) => at.get(i)).sort().join(',');
  const count = (side) => { const m = {}; for (const i of side) m[at.get(i).slice(0, 10)] = (m[at.get(i).slice(0, 10)] ?? 0) + 1; return m; };
  b.push({ request: split(d.key).name, left: d.left.length, right: d.right.length, onBothPages: d.left.filter((i) => d.right.includes(i)).length, invoiceDatesLeft: count(d.left), invoiceDatesRight: count(d.right), sameInvoiceDates: dates(d.left) === dates(d.right) });
}
await client.close();

// ---- C ------------------------------------------------------------------------------------
const moneyPointers = new Set(Object.keys(report.money?.pointers ?? {}));
const byIdRequests = report.perRequest.filter((r) => `GET ${r.route}` === BY_ID);
const byIdMoney = report.differences.filter((d) => split(d.key).route === BY_ID && moneyPointers.has(classPointer(split(d.key).pointer)));
const sourceInvoices = report.startingPoint?.mongo?.Invoice;
const c = { invoicesInTheSource: sourceInvoices, invoicesAskedById: byIdRequests.length, bothSides200: byIdRequests.filter((r) => r.status[0] === 200 && r.status[1] === 200).length, moneyPointersKnown: moneyPointers.size, moneyDifferencesOnTheSameInvoice: byIdMoney.map((d) => d.key) };

const fails = [];
if (a.notExplained.length) fails.push(`A: ${a.notExplained.length} member(s) sit on a row where both sides hold the SAME invoice`);
if (b.some((x) => !x.sameInvoiceDates)) fails.push('B: a page holds different invoice DATES on the two sides, so the difference is not inside a tie');
if (byIdMoney.length) fails.push(`C: ${byIdMoney.length} money difference(s) on the same invoice asked by id`);
if (c.invoicesAskedById !== sourceInvoices || c.bothSides200 !== sourceInvoices) fails.push('C: not every invoice was asked by id and answered 200 on both sides');
const body = { takenAt: new Date().toISOString(), report: reportPath, cause: CAUSE, classes: classes.length, A: a, B: b, C: c, fails };
if (unknown || !moneyPointers.size || !b.length || !a.members || a.members !== a.membersTheComparatorFound) out('CANNOT ANSWER', body, 2);
out(fails.length ? 'FAIL' : 'PASS', body, fails.length ? 1 : 0);
