#!/usr/bin/env node
/*
 * M2 (worker `m2-admin-reports`) - HOW MUCH OF AN ANSWER EACH IDENTICAL ROUTE'S ANSWER IS, measured
 * over EVERY comparison of the judged run and to the bottom of every body.
 *
 * split-identical-routes.mjs asks whether `data` is a non-empty object or array. For a REPORT that
 * is the wrong depth, and this lane's own run shows it: `/communication/sms-failed` answers
 * `{ rows: [], pagination: { page: 1, limit: 25, total: 0 } }` - a non-empty object, so that tool
 * files it under "non-empty 200 on both sides, REVIEWER-FREE" - and it holds no record and no
 * figure. A report over nothing is an envelope with zeros in it. And that tool calls a route MIXED
 * when one of its comparisons is a refusal, which is how a plan that deliberately asks for a 400
 * takes a route with 36 real answers out of the reviewer-free set.
 *
 * So this measures each comparison of each route with zero differences:
 *
 *   MATCHED ERROR   both sides answered the same 4xx/5xx.
 *   VACUOUS 200     both sides answered 200 and the body carries NO record (every array, at any
 *                   depth, is empty or holds only all-zero elements) and NO non-zero figure. The
 *                   request's own echoes - page, limit, windowDays, the range - are not figures.
 *   ANSWERED 200    both sides answered 200 with at least one record or one non-zero figure.
 *
 * and files the ROUTE by what its 200s were:
 *
 *   ANSWERED              every 200 comparison is an ANSWERED 200 (matched errors beside them are
 *                         counted and listed, and do not take the route out).
 *   ANSWERED-IN-PART      some 200 comparisons answered and some were vacuous: listed with how
 *                         many records the answered ones rest on.
 *   EMPTY                 every 200 comparison was vacuous. Identical, and proves nothing.
 *   MATCHED-ERROR-ONLY    no comparison answered 200. Identical, and proves nothing.
 *
 * A route with one difference anywhere is DECLARED and is not classified here at all.
 *
 *   node scripts/m2/measure-answer-depth.mjs <comparator-report.json> <dump-dir> [--out depth.json]
 *
 * Exit 0 printed - 2 cannot answer. A measurement, not a gate.
 */
import fs from "node:fs";
import path from "node:path";

const argv = process.argv.slice(2);
const [reportPath, dumpDir] = argv.filter((a) => !a.startsWith("--"));
const outFlag = argv.indexOf("--out");
const OUT = outFlag >= 0 ? argv[outFlag + 1] : null;
const cannot = (m) => {
  process.stderr.write(`MEASURE-ANSWER-DEPTH CANNOT ANSWER: ${m}\n`);
  process.exit(2);
};
if (!reportPath || !dumpDir) cannot("usage: measure-answer-depth.mjs <comparator-report.json> <dump-dir> [--out depth.json]");
for (const p of [reportPath, dumpDir]) if (!fs.existsSync(p)) cannot(`${p} does not exist`);

const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
const dumps = fs.readdirSync(dumpDir).filter((f) => f.endsWith(".json")).sort().map((f) => JSON.parse(fs.readFileSync(path.join(dumpDir, f), "utf8")));
if (dumps.length !== report.perRequest.length) cannot(`the dump holds ${dumps.length} bodies and the report ${report.perRequest.length} comparisons: they are not the same run`);

/** Leaves that echo the REQUEST rather than answer it. */
const ECHO = new Set(["page", "limit", "pageSize", "windowDays", "totalPages"]);

/** { records, figures }: array elements carrying something, and non-zero numeric leaves. */
function depth(node, key = "") {
  if (typeof node === "number") return { records: 0, figures: node !== 0 && !ECHO.has(key) ? 1 : 0 };
  if (node === null || typeof node !== "object") return { records: 0, figures: 0 };
  if (Array.isArray(node)) {
    let records = 0;
    let figures = 0;
    for (const el of node) {
      const d = depth(el, key);
      // An element counts as a record when it is a scalar, or carries a figure or a string of its own.
      const carries = el !== null && typeof el === "object" ? d.figures > 0 || d.records > 0 || hasText(el) : true;
      if (carries) records += 1;
      records += d.records;
      figures += d.figures;
    }
    return { records, figures };
  }
  let records = 0;
  let figures = 0;
  for (const [k, v] of Object.entries(node)) {
    if (k === "meta") continue; // the echoed range and as-of
    if (k === "header" && key === "(csv)") continue; // a CSV header line is the envelope, not a row
    const d = depth(v, k);
    records += d.records;
    figures += d.figures;
  }
  return { records, figures };
}
/** Does an array element name a thing (an id, a name), as opposed to being a zero-filled bucket? */
function hasText(el) {
  return Object.entries(el).some(([k, v]) => typeof v === "string" && v !== "" && !/^(date|month|day|label|name|type|status)$/i.test(k));
}

