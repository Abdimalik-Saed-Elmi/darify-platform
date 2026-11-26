#!/usr/bin/env node
/*
 * M2 (worker `m2-sales-settings`) - READ EVERY BODY OF A JUDGED PASS AGAIN, FROM BOTH SIDES, and
 * answer the three questions a comparator verdict does not:
 *
 *   1. THE THREE-WAY SPLIT, PER ROUTE AND PER REQUEST. "Identical" is three different things - an
 *      answer over rows, an answer over nothing, and the same error twice - and only the first is
 *      reviewer-free. `probe-identical-bodies.mjs` (taken from the accounting lane; its
 *      `recordCount` is used here unchanged in meaning) probes ONE request per route. That is not
 *      enough for this lane: `GET /sales/units/:unitId/inventory-items` is asked for nine Units
 *      that have periods and one that has none, so its first request decides nothing. Every request
 *      is read here, and a route is ANSWERED only if at least one of its requests is identical on a
 *      200 with records on both sides.
 *
 *   2. EVERY NUMERIC LEAF, tagged money or not (`find-untagged-numeric-pointers.mjs`'s question,
 *      asked of every request and of BOTH sides rather than of the first request of the MongoDB
 *      side alone). Each untagged one is then classified by a person in
 *      money-pointers-sales-settings.json's `notMoney`, with the reason; a numeric pointer that is
 *      in NEITHER map fails this script, so the money map's completeness is a measurement.
 *
 *   3. MONEY AS TEXT. Every string leaf that carries a currency figure - a `$` or `USD` beside
 *      digits, or digits with exactly two decimals - by pointer. A formatted price, a template
 *      body, a bank line and a printed hold are where money hides from a numeric map, and a plant
 *      on the number does not redden a string unless somebody knew to look.
 *
 * THE PRINCIPAL IS SENT, per side. This lane's sales routes are behind layer 2 of the module switch
 * (`userMayEnter`), which reads the USER: a probe sending the company alone gets 403 from both
 * sides, parses no numbers, and reports a complete money map over nothing. So the user's id is
 * required, per side, and A NON-2xx/404 ANSWER THE JUDGED PASS DID NOT SEE IS A FAILURE HERE: every
 * re-read status is checked against the status the report recorded for that request.
 *
 *   node scripts/m2/survey-bodies-sales-settings.mjs <comparator-report.json> [--out=<survey.json>]
 *
 * Environment: AB_MONGO_BASE, AB_POSTGRES_BASE, M2_PROBE_MONGO_COMPANY_ID,
 * M2_PROBE_POSTGRES_COMPANY_ID, M2_PROBE_MONGO_USER_ID, M2_PROBE_POSTGRES_USER_ID.
 *
 * Exit 0 = every numeric pointer is classified and every re-read matched the judged status.
 *      1 = an unclassified numeric pointer, or a status that moved. 2 = it could not answer.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const reportPath = argv.find((a) => !a.startsWith("--"));
const outPath = (argv.find((a) => a.startsWith("--out=")) || "").slice(6) || null;
const cannot = (m) => {
  console.error(`SURVEY-CANNOT-ANSWER: ${m}`);
  process.exit(2);
};
if (!reportPath) cannot("usage: survey-bodies-sales-settings.mjs <comparator-report.json> [--out=<survey.json>]");
if (!fs.existsSync(reportPath)) cannot(`no report at ${reportPath}`);

const SIDES = {
  mongo: { base: process.env.AB_MONGO_BASE || "http://127.0.0.1:4731", company: process.env.M2_PROBE_MONGO_COMPANY_ID, user: process.env.M2_PROBE_MONGO_USER_ID },
  postgres: { base: process.env.AB_POSTGRES_BASE || "http://127.0.0.1:4732", company: process.env.M2_PROBE_POSTGRES_COMPANY_ID, user: process.env.M2_PROBE_POSTGRES_USER_ID },
};
for (const [name, s] of Object.entries(SIDES)) if (!s.company || !s.user) cannot(`the ${name} side's company id and user id must both be set (M2_PROBE_*): they are different ids for the same rows`);

const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
const MONEY = JSON.parse(fs.readFileSync(path.join(HERE, "money-pointers-sales-settings.json"), "utf8"));
const moneyPointers = new Set(Object.keys(MONEY.pointers ?? {}));
const notMoney = new Set(Object.keys(MONEY.notMoney ?? {}));
const moneyText = new Set(Object.keys(MONEY.moneyAsText ?? {}));

// The accounting lane's rule, unchanged in meaning (probe-identical-bodies.mjs has the reasoning).
function recordCount(body) {
  if (body === null || body === undefined) return 0;
  const data = typeof body === "object" && "data" in body ? body.data : body;
  if (data === null || data === undefined) return 0;
  if (Array.isArray(data)) return data.length;
  if (typeof data !== "object") return 1;
  let arrays = 0;
  let arrayRecords = 0;
  let nonZeroLeaf = false;
  const walk = (node) => {
    if (node === null || node === undefined) return;
    if (Array.isArray(node)) {
      arrays += 1;
      arrayRecords += node.length;
      node.forEach(walk);
      return;
    }
    if (typeof node === "object") {
      for (const v of Object.values(node)) walk(v);
      return;
    }
    if (typeof node === "number" && node !== 0) nonZeroLeaf = true;
    if (typeof node === "string" && node !== "") nonZeroLeaf = true;
    if (node === true) nonZeroLeaf = true;
  };
  walk(data);
  if (arrayRecords > 0) return arrayRecords;
  if (arrays > 0) return 0;
  return nonZeroLeaf ? 1 : 0;
}

const norm = (p) => p.replace(/\/\d+(?=\/|$)/g, "/[]");
// A currency figure in text: a `$` or `USD` beside digits, or a number with exactly two decimals.
const MONEY_TEXT = /(\$\s?\d)|(\bUSD\s?\d)|(\d\s?USD\b)|(\b\d{1,3}(?:,\d{3})*\.\d{2}\b)/;
const numeric = new Map(); // "<route> <pointer>" -> { route, pointer, sides:Set, sample }
const texts = new Map(); //   "<route> <pointer>" -> { route, pointer, sides:Set, sample }
function walk(node, pointer, route, side) {
  if (node === null || node === undefined) return;
  if (Array.isArray(node)) return node.forEach((el, i) => walk(el, `${pointer}/${i}`, route, side));
  if (typeof node === "object") {
    for (const [k, v] of Object.entries(node)) walk(v, `${pointer}/${k}`, route, side);
    return;
  }
  const key = `${route} ${norm(pointer)}`;
  if (typeof node === "number") {
    const e = numeric.get(key) ?? { route, pointer: norm(pointer), sides: new Set(), sample: node };
    e.sides.add(side);
    numeric.set(key, e);
  } else if (typeof node === "string" && MONEY_TEXT.test(node)) {
    const e = texts.get(key) ?? { route, pointer: norm(pointer), sides: new Set(), sample: node.slice(0, 160) };
    e.sides.add(side);
    texts.set(key, e);
  }
}

const requests = [];
const moved = [];
for (const r of report.perRequest) {
  const got = {};
  for (const [side, cfg] of Object.entries(SIDES)) {
    const url = side === "mongo" ? r.left : r.right;
    const res = await fetch(`${cfg.base}${url}`, { headers: { "x-harness-company-id": cfg.company, "x-harness-user-id": cfg.user, "x-harness-user-role": "ADMIN" } });
    const text = await res.text();
    let body = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = text.length ? { "(text body)": text } : null;
    }
    walk(body, "", r.route, side);
    got[side] = { status: res.status, bytes: text.length, records: recordCount(body) };
  }
  if (got.mongo.status !== r.status[0] || got.postgres.status !== r.status[1]) moved.push({ name: r.name, judged: r.status, now: [got.mongo.status, got.postgres.status] });
  const ok = (s) => s >= 200 && s < 300;
  const kind = r.differences > 0 ? "DECLARED" : !ok(got.mongo.status) || !ok(got.postgres.status) ? "MATCHED ERROR" : got.mongo.records === 0 && got.postgres.records === 0 ? "EMPTY" : "ANSWERED";
  requests.push({ route: r.route, name: r.name, differences: r.differences, kind, mongo: got.mongo, postgres: got.postgres });
}

// ---- 1. the split, per route --------------------------------------------------------------
const routes = new Map();
for (const q of requests) {
  const e = routes.get(q.route) ?? { route: q.route, requests: 0, DECLARED: 0, ANSWERED: 0, EMPTY: 0, "MATCHED ERROR": 0 };
  e.requests += 1;
  e[q.kind] += 1;
  routes.set(q.route, e);
}
/*
 * A 200 WITH A POPULATED BODY IS NOT ALWAYS AN ANSWER OVER ROWS. A settings handler that finds no
 * row answers an object of defaults, and a constants route reads no table at all; `recordCount`
 * calls both ANSWERED. answered-over-nothing-sales-settings.json names those routes, each with its
 * measurement, and they are moved out of the reviewer-free count here. A row naming a route this
 * survey would NOT have filed ANSWERED is stale and fails the run.
 */
