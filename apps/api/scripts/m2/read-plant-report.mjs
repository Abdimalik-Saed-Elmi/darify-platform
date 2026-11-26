#!/usr/bin/env node
/*
 * M2 (worker `m2-sales-settings`) - WHAT A PLANT REDDENED, read out of the comparator's JSON report
 * and never out of its prose.
 *
 * For the UNDECLARED differences of one judged pass (the report's `judgement.unexpected` keys) it
 * prints, per route and normalised pointer: how many, whether EVERY one of them was tagged MONEY,
 * and one sample of both sides. The line a plant exists to earn is the last one: UNTAGGED 0.
 *
 *   node scripts/m2/read-plant-report.mjs <comparator-report.json> [--out=<summary.json>]
 *
 * Exit 0 = the report's verdict is FAIL, it has undeclared differences, and every one of them is
 *          money-tagged (the plant reddened, and reddened as money).
 *      1 = anything else (it did not redden, or something reddened untagged).
 *      2 = no report, or not a report.
 */
import fs from "node:fs";

const argv = process.argv.slice(2);
const file = argv.find((a) => !a.startsWith("--"));
const outPath = (argv.find((a) => a.startsWith("--out=")) || "").slice(6) || null;
if (!file || !fs.existsSync(file)) {
  console.error("READ-PLANT-CANNOT-ANSWER: no report at " + file);
  process.exit(2);
}
const report = JSON.parse(fs.readFileSync(file, "utf8"));
if (!report.judgement || !Array.isArray(report.differences)) {
  console.error("READ-PLANT-CANNOT-ANSWER: the file is not a comparator report (no judgement / differences)");
  process.exit(2);
}
const unexpected = new Set(report.judgement.unexpected);
const norm = (p) => String(p).replace(/\/\d+(?=\/|$)/g, "/[]");
const groups = new Map();
const requests = new Set();
for (const d of report.differences) {
  if (!unexpected.has(d.key)) continue;
  const [route, request] = d.key.split(" | ");
  requests.add(`${route} | ${request}`);
  const k = `${route} ${norm(d.pointer)}`;
  const g = groups.get(k) ?? { route, pointer: norm(d.pointer), differences: 0, moneyTagged: 0, sample: { left: d.left, right: d.right } };
  g.differences += 1;
  if (d.money) g.moneyTagged += 1;
  groups.set(k, g);
}
const rows = [...groups.values()].sort((a, b) => `${a.route} ${a.pointer}`.localeCompare(`${b.route} ${b.pointer}`));
const total = rows.reduce((a, g) => a + g.differences, 0);
const tagged = rows.reduce((a, g) => a + g.moneyTagged, 0);
const out = {
  gate: "m2-sales-settings-plant-reading",
  reportVerdict: report.verdict,
  undeclaredDifferences: total,
  moneyTagged: tagged,
  untagged: total - tagged,
  requestsReddened: requests.size,
  routesReddened: [...new Set(rows.map((g) => g.route))],
  declaredClassesMoved: (report.judgement.classesChanged ?? []).length + (report.judgement.classesStale ?? []).length,
  pointers: rows,
};
out.verdict = report.verdict === "FAIL" && total > 0 && out.untagged === 0 ? "PASS" : "FAIL";
if (outPath) fs.writeFileSync(outPath, JSON.stringify(out, null, 1) + "\n");
console.log(`# report verdict ${report.verdict}; ${total} undeclared difference(s) on ${requests.size} request(s) of ${out.routesReddened.length} route(s)`);
for (const g of rows) console.log(`${String(g.differences).padStart(3)}  ${g.moneyTagged === g.differences ? "MONEY   " : "UNTAGGED"}  ${g.route} ${g.pointer}  ${JSON.stringify(g.sample.left)} -> ${JSON.stringify(g.sample.right)}`);
console.log(`# MONEY-TAGGED ${tagged} of ${total}; UNTAGGED ${total - tagged}; declared classes moved: ${out.declaredClassesMoved}`);
console.log(`# READ-PLANT-${out.verdict}`);
process.exit(out.verdict === "PASS" ? 0 : 1);
