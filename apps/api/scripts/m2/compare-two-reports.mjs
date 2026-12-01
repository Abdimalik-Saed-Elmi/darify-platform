#!/usr/bin/env node
/*
 * M2 (m2-associations) - IS THE VERDICT STABLE? Two comparator reports taken against THE SAME two
 * databases must agree on the verdict, the coverage, every difference by key AND content sha, and
 * every request's URL pair and status pair. Timestamps are the only thing allowed to move.
 *
 *   node scripts/m2/compare-two-reports.mjs <run1.json> <run2.json>
 *
 * 0 = stable, 1 = the two runs disagree (named), 2 = a report is missing or unreadable.
 */
import fs from 'node:fs';

const [a, b] = process.argv.slice(2);
let r1;
let r2;
try {
  r1 = JSON.parse(fs.readFileSync(a, 'utf8'));
  r2 = JSON.parse(fs.readFileSync(b, 'utf8'));
} catch (e) {
  console.error(`STABILITY CANNOT ANSWER: ${e.message}`);
  process.exit(2);
}
const pick = (r) => ({
  verdict: r.verdict,
  lane: r.lane,
  coverage: r.coverage,
  startingPoint: r.startingPoint,
  differences: r.differences.map((d) => `${d.key}|${d.contentSha}`).sort(),
  perRequest: r.perRequest.map((p) => JSON.stringify([p.route, p.name, p.left, p.right, p.status, p.differences])).sort(),
});
const p1 = pick(r1);
const p2 = pick(r2);
let bad = 0;
for (const k of Object.keys(p1)) {
  if (JSON.stringify(p1[k]) !== JSON.stringify(p2[k])) {
    console.error(`RUN 1 AND RUN 2 DISAGREE on ${k}`);
    bad++;
  }
}
if (bad) process.exit(1);
console.log(
  `stable: both runs verdict=${p1.verdict}, ${r1.coverage.comparisons} comparisons each, ` +
    `${p1.differences.length} difference(s) identical by key and content sha, every request's URLs and statuses identical`,
);