const DEMOTIONS = JSON.parse(fs.readFileSync(path.join(HERE, "answered-over-nothing-sales-settings.json"), "utf8")).routes;
const staleDemotions = [];
const routeRows = [...routes.values()].sort((a, b) => a.route.localeCompare(b.route)).map((e) => {
  // A route with any declared difference is DECLARED. An identical route is ANSWERED if ANY of its
  // requests answered over rows, else EMPTY if any answered a 2xx, else MATCHED ERROR.
  const measured = e.DECLARED > 0 ? "DECLARED" : e.ANSWERED > 0 ? "ANSWERED" : e.EMPTY > 0 ? "EMPTY" : "MATCHED ERROR";
  const demotion = DEMOTIONS[e.route];
  if (demotion && measured !== "ANSWERED") staleDemotions.push(`${e.route} is listed as ${demotion.kind} and the survey measured it ${measured}`);
  return { ...e, measured, verdict: demotion && measured === "ANSWERED" ? demotion.kind : measured, ...(demotion ? { why: demotion.why } : {}) };
});
for (const route of Object.keys(DEMOTIONS)) if (!routes.has(route)) staleDemotions.push(`${route} is listed and is not a route of this report`);
const count = (v) => routeRows.filter((r) => r.verdict === v).length;

// ---- 2. the numerics ----------------------------------------------------------------------
const numericRows = [...numeric.values()].sort((a, b) => `${a.route} ${a.pointer}`.localeCompare(`${b.route} ${b.pointer}`)).map((e) => ({
  route: e.route,
  pointer: e.pointer,
  sides: [...e.sides].sort().join("+"),
  sample: e.sample,
  state: moneyPointers.has(e.pointer) ? "MONEY" : notMoney.has(e.pointer) ? "NOT MONEY" : "UNCLASSIFIED",
}));
const distinctNumeric = new Map();
for (const r of numericRows) distinctNumeric.set(r.pointer, r.state);
const unclassified = [...distinctNumeric.entries()].filter(([, s]) => s === "UNCLASSIFIED").map(([p]) => p);
const oneSided = numericRows.filter((r) => r.sides !== "mongo+postgres");

