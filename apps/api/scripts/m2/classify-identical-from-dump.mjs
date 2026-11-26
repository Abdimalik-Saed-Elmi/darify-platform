#!/usr/bin/env node
/*
 * M2 worker `m2-reports-manager` - HOW MUCH OF AN ANSWER IS AN IDENTICAL ANSWER, measured per
 * COMPARISON from the bodies the judged run itself dumped.
 *
 * WHY A THIRD TOOL, when `split-identical-routes.mjs` and `probe-identical-bodies.mjs` exist.
 *
 *   - `split-identical-routes.mjs` calls a 200 "non-empty" when its payload is not empty or absent.
 *     A REPORT IS NEVER EMPTY IN THAT SENSE: `GET /reports/communication/sms-failed` over a company
 *     with no failed message answers `{"rows":[],"pagination":{"page":1,"limit":25,"total":0}}`,
 *     and a reminder report over no reminders answers `{"remindersSent":0,"recoveredWithinWindow":0,
 *     "windowDays":7}`. Both are envelopes around nothing, both compare identical, and that tool
 *     files both REVIEWER-FREE. On this lane it said 7 reviewer-free and 2 of the 7 were empty.
 *   - `probe-identical-bodies.mjs` measures the payload properly but RE-FETCHES with a company
 *     header only. A manager route then answers 403 and the probe would measure a refusal.
 *
 * So this reads the dump (`run.ts --dump-bodies`), which is exactly what was compared, and scores
 * each side of each comparison by SUBSTANCE:
 *
 *     the number of NON-ZERO numeric leaves under `/data` (or CSV rows under `/(csv)`),
 *     not counting an echoed request parameter (`page`, `limit`, `windowDays`).
 *
 * A zero-filled timeline, an empty list and a row of zero counts all score 0. Each comparison is
 * then one of:
 *
 *     ANSWERED        200 on both sides, substance > 0 on BOTH
 *     EMPTY           200 on both sides, substance 0 on both
 *     ONE-SIDED       200 on both sides, substance on one side only (a difference the comparator
 *                     must already have reported; printed so that it cannot hide here)
 *     MATCHED-ERROR   the same non-200 status on both sides
 *     STATUS-DIFFERS  different statuses - a declared difference, never an identical answer
 *
 * and each ROUTE is filed by what its comparisons add up to. A survey, not a gate: exit 0 having
 * printed the table, 2 if it cannot read its inputs.
 *
 *   node scripts/m2/classify-identical-from-dump.mjs <comparator-report.json> <dump-dir>
 */
import fs from "node:fs";
import path from "node:path";

const [reportPath, dumpDir] = process.argv.slice(2);
if (!reportPath || !dumpDir || !fs.existsSync(reportPath) || !fs.existsSync(dumpDir)) {
  process.stderr.write("CANNOT ANSWER: usage: classify-identical-from-dump.mjs <comparator-report.json> <dump-dir> (both must exist)\n");
  process.exit(2);
}
const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
const ECHOED = new Set(["page", "limit", "windowDays"]);

function substance(body) {
  if (!body || typeof body !== "object") return 0;
  if (Array.isArray(body["(csv)"])) return body["(csv)"].length;
  let n = 0;
  const walk = (node, key) => {
    if (typeof node === "number") {
      if (node !== 0 && !ECHOED.has(key)) n += 1;
      return;
    }
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach((x) => walk(x, key));
    for (const [k, v] of Object.entries(node)) walk(v, k);
  };
  walk(body.data, "data");
  return n;
}

const files = fs.readdirSync(dumpDir).filter((f) => f.endsWith(".json")).sort();
if (files.length !== report.perRequest.length) {
  process.stderr.write(`CANNOT ANSWER: the dump holds ${files.length} comparison(s) and the report ${report.perRequest.length}; they are not the same run\n`);
  process.exit(2);
}

