#!/usr/bin/env node
/*
 * Ticket 92 - IN WHAT ORDER, AND HOW, EACH ENGINE SUMS THE CHART OF ACCOUNTS' JOURNAL LINES.
 * getLedgerTotals (src/services/books/books.service.ts) totals JournalLine.debit / .credit per Ledger
 * Account with a Prisma groupBy `_sum`. This reads ONE lane build's two databases (never the shared
 * fixture) and, for every Ledger Account of the Company Book, sets beside each other:
 *
 *   mongoSum      MongoDB's own $group/$sum - what the reference arm returns
 *   exact         the correctly rounded exact sum of the same lines (exactSum, order-independent)
 *   naiveById     left-to-right addition in _id order (MongoDB's natural order on a lane copy)
 *   pgSql         PostgreSQL's SUM(float8), the statement Prisma emits (shortest round-trip text)
 *   pgHeapNaive   left-to-right addition in PostgreSQL HEAP order (ctid)
 *   pgPrisma      what Prisma's groupBy hands the application on PostgreSQL
 *
 *   node scripts/m2/measure-92-chart-summation.mjs --mongo=<url> --mongo-db=<db> --pg=<url>
 * Exit 0 when the measurement holds ON THE BUILD IT READS: mongoSum == exact everywhere, pgSql ==
 * pgHeapNaive everywhere. mongoSum == exact is a fact about THAT data, not about MongoDB: $sum is not
 * the exact sum in general (measure-92-mongo-sum-is-not-exact.mjs: 67 misses in 1,600 random groups).
 * Exit 1 when either does not. Exit 2 could not answer.
 */
import { MongoClient } from "mongodb";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const arg = (n) => (process.argv.find((a) => a.startsWith(`--${n}=`)) || "").split("=").slice(1).join("=");
const cannot = (m) => { console.log(JSON.stringify({ verdict: "CANNOT-ANSWER", reason: m })); process.exit(2); };
const mongoUrl = arg("mongo") || cannot("--mongo missing");
const mongoDb = arg("mongo-db") || cannot("--mongo-db missing");
const pgUrl = arg("pg") || cannot("--pg missing");
if (/27017|sukaan_b23_test/.test(mongoUrl + mongoDb)) cannot("this reads a LANE build, never the shared fixture");

// The same algorithm as src/utils/exact-sum.ts (Shewchuk / math.fsum), inlined so this script needs no TS build.
function exactSum(values) {
  const p = [];
  for (let x of values) {
    let i = 0;
    for (let j = 0; j < p.length; j++) { let y = p[j]; if (Math.abs(x) < Math.abs(y)) [x, y] = [y, x]; const hi = x + y; const lo = y - (hi - x); if (lo !== 0) p[i++] = lo; x = hi; }
    p.length = i; p.push(x);
  }
  let n = p.length; if (n === 0) return 0;
  let hi = p[--n], lo = 0;
  while (n > 0) { const x = hi; const y = p[--n]; hi = x + y; lo = y - (hi - x); if (lo !== 0) break; }
  if (n > 0 && ((lo < 0 && p[n - 1] < 0) || (lo > 0 && p[n - 1] > 0))) { const y = lo * 2; const x = hi + y; if (y === x - hi) hi = x; }
  return hi === 0 ? 0 : hi;
}
const naive = (vs) => vs.reduce((s, x) => s + x, 0);

const mc = new MongoClient(mongoUrl, { directConnection: true });
await mc.connect();
const jl = mc.db(mongoDb).collection("JournalLine");
const companyBook = { $or: [{ bookRef: null }, { bookRef: { $exists: false } }] };
const mongoLines = await jl.find(companyBook).sort({ _id: 1 }).toArray();
const mongoGroups = await jl.aggregate([{ $match: companyBook }, { $group: { _id: "$ledgerAccountId", d: { $sum: "$debit" }, c: { $sum: "$credit" } } }]).toArray();
await mc.close();

const { PrismaClient } = require("../../node_modules/.prisma/client-postgres");
const pg = new PrismaClient({ datasources: { db: { url: pgUrl } } });
const heap = await pg.$queryRawUnsafe(`SELECT jl.ctid::text AS ctid, la.legacy_id AS la, jl.debit, jl.credit FROM journal_line jl JOIN ledger_account la ON la.id = jl.ledger_account_id WHERE jl.book_ref IS NULL`);
const ct = (s) => s.slice(1, -1).split(",").map(Number);
heap.sort((a, b) => { const [p1, o1] = ct(a.ctid); const [p2, o2] = ct(b.ctid); return p1 - p2 || o1 - o2; });
const sql = await pg.$queryRawUnsafe(`SELECT la.legacy_id AS la, SUM(jl.debit)::text AS d, SUM(jl.credit)::text AS c FROM journal_line jl JOIN ledger_account la ON la.id = jl.ledger_account_id WHERE jl.book_ref IS NULL GROUP BY la.legacy_id`);
const legacyOf = new Map((await pg.ledgerAccount.findMany({ select: { id: true, legacyId: true } })).map((l) => [l.id, l.legacyId]));
const prismaGroups = await pg.journalLine.groupBy({ by: ["ledgerAccountId"], where: { bookRef: null }, _sum: { debit: true, credit: true } });
await pg.$disconnect();

const rows = [];
for (const g of mongoGroups) {
  const la = String(g._id);
  for (const [side, key, col] of [["debit", "d", "debit"], ["credit", "c", "credit"]]) {
    const lines = mongoLines.filter((l) => String(l.ledgerAccountId) === la).map((l) => Number(l[col]));
    const heapLines = heap.filter((h) => h.la === la).map((h) => Number(h[col]));
    const pr = prismaGroups.find((p) => legacyOf.get(p.ledgerAccountId) === la);
    rows.push({
      ledgerAccount: la, side, lines: lines.length,
      mongoSum: g[key], exact: exactSum(lines), naiveById: naive(lines),
      pgSql: Number(sql.find((s) => s.la === la)?.[key]), pgHeapNaive: naive(heapLines), pgPrisma: pr?._sum?.[col] ?? null,
    });
  }
}
const count = (f) => rows.filter(f).length;
const out = {
  totals: rows.length,
  mongoSumEqualsExact: count((r) => r.mongoSum === r.exact),
  naiveByIdEqualsExact: count((r) => r.naiveById === r.exact),
  pgSqlEqualsPgHeapNaive: count((r) => r.pgSql === r.pgHeapNaive),
  pgSqlEqualsExact: count((r) => r.pgSql === r.exact),
  pgPrismaEqualsExact: count((r) => r.pgPrisma === r.exact),
  pgPrismaEqualsPgSql: count((r) => r.pgPrisma === r.pgSql),
  differingFromExact: rows.filter((r) => r.pgPrisma !== r.exact || r.pgSql !== r.exact || r.mongoSum !== r.exact),
};
const ok = out.mongoSumEqualsExact === rows.length && out.pgSqlEqualsPgHeapNaive === rows.length;
console.log(JSON.stringify({ verdict: ok ? "MEASURED" : "NOT-AS-CLAIMED", ...out }, null, 2));
process.exit(ok ? 0 : 1);
