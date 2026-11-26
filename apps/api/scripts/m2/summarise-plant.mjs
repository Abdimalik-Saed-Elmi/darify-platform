#!/usr/bin/env node
/*
 * M2 (m2-hrm-branches) - WHAT DID A PLANT REDDEN, AND WAS EACH REDDENED POINTER TAGGED AS MONEY?
 *
 * Reads a comparator report taken WHILE a plant was in a database and prints every undeclared
 * difference with both sides' values and its money tag. An untagged reddened pointer on a money
 * plant is a hole in the money map, and is the thing this exists to count.
 *
 *   node scripts/m2/summarise-plant.mjs <comparator-report.json> [--out=<file.json>]
 *
 * Exit 0 = the report's verdict is FAIL and it names at least one undeclared difference (the plant
 * was SEEN). Exit 1 = the verdict is PASS or nothing undeclared reddened (the plant was NOT seen -
 * the worse outcome). Exit 2 = it cannot answer.
 */
import fs from "node:fs";

const args = process.argv.slice(2);
const reportPath = args.find((a) => !a.startsWith("--"));
const out = (args.find((a) => a.startsWith("--out=")) || "").slice(6);
if (!reportPath) {
  process.stderr.write("PLANT-SUMMARY-CANNOT-ANSWER: usage: summarise-plant.mjs <comparator-report.json>\n");
  process.exit(2);
}
let r;
try {
  r = JSON.parse(fs.readFileSync(reportPath, "utf8"));
} catch (e) {
  process.stderr.write(`PLANT-SUMMARY-CANNOT-ANSWER: ${String(e.message)}\n`);
  process.exit(2);
}
const byKey = new Map(r.differences.map((d) => [d.key, d]));
const rows = r.judgement.unexpected.map((key) => {
  const d = byKey.get(key) ?? {};
  const [route, plan, pointer] = key.split(" | ");
  return { route: route.replace(/^GET /, ""), plan, pointer, left: d.left, right: d.right, money: d.money ?? null, kind: d.kind };
});
const routes = [...new Set(rows.map((x) => x.route))].sort();
const summary = {
  gate: "m2-plant-summary",
  reportVerdict: r.verdict,
  takenAt: r.takenAt,
  undeclaredDifferences: rows.length,
  taggedMoney: rows.filter((x) => x.money).length,
  untagged: rows.filter((x) => !x.money).length,
  routesReddened: routes,
  otherJudgement: { stale: r.judgement.stale.length, changed: r.judgement.changed.length, classesChanged: r.judgement.classesChanged.length, classesStale: r.judgement.classesStale.length },
  rows,
};
if (out) fs.writeFileSync(out, `${JSON.stringify(summary, null, 2)}\n`);
process.stdout.write(`verdict ${r.verdict}: ${rows.length} undeclared difference(s) on ${routes.length} route(s); ${summary.taggedMoney} tagged money, ${summary.untagged} untagged\n`);
for (const x of rows) process.stdout.write(`  ${x.money ? "MONEY   " : "UNTAGGED"} ${x.route} | ${x.plan} | ${x.pointer}  ${JSON.stringify(x.left)} -> ${JSON.stringify(x.right)}\n`);
process.exit(r.verdict === "FAIL" && rows.length > 0 ? 0 : 1);
