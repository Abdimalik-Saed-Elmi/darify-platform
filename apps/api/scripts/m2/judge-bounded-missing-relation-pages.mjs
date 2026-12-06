#!/usr/bin/env node
/*
 * Ticket 70 - THE JUDGE over two summaries written by measure-bounded-missing-relation-pages.ts.
 *
 *   node scripts/m2/judge-bounded-missing-relation-pages.mjs <mongo/summary.json> <postgres/summary.json> [--bound]
 *
 * PARITY, always: for every case both arms answer the same status, the same page (labels, in
 * order) and the same pagination block (page, limit, totalItems, totalPages).
 * THE BOUND, with --bound: on the PostgreSQL arm the sorted read returned at most `limit` rows.
 * It also reports where the planted building-less Unit sat in each page, so a PASS that never
 * contained it cannot pass for one that did.
 *
 * Output: JSON. EXIT CODE IS THE VERDICT: 0 = PASS, 1 = FAIL (named), 2 = could not answer.
 */
import fs from "node:fs";

const args = process.argv.slice(2);
const bound = args.includes("--bound");
const [mPath, pPath] = args.filter((a) => !a.startsWith("--"));
const cannot = (m) => { console.log(JSON.stringify({ verdict: "CANNOT-ANSWER", reason: m }, null, 2)); process.exit(2); };
if (!mPath || !pPath) cannot("usage: judge-bounded-missing-relation-pages.mjs <mongo summary> <postgres summary> [--bound]");
let m, p;
try {
  m = JSON.parse(fs.readFileSync(mPath, "utf8"));
  p = JSON.parse(fs.readFileSync(pPath, "utf8"));
} catch (e) {
  cannot(`cannot read a summary: ${e}`);
}
if (m.arm !== "mongo") cannot(`${mPath} is the ${m.arm} arm, not mongo`);
if (p.arm !== "postgres") cannot(`${pPath} is the ${p.arm} arm, not postgres`);
const names = Object.keys(m.cases);
if (names.length === 0 || names.join() !== Object.keys(p.cases).join()) cannot("the two summaries do not hold the same cases");

const problems = [];
const rows = [];
const pg = (x) => (x ? { page: x.page, limit: x.limit, totalItems: x.totalItems, totalPages: x.totalPages } : null);
for (const n of names) {
  const a = m.cases[n];
  const b = p.cases[n];
  if (a.status !== b.status) problems.push(`${n}: status mongo ${a.status} postgres ${b.status}`);
  if (JSON.stringify(a.labels) !== JSON.stringify(b.labels)) problems.push(`${n}: page differs - mongo ${JSON.stringify(a.labels)} postgres ${JSON.stringify(b.labels)}`);
  if (JSON.stringify(pg(a.pagination)) !== JSON.stringify(pg(b.pagination))) problems.push(`${n}: pagination differs - mongo ${JSON.stringify(pg(a.pagination))} postgres ${JSON.stringify(pg(b.pagination))}`);
  const limit = b.pagination?.limit;
  if (bound && !(typeof limit === "number" && b.rowsRead <= limit)) problems.push(`${n}: UNBOUNDED on postgres - the sorted read returned ${b.rowsRead} rows for a page of limit ${limit}`);
  const plantAt = (b.labels ?? []).findIndex((l) => l === `-/${p.plantUnitNumber}`);
  rows.push({
    case: n,
    pageLength: (b.labels ?? []).length,
    totalItems: b.pagination?.totalItems ?? null,
    limit: limit ?? null,
    plantIndexInPage: plantAt,
    rowsRead: { mongo: a.rowsRead, postgres: b.rowsRead },
    sortedReads: { mongo: a.sortedReads, postgres: b.sortedReads },
  });
}
const out = {
  mongo: mPath,
  postgres: pPath,
  bound,
  cases: rows.length,
  casesWithThePlantInThePage: rows.filter((r) => r.plantIndexInPage >= 0).length,
  rows,
  problems,
  verdict: problems.length === 0 ? "PASS" : "FAIL",
};
console.log(JSON.stringify(out, null, 2));
process.exit(problems.length === 0 ? 0 : 1);
