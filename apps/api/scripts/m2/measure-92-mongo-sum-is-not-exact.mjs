#!/usr/bin/env node
/*
 * Ticket 92 (review round) - IS MongoDB's $sum THE CORRECTLY ROUNDED SUM? NO, NOT IN GENERAL.
 * The first cut of ticket 92 claimed it was, from 62 of 62 per-account totals of ONE fixture. A money
 * review measured otherwise; this reproduces it on a SCRATCH mongod of this ticket's own (never the
 * shared fixture, and nothing is written: `$documents` feeds the pipeline from the request itself).
 *
 * For random cent amounts in groups of 3, 10, 50 and 200 lines it compares MongoDB's
 * `$group/$sum` with exactSum (the correctly rounded exact sum) and with the same lines REVERSED.
 *
 *   node scripts/m2/measure-92-mongo-sum-is-not-exact.mjs --mongo=mongodb://127.0.0.1:<scratch port>
 * Exit 0: at least one counterexample found (the claim "MongoDB returns the exact sum" is refuted)
 * and no miss moves a cent. Exit 1: no counterexample, or a miss that moves a cent. Exit 2: could not
 * answer. The size of each miss is reported in ulps of the exact sum and of the largest line: where
 * lines cancel, the exact sum is small and its own ulp is a poor yardstick.
 */
import { MongoClient, Double } from "mongodb";
const arg = (n) => (process.argv.find((a) => a.startsWith(`--${n}=`)) || "").split("=").slice(1).join("=");
const cannot = (m) => { console.log(JSON.stringify({ verdict: "CANNOT-ANSWER", reason: m })); process.exit(2); };
const url = arg("mongo") || cannot("--mongo missing");
if (/27017/.test(url)) cannot("this runs on a scratch mongod, never the shared fixture's");
function exactSum(values) { // the same algorithm as src/utils/exact-sum.ts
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
const ulp = (x) => { const a = Math.abs(x); if (a === 0) return Number.MIN_VALUE; const e = Math.floor(Math.log2(a)); return 2 ** (e - 52); };
const mc = new MongoClient(url, { directConnection: true });
try { await mc.connect(); } catch (e) { cannot(e.message); }
const db = mc.db("admin");
const groupSum = async (v) => (await db.aggregate([{ $documents: v.map((x) => ({ d: new Double(x) })) }, { $group: { _id: null, s: { $sum: "$d" } } }]).toArray())[0].s;
let seed = 92;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const bySize = {};
const examples = [];
let maxUlps = 0, worst = null, centMoved = 0, orderDependent = 0, trials = 0;
for (const size of [3, 10, 50, 200]) {
  bySize[size] = { trials: 400, mongoNotExact: 0 };
  for (let t = 0; t < 400; t++) {
    trials++;
    const v = Array.from({ length: size }, () => Math.round((rand() * 2 - 0.5) * 100_00) / 100);
    const ex = exactSum(v), g = await groupSum(v), gr = await groupSum([...v].reverse());
    if (g !== gr) orderDependent++;
    if (g !== ex) {
      bySize[size].mongoNotExact++;
      const u = Math.abs(g - ex) / ulp(ex);
      if (u > maxUlps) { maxUlps = u; worst = { lines: v, mongoGroupSum: g, exactSum: ex, ulpsOfTheExactSum: u, ulpsOfTheLargestLine: Math.abs(g - ex) / ulp(Math.max(...v.map(Math.abs))) }; }
      if (Math.round(g * 100) !== Math.round(ex * 100)) centMoved++;
      if (examples.length < 3) examples.push({ lines: v, mongoGroupSum: g, mongoReversed: gr, exactSum: ex });
    }
  }
}
await mc.close();
const misses = Object.values(bySize).reduce((s, b) => s + b.mongoNotExact, 0);
const ok = misses > 0 && centMoved === 0;
console.log(JSON.stringify({ verdict: ok ? "REFUTED-MONGO-SUM-IS-NOT-ALWAYS-EXACT" : "NOT-AS-CLAIMED", trials, misses, bySize, orderDependentOnReversal: orderDependent, maxUlpsFromExact: maxUlps, worst, missesThatMoveACent: centMoved, examples }, null, 2));
process.exit(ok ? 0 : 1);
