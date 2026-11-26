#!/usr/bin/env node
/*
 * M2 `m2-isset-translation` - STEP 3: WHAT EACH DIFFERENCE IS on the eight admin/reports routes
 * that answered 500 for `isSet`, once they answer.
 *
 * It reads the comparator's own report and dumped bodies and puts every difference on those routes
 * into exactly one class, each with a check that can fail:
 *
 *   SAME-RECORD-ID   left is a MongoDB ObjectId, right is a PostgreSQL id, and the PostgreSQL row
 *                    with that id has legacy_id = left. Checked against the database, not assumed.
 *   ROW-ORDER-AMONG-TIES (rent-collection only) the two `rows` arrays hold the same rows - matched
 *                    on invoiceNumber+source, every field but `id` equal, MONEY EXACTLY, no epsilon -
 *                    the sequence of the sort key (`date`) is identical on both sides, and
 *                    everything outside `rows` is byte-equal. Only the order inside a run of equal
 *                    dates differs.
 *   STILL-500        the PostgreSQL side still answers 500; the body was NOT compared.
 *   UNCLASSIFIED     anything else. One of these and the exit code is 1.
 *
 * This is a description for a reviewer. It is NOT a comparator verdict and declares nothing: the
 * comparator's verdict on this run is FAIL (these differences are undeclared) and stays FAIL.
 *
 * Exit: 0 = no UNCLASSIFIED difference on the eight; 1 = at least one; 2 = could not answer.
 * Usage: node scripts/m2/classify-isset-run.mjs --report=<json> --bodies=<dir> --pg=<url> --out=<json>
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const API = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const pgClientModule = require(path.join(API, "node_modules", ".prisma", "client-postgres"));
const flag = (n) => {
  const a = process.argv.find((x) => x.startsWith(`--${n}=`));
  return a ? a.slice(n.length + 3) : null;
};
const REPORT = flag("report");
const BODIES = flag("bodies");
const PG = flag("pg");
const OUT = flag("out");
if (!REPORT || !BODIES || !PG || !OUT || !fs.existsSync(REPORT)) {
  console.error("CANNOT ANSWER: usage --report= --bodies= --pg= --out= (and the report must exist)");
  process.exit(2);
}
const EIGHT = ["dashboard-financials", "rent-collection", "monthly-income", "expenses", "expense-analysis", "maintenance-costs", "building-performance", "stock-valuation"];
const PREFIX = "/api/v1/admin/reports/";
const report = JSON.parse(fs.readFileSync(REPORT, "utf8"));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// id -> legacy_id over every table that has both columns
const pg = new pgClientModule.PrismaClient({ datasourceUrl: PG });
const legacyOf = new Map();
const tables = await pg.$queryRawUnsafe("select table_name from information_schema.columns where table_schema='public' and column_name='legacy_id'");
for (const { table_name } of tables) {
  for (const r of await pg.$queryRawUnsafe(`select id::text as id, legacy_id from "${table_name}" where legacy_id is not null`)) legacyOf.set(r.id, r.legacy_id);
}
await pg.$disconnect();

const routes = {};
for (const name of EIGHT) routes[name] = { requests: 0, statuses: {}, identicalRequests: 0, requestsDifferingOnlyByClassifiedDifferences: 0, still500: 0, differences: { "SAME-RECORD-ID": 0, "ROW-ORDER-AMONG-TIES": 0, "STILL-500": 0, UNCLASSIFIED: 0 }, unclassified: [] };

const diffsByRequest = new Map();
for (const d of report.differences) {
  const [head, name] = d.key.split(" | ");
  const k = `${head.replace("GET ", "")} | ${name}`;
  if (!diffsByRequest.has(k)) diffsByRequest.set(k, []);
  diffsByRequest.get(k).push(d);
}
const bodyFiles = fs.readdirSync(BODIES).map((f) => JSON.parse(fs.readFileSync(path.join(BODIES, f), "utf8")));
const bodyOf = new Map(bodyFiles.map((b) => [`${b.route} | ${b.name}`, b]));

let unclassified = 0;
for (const p of report.perRequest) {
  const name = p.route.replace(PREFIX, "");
  if (!EIGHT.includes(name)) continue;
  const R = routes[name];
  R.requests += 1;
  R.statuses[p.status.join("/")] = (R.statuses[p.status.join("/")] || 0) + 1;
  const diffs = diffsByRequest.get(`${p.route} | ${p.name}`) || [];
  if (diffs.length !== p.differences) {
    console.error(`CANNOT ANSWER: ${p.name} reports ${p.differences} differences and ${diffs.length} were found by key`);
    process.exit(2);
  }
  if (p.status[1] === 500) {
    R.still500 += 1;
    R.differences["STILL-500"] += diffs.length;
    continue;
  }
  if (diffs.length === 0) {
    R.identicalRequests += 1;
    continue;
  }
  let bad = 0;
  if (name === "rent-collection") {
    const b = bodyOf.get(`${p.route} | ${p.name}`);
    const L = b.left.body.data;
    const Rt = b.right.body.data;
    const strip = ({ rows, ...rest }) => rest;
    const lm = new Map(L.rows.map((r) => [`${r.invoiceNumber}|${r.source}`, r]));
    const why = [];
    if (!eq(strip(L), strip(Rt))) why.push("something outside `rows` differs");
    if (L.rows.length !== Rt.rows.length || lm.size !== L.rows.length) why.push("row counts differ or the match key is not unique");
    if (!eq(L.rows.map((r) => r.date), Rt.rows.map((r) => r.date))) why.push("the sequence of `date` differs, so this is not only order among ties");
    for (const r of Rt.rows) {
      const l = lm.get(`${r.invoiceNumber}|${r.source}`);
      if (!l) {
        why.push(`no MongoDB row for ${r.invoiceNumber}`);
        continue;
      }
      const { id: lid, ...lrest } = l;
      const { id: rid, ...rrest } = r;
      if (!eq(lrest, rrest)) why.push(`${r.invoiceNumber} differs in a field other than id`);
      if (legacyOf.get(rid) !== lid) why.push(`${r.invoiceNumber}: PostgreSQL id ${rid} is not the row imported from ${lid}`);
    }
    // Same rows in the SAME order: what is left is the ids, not an order.
    const sameOrder = eq(L.rows.map((r) => r.invoiceNumber), Rt.rows.map((r) => r.invoiceNumber));
    if (why.length === 0) R.differences[sameOrder ? "SAME-RECORD-ID" : "ROW-ORDER-AMONG-TIES"] += diffs.length;
    else {
      bad = diffs.length;
      R.unclassified.push({ request: p.name, why: why.slice(0, 10) });
    }
  } else {
    for (const d of diffs) {
      if (typeof d.left === "string" && /^[0-9a-f]{24}$/.test(d.left) && typeof d.right === "string" && legacyOf.get(d.right) === d.left) R.differences["SAME-RECORD-ID"] += 1;
      else {
        bad += 1;
        R.unclassified.push({ request: p.name, pointer: d.pointer, kind: d.kind, left: d.left, right: d.right });
      }
    }
  }
  if (bad === 0) R.requestsDifferingOnlyByClassifiedDifferences += 1;
  R.differences.UNCLASSIFIED += bad;
  unclassified += bad;
}

// Routes OUTSIDE the eight whose two sides did not answer the same status. Not classified here; listed
// so a summary of the eight cannot be read as a summary of the run.
const outsideTheEight = {};
for (const p of report.perRequest) {
  const name = p.route.replace(PREFIX, "");
  if (EIGHT.includes(name) || p.status[0] === p.status[1]) continue;
  const o = (outsideTheEight[name] = outsideTheEight[name] || { requestsWithDifferentStatus: 0, statuses: {} });
  o.requestsWithDifferentStatus += 1;
  o.statuses[p.status.join("/")] = (o.statuses[p.status.join("/")] || 0) + 1;
}

const out = {
  note: "COMPUTED by scripts/m2/classify-isset-run.mjs from the comparator report and bodies named in `from`. A DESCRIPTION FOR A REVIEWER, NOT A VERDICT: the comparator's own verdict on this run is in `comparatorVerdict` and these differences are undeclared.",
  from: { report: path.basename(REPORT), comparatorVerdict: report.verdict, takenAt: report.takenAt, moneyComparedExactly: report.money?.comparedExactly, epsilonUsed: report.money?.epsilonUsed },
  postgresRowsWithALegacyId: legacyOf.size,
  routes,
  outsideTheEightWithDifferentStatus: outsideTheEight,
  unclassifiedDifferences: unclassified,
  verdict: unclassified === 0 ? "EVERY-DIFFERENCE-CLASSIFIED" : "UNCLASSIFIED-DIFFERENCES",
};
fs.writeFileSync(OUT, `${JSON.stringify(out, null, 2)}\n`);
for (const [n, r] of Object.entries(routes)) console.log(`${n.padEnd(22)} req ${r.requests} ${JSON.stringify(r.statuses)} identical ${r.identicalRequests} onlyClassified ${r.requestsDifferingOnlyByClassifiedDifferences} still500 ${r.still500} ${JSON.stringify(r.differences)}`);
process.exit(unclassified === 0 ? 0 : 1);
