#!/usr/bin/env node
/*
 * M2 (m2-hrm-branches) - SPLIT THE IDENTICAL ROUTES THREE WAYS, OVER EVERY PLAN AND NOT ONE.
 *
 * "A combined identical count is a lie." A route with zero differences is one of:
 *
 *   ANSWERED       at least one of its plans answered 200 on BOTH sides with records in it.
 *                  This is the only reviewer-free verdict.
 *   MATCHED ERROR  every plan answered the same 4xx/5xx on both sides. The port did not change
 *                  the refusal, and nothing about a record was compared.
 *   EMPTY          no plan errored its way to identical-only, none carried a record: 200 with
 *                  `[]`, `null`, `{}` or an envelope whose every list is empty, on both sides.
 *
 * WHY NOT probe-identical-bodies.mjs, which this is taken from: it re-issues ONE request per
 * identical route. This lane asks `GET /branches/:branchId/users` for four buildings, two with
 * staff and two without - one request can land on an empty building and call an answered route
 * empty, or on a staffed one and hide that half its plans compared nothing. So this re-issues
 * EVERY plan of every identical route against both sides and reports the plans per route.
 *
 * It reads the plan list, the resolved URL of each side and the statuses from the comparator's own
 * report; only the bodies are fetched. Run it AFTER the judged pass.
 *
 *   node scripts/m2/split-identical-plans.mjs <comparator-report.json> [--out=<split.json>]
 *
 * Environment: AB_MONGO_BASE, AB_POSTGRES_BASE, M2_PROBE_MONGO_COMPANY_ID,
 * M2_PROBE_POSTGRES_COMPANY_ID. Exit 0 having printed the split; 2 if it cannot answer.
 * A survey, not a gate.
 */
import fs from "node:fs";

const args = process.argv.slice(2);
const reportPath = args.find((a) => !a.startsWith("--"));
const out = (args.find((a) => a.startsWith("--out=")) || "").slice(6);
const cannot = (m) => {
  process.stderr.write(`SPLIT-CANNOT-ANSWER: ${m}\n`);
  process.exit(2);
};
if (!reportPath) cannot("usage: split-identical-plans.mjs <comparator-report.json>");
const SIDES = [
  { name: "mongo", base: process.env.AB_MONGO_BASE, company: process.env.M2_PROBE_MONGO_COMPANY_ID, key: "left" },
  { name: "postgres", base: process.env.AB_POSTGRES_BASE, company: process.env.M2_PROBE_POSTGRES_COMPANY_ID, key: "right" },
];
for (const s of SIDES) if (!s.base || !s.company) cannot(`the ${s.name} side needs its base URL and its company id in the environment`);

let report;
try {
  report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
} catch (e) {
  cannot(String(e.message));
}
if (!Array.isArray(report.perRequest) || !report.perRequest.length) cannot("the report has no perRequest");

const byRoute = new Map();
for (const r of report.perRequest) {
  if (!byRoute.has(r.route)) byRoute.set(r.route, []);
  byRoute.get(r.route).push(r);
}

/** How many records a payload carries: array length, or the longest list inside an envelope. */
function records(data) {
  if (data === null || data === undefined) return 0;
  if (Array.isArray(data)) return data.length;
  if (typeof data !== "object") return 1;
  const keys = Object.keys(data);
  if (!keys.length) return 0;
  const lists = keys.filter((k) => Array.isArray(data[k]));
  // An envelope around a list ({ branch, users: [], summary }) carries as many records as its
  // longest list; an object with no list in it IS one record.
  if (lists.length && keys.includes("summary")) return Math.max(...lists.map((k) => data[k].length));
  return 1;
}

async function body(side, url) {
  const res = await fetch(`${side.base}${url}`, { headers: { "x-harness-company-id": side.company } });
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, records: res.status === 200 ? records(json?.data) : 0 };
}

const routes = [];
for (const [route, plans] of [...byRoute.entries()].sort()) {
  const differences = plans.reduce((a, p) => a + p.differences, 0);
  if (differences > 0) {
    routes.push({ route, class: "DECLARED", plans: plans.length, differences });
    continue;
  }
  const detail = { answered: 0, matchedError: 0, empty: 0, statuses: {} };
  for (const p of plans) {
    const [l, r] = await Promise.all([body(SIDES[0], p.left), body(SIDES[1], p.right)]);
    if (l.status !== p.status[0] || r.status !== p.status[1]) cannot(`${p.name}: the re-issued statuses ${l.status}/${r.status} are not the report's ${p.status.join("/")}`);
    const key = `${l.status}/${r.status}`;
    detail.statuses[key] = (detail.statuses[key] || 0) + 1;
    if (l.status !== 200 || r.status !== 200) detail.matchedError++;
    else if (l.records > 0 && r.records > 0) detail.answered++;
    else if (l.records === 0 && r.records === 0) detail.empty++;
    else cannot(`${p.name}: identical by the report, and one side carries ${l.records} record(s) and the other ${r.records}`);
  }
  const klass = detail.answered > 0 ? "ANSWERED" : detail.empty > 0 ? "EMPTY" : "MATCHED-ERROR";
  routes.push({ route, class: klass, plans: plans.length, ...detail });
}

const count = (c) => routes.filter((r) => r.class === c).length;
const served = report.routeTable?.readRoutes ?? [];
const unreached = served.filter((r) => !byRoute.has(r));
const summary = {
  lane: report.lane,
  reportVerdict: report.verdict,
  reportTakenAt: report.takenAt,
  readRoutesServed: served.length,
  compared: routes.length,
  identicalAnsweredOnNonEmpty200s_reviewerFree: count("ANSWERED"),
  identicalOnlyAsAMatchedError: count("MATCHED-ERROR"),
  identicalOnlyBecauseBothSidesEmpty: count("EMPTY"),
  declaredToAReviewer: count("DECLARED"),
  unreached: unreached.length,
  requestPlans: report.perRequest.length,
};
const result = { gate: "m2-split-identical-plans", summary, unreachedRoutes: unreached, routes };
if (out) fs.writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
for (const r of routes) {
  const extra = r.class === "DECLARED" ? `${r.differences} difference(s)` : `answered ${r.answered}, matched-error ${r.matchedError}, empty ${r.empty}  ${JSON.stringify(r.statuses)}`;
  process.stdout.write(`${r.class.padEnd(14)} ${String(r.plans).padStart(3)} plan(s)  ${r.route}  ${extra}\n`);
}
process.exit(0);