// ---- 3. money as text ---------------------------------------------------------------------
const textRows = [...texts.values()].sort((a, b) => `${a.route} ${a.pointer}`.localeCompare(`${b.route} ${b.pointer}`)).map((e) => ({
  route: e.route,
  pointer: e.pointer,
  sides: [...e.sides].sort().join("+"),
  sample: e.sample,
  state: moneyText.has(e.pointer) ? "MONEY AS TEXT" : notMoney.has(e.pointer) ? "NOT MONEY" : "UNCLASSIFIED",
}));
const distinctText = new Map();
for (const r of textRows) distinctText.set(r.pointer, r.state);
const unclassifiedText = [...distinctText.entries()].filter(([, s]) => s === "UNCLASSIFIED").map(([p]) => p);

const verdict = unclassified.length === 0 && unclassifiedText.length === 0 && moved.length === 0 && staleDemotions.length === 0 ? "PASS" : "FAIL";
const out = {
  gate: "m2-sales-settings-body-survey",
  verdict,
  report: path.basename(reportPath),
  reportVerdict: report.verdict,
  requests: requests.length,
  routes: routeRows.length,
  split: { declared: count("DECLARED"), answeredOverRows: count("ANSWERED"), answeredButReadsNoTable: count("NO TABLE"), empty: count("EMPTY"), matchedError: count("MATCHED ERROR") },
  staleDemotions,
  requestSplit: {
    declared: requests.filter((q) => q.kind === "DECLARED").length,
    answered: requests.filter((q) => q.kind === "ANSWERED").length,
    empty: requests.filter((q) => q.kind === "EMPTY").length,
    matchedError: requests.filter((q) => q.kind === "MATCHED ERROR").length,
  },
  statusesThatMovedSinceTheJudgedPass: moved,
  numeric: {
    distinctPointers: distinctNumeric.size,
    money: [...distinctNumeric.values()].filter((s) => s === "MONEY").length,
    notMoney: [...distinctNumeric.values()].filter((s) => s === "NOT MONEY").length,
    unclassified,
    onOneSideOnly: oneSided,
  },
  moneyAsText: { distinctPointers: distinctText.size, unclassified: unclassifiedText },
  perRoute: routeRows,
  perRequest: requests,
  numericPointers: numericRows,
  moneyTextPointers: textRows,
};
if (outPath) fs.writeFileSync(outPath, JSON.stringify(out, null, 1) + "\n");

