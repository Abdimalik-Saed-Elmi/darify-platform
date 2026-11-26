#!/usr/bin/env node
/*
 * M2 (worker `m2-admin-reports`) - WHAT A PLANT REDDENED, read out of the comparator's REPORT.
 *
 * A plant is only evidence if what it reddened is written down: which routes, which pointers, how
 * many differences, and - the part two lanes found the hard way - WHETHER EVERY ONE OF THEM WAS
 * TAGGED MONEY. An untagged difference on a planted money field is a hole in the money map, found
 * by the one experiment that can find it.
 *
 * It reads `judgement.unexpected` (the differences no declaration covers) from the report JSON.
 * Nothing is read from the comparator's printed output.
 *
 *   node scripts/m2/summarise-plant.mjs <comparator-report.json> --arm "<what was planted>" [--out f.json]
 *
 * Exit 0 the plant reddened something and every reddened difference is money-tagged
 *      1 it reddened NOTHING (a plant that cannot redden), or a reddened difference is UNTAGGED
 *      2 cannot answer (no report, or the report's verdict is not FAIL)
 */
import fs from "node:fs";

const argv = process.argv.slice(2);
const reportPath = argv.find((a) => !a.startsWith("--") && a !== argv[argv.indexOf("--arm") + 1] && a !== argv[argv.indexOf("--out") + 1]);
const arm = argv.includes("--arm") ? argv[argv.indexOf("--arm") + 1] : "(unnamed)";
const OUT = argv.includes("--out") ? argv[argv.indexOf("--out") + 1] : null;
const cannot = (m) => {
  process.stderr.write(`SUMMARISE-PLANT CANNOT ANSWER: ${m}\n`);
  process.exit(2);
};
if (!reportPath || !fs.existsSync(reportPath)) cannot(`no report at ${reportPath}`);
const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
if (report.verdict !== "FAIL" && report.verdict !== "PASS") cannot(`the report's verdict is ${JSON.stringify(report.verdict)}`);

const norm = (p) => p.replace(/\/\d+(?=\/|$)/g, "/[]");
/*
 * `judgement.unexpected` is a list of difference KEYS; the content is in `differences`. The first
 * version of this read each key as an object, threw on the first one, and exited 1 - which the
 * caller's own line read as "a reddened difference is untagged". A CRASH IS NOT A FINDING: every
 * key is looked up, a key with no difference behind it is a CANNOT ANSWER, and anything thrown
 * below is caught and exits 2.
 */
process.on("uncaughtException", (e) => cannot(`it threw: ${e.message}`));
const byKey = new Map(report.differences.map((d) => [d.key, d]));
const unexpected = (report.judgement?.unexpected ?? []).map((key) => {
  const d = typeof key === "string" ? byKey.get(key) : key;
  if (!d) cannot(`the report names an undeclared difference it does not carry: ${JSON.stringify(key)}`);
  return d;
});
const moneyOf = new Map(report.differences.map((d) => [d.key, d.money ?? null]));
const byPointer = new Map();
for (const d of unexpected) {
  const route = d.key.split(" | ")[0].replace(/^GET /, "");
  const k = `${route} ${norm(d.pointer ?? d.key.split(" | ").pop())}`;
  const e = byPointer.get(k) ?? { differences: 0, tagged: 0, sample: { left: d.left, right: d.right }, tag: null };
  e.differences += 1;
  const money = moneyOf.get(d.key) ?? d.money ?? null;
  if (money) {
    e.tagged += 1;
    e.tag = money.slice(0, 90);
  }
  byPointer.set(k, e);
}
const rows = [...byPointer.entries()].sort().map(([pointer, e]) => ({ pointer, ...e }));
const routes = [...new Set(rows.map((r) => r.pointer.split(" ")[0]))];
const untagged = rows.filter((r) => r.tagged !== r.differences);
const out = {
  arm,
  reportVerdict: report.verdict,
  reportTakenAt: report.takenAt,
  reddened: { differences: unexpected.length, pointers: rows.length, routes: routes.length, routeList: routes },
  moneyTagged: { differences: rows.reduce((a, r) => a + r.tagged, 0), of: unexpected.length, untaggedPointers: untagged.map((r) => r.pointer) },
  alsoMoved: { stale: (report.judgement?.stale ?? []).length, changed: (report.judgement?.changed ?? []).length, classesChanged: (report.judgement?.classesChanged ?? []).length },
  byPointer: rows,
};
if (OUT) fs.writeFileSync(OUT, `${JSON.stringify(out, null, 2)}\n`);
process.stdout.write(`${arm}: verdict ${report.verdict}, ${unexpected.length} undeclared difference(s) on ${rows.length} pointer(s) of ${routes.length} route(s); ${out.moneyTagged.differences} of ${unexpected.length} money-tagged\n`);
for (const r of rows) process.stdout.write(`  ${String(r.differences).padStart(3)}  ${r.tagged === r.differences ? "MONEY " : "UNTAGGED"}  ${r.pointer}   ${JSON.stringify(r.sample.left)} -> ${JSON.stringify(r.sample.right)}\n`);
if (!unexpected.length) {
  process.stderr.write("THE PLANT REDDENED NOTHING\n");
  process.exit(1);
}
process.exit(untagged.length ? 1 : 0);