const routes = new Map();
report.perRequest.forEach((r, i) => {
  const d = dumps[i];
  if (d.route !== r.route || d.name !== r.name) cannot(`comparison ${i + 1} is ${r.name} in the report and ${d.name} in the dump`);
  const e = routes.get(r.route) ?? { comparisons: 0, differences: 0, matchedErrors: [], vacuous: [], answered: [] };
  e.comparisons += 1;
  e.differences += r.differences;
  if (r.status[0] >= 400 && r.status[1] >= 400) e.matchedErrors.push({ name: r.name, status: r.status });
  else if (r.status[0] === 200 && r.status[1] === 200) {
    const l = depth(d.left.body);
    const rr = depth(d.right.body);
    const row = { name: r.name, mongo: l, postgres: rr };
    if (l.records === 0 && l.figures === 0 && rr.records === 0 && rr.figures === 0) e.vacuous.push(row);
    else e.answered.push(row);
  }
  routes.set(r.route, e);
});

const result = { lane: report.lane, verdict: report.verdict, reportTakenAt: report.takenAt, readRoutes: report.routeTable.readRoutes.length, routes: {}, buckets: {} };
const buckets = { ANSWERED: [], "ANSWERED-IN-PART": [], EMPTY: [], "MATCHED-ERROR-ONLY": [], DECLARED: [] };
for (const route of report.routeTable.readRoutes.slice().sort()) {
  const e = routes.get(route);
  if (!e) cannot(`${route} is a read route of the report and no comparison reached it`);
  let bucket;
  if (e.differences > 0) bucket = "DECLARED";
  else if (e.answered.length === 0 && e.vacuous.length === 0) bucket = "MATCHED-ERROR-ONLY";
  else if (e.answered.length === 0) bucket = "EMPTY";
  else if (e.vacuous.length === 0) bucket = "ANSWERED";
  else bucket = "ANSWERED-IN-PART";
  const recs = e.answered.map((a) => a.mongo.records);
  const figs = e.answered.map((a) => a.mongo.figures);
  result.routes[route] = {
    bucket,
    comparisons: e.comparisons,
    differences: e.differences,
    answered200: e.answered.length,
    vacuous200: e.vacuous.length,
    matchedErrors: e.matchedErrors.length,
    recordsPerAnswered: recs.length ? { min: Math.min(...recs), max: Math.max(...recs) } : null,
    figuresPerAnswered: figs.length ? { min: Math.min(...figs), max: Math.max(...figs) } : null,
    matchedErrorRequests: e.matchedErrors,
    vacuousRequests: e.vacuous.map((v) => v.name),
  };
  buckets[bucket].push(route);
}
for (const [k, v] of Object.entries(buckets)) result.buckets[k] = v.length;

if (OUT) fs.writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`);
process.stdout.write(`lane ${report.lane}, verdict ${report.verdict}, ${report.perRequest.length} comparison(s) over ${result.readRoutes} read route(s)\n`);
for (const [bucket, list] of Object.entries(buckets)) {
  process.stdout.write(`\n${bucket}: ${list.length}\n`);
  for (const route of list) {
    const r = result.routes[route];
    process.stdout.write(
      `  ${route}  ${r.comparisons} comparison(s): ${r.answered200} answered, ${r.vacuous200} vacuous, ${r.matchedErrors} matched error(s)` +
        (r.recordsPerAnswered ? `; records per answered body ${r.recordsPerAnswered.min}..${r.recordsPerAnswered.max}, figures ${r.figuresPerAnswered.min}..${r.figuresPerAnswered.max}` : "") +
        (r.differences ? `; ${r.differences} declared difference(s)` : "") +
        "\n",
    );
  }
}
process.stdout.write(`\n${Object.entries(result.buckets).map(([k, v]) => `${k} ${v}`).join(" | ")} | total ${result.readRoutes}\n`);