console.log(`# ${requests.length} request(s) over ${routeRows.length} route(s), every one re-read from both sides`);
console.log("verdict|route|requests|declared|answered|empty|matchedError");
for (const r of routeRows) console.log(`${r.verdict}|${r.route}|${r.requests}|${r.DECLARED}|${r.ANSWERED}|${r.EMPTY}|${r["MATCHED ERROR"]}`);
console.log("#");
console.log(`# ROUTES  declared ${out.split.declared} | identical ANSWERED OVER ROWS ${out.split.answeredOverRows} | identical, READS NO TABLE ${out.split.answeredButReadsNoTable} | identical EMPTY ${out.split.empty} | identical MATCHED ERROR ${out.split.matchedError}`);
for (const m of staleDemotions) console.log(`#   STALE DEMOTION: ${m}`);
console.log(`# NUMERIC ${distinctNumeric.size} distinct pointer(s): ${out.numeric.money} MONEY, ${out.numeric.notMoney} not money, ${unclassified.length} UNCLASSIFIED; ${oneSided.length} on one side only`);
console.log(`# TEXT    ${distinctText.size} distinct pointer(s) carrying a currency figure in a string; ${unclassifiedText.length} UNCLASSIFIED`);
for (const p of unclassified) console.log(`#   UNCLASSIFIED numeric: ${p}`);
for (const p of unclassifiedText) console.log(`#   UNCLASSIFIED text:    ${p}`);
for (const m of moved) console.log(`#   STATUS MOVED: ${m.name} judged ${m.judged.join("/")} now ${m.now.join("/")}`);
console.log(`# SURVEY-${verdict}`);
process.exit(verdict === "PASS" ? 0 : 1);