/** route -> { kinds: {KIND: n}, differences, lines: [] } */
const byRoute = new Map();
files.forEach((f, i) => {
  const d = JSON.parse(fs.readFileSync(path.join(dumpDir, f), "utf8"));
  const per = report.perRequest[i];
  if (per.route !== d.route || per.name !== d.name) {
    process.stderr.write(`CANNOT ANSWER: dump file ${f} is "${d.name}" and the report's comparison ${i + 1} is "${per.name}"\n`);
    process.exit(2);
  }
  const [ls, rs] = [d.left.status, d.right.status];
  const [lsub, rsub] = [substance(d.left.body), substance(d.right.body)];
  let kind;
  if (ls !== rs) kind = "STATUS-DIFFERS";
  else if (ls !== 200) kind = "MATCHED-ERROR";
  else if (lsub > 0 && rsub > 0) kind = "ANSWERED";
  else if (lsub === 0 && rsub === 0) kind = "EMPTY";
  else kind = "ONE-SIDED";
  const e = byRoute.get(d.route) ?? { kinds: {}, differences: 0, lines: [] };
  e.kinds[kind] = (e.kinds[kind] ?? 0) + 1;
  e.differences += per.differences;
  e.lines.push(`      ${kind.padEnd(14)} ${ls}/${rs}  substance ${String(lsub).padStart(4)}/${String(rsub).padEnd(4)} differences ${per.differences}  ${d.name}`);
  byRoute.set(d.route, e);
});

const buckets = { answered: [], answeredWithRefusals: [], partlyEmpty: [], emptyOnly: [], errorOnly: [], declared: [] };
for (const [route, e] of [...byRoute.entries()].sort()) {
  const k = e.kinds;
  const label = `${route}  ${JSON.stringify(k)}`;
  if (e.differences > 0 || k["STATUS-DIFFERS"] || k["ONE-SIDED"]) buckets.declared.push(label);
  else if (k.ANSWERED && !k.EMPTY && !k["MATCHED-ERROR"]) buckets.answered.push(label);
  else if (k.ANSWERED && !k.EMPTY) buckets.answeredWithRefusals.push(label);
  else if (k.ANSWERED && k.EMPTY) buckets.partlyEmpty.push(label);
  else if (k.EMPTY) buckets.emptyOnly.push(label);
  else buckets.errorOnly.push(label);
}

const out = [];
out.push(`lane ${report.lane}, verdict ${report.verdict}, ${report.perRequest.length} comparison(s) over ${byRoute.size} read route(s), taken ${report.takenAt}`);
const section = (title, list) => {
  out.push(`\n${title}: ${list.length}`);
  for (const l of list) out.push(`  ${l}`);
};
section("IDENTICAL, every comparison a 200 with substance on BOTH sides", buckets.answered);
section("IDENTICAL, every data comparison a 200 with substance on both sides, PLUS matched refusals (the plan's own negative controls)", buckets.answeredWithRefusals);
section("IDENTICAL, but SOME comparisons are empty on both sides - answered only in part", buckets.partlyEmpty);
section("IDENTICAL ONLY BECAUSE BOTH SIDES ARE EMPTY - proves nothing about the data", buckets.emptyOnly);
section("IDENTICAL ONLY AS A MATCHED ERROR - proves nothing about the data", buckets.errorOnly);
section("CARRIES A DECLARED DIFFERENCE - not a pass, goes to a reviewer", buckets.declared);
out.push(
  `\nanswered ${buckets.answered.length} | answered+refusals ${buckets.answeredWithRefusals.length} | partly-empty ${buckets.partlyEmpty.length} | empty-only ${buckets.emptyOnly.length} | error-only ${buckets.errorOnly.length} | declared ${buckets.declared.length} | total ${byRoute.size}`,
);
out.push("\n---- every comparison ----");
for (const [route, e] of [...byRoute.entries()].sort()) {
  out.push(`\n  ${route}`);
  out.push(...e.lines);
}
process.stdout.write(`${out.join("\n")}\n`);
