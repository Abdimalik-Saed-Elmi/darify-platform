#!/usr/bin/env node
/*
 * M2 lane `m2-global-platform` (ticket 49): route-summary.txt, COMPUTED from a committed comparator
 * report (never typed). Per route: requests, the status pairs, declared differences, and the premise
 * label - which is read from PREMISE below, where each empty or partly empty premise is named with the
 * row count that makes it so (counts measured on the lane copy m2_glp_src; see the findings README).
 *
 *   node scripts/m2/summarise-global-platform.mjs <comparator-report.json>
 *   exit 0 = written to stdout; 2 = could not read the report.
 */
import fs from "node:fs";

const PREMISE = {
  "/api/v1/global/payments": "EMPTY PREMISE (0 PlatformPayment rows): empty lists and the 400 refusal compared; differences predicted, not measured",
  "/api/v1/global/payments/export": "EMPTY PREMISE (0 PlatformPayment rows): header-only CSV compared; differences predicted, not measured",
  "/api/v1/global/payments/:id": "EMPTY PREMISE (0 PlatformPayment rows): 404/404 only; differences predicted, not measured",
  "/api/v1/global/promo-codes": "EMPTY PREMISE (0 PromoCode rows): empty list compared; differences predicted, not measured",
  "/api/v1/global/promo-codes/:id/usages": "EMPTY PREMISE (0 PromoCode, 0 PromoCodeUsage rows): an id no row has, empty answer compared; differences predicted, not measured",
  "/api/v1/global/selling/:companyId/overrides": "PARTLY EMPTY PREMISE (0 CompanyOverride rows): the billing picture is on data; the overrides list compares empty",
  "/api/v1/global/alarms": "ON DATA (32 PROCESS_FAULT AuditLogs, every one with NO companyId key - the null-or-unset arm translated in this lane); 0 AlarmSeen, so every alarm is unseen on both sides",
  "/api/v1/admin/alarms": "EMPTY PREMISE (0 PostingFailure, 0 company PROCESS_FAULT AuditLogs, 0 AlarmSeen): empty page compared; differences predicted, not measured",
  "/api/v1/global/dashboard/overview": "PARTLY EMPTY PREMISE (0 PlatformPayment rows): companies, users, buildings, units, SMS and property financials on data; saasBilling (paidPaymentsMtd, platformRevenueMtd) aggregates an empty table",
  "/api/v1/global/dashboard/platform":"PARTLY EMPTY PREMISE (0 CompanyOverride rows): plans, membership, entitlements and audit on data; the override arm of paysNow/discountAmount never exercised",
  "/api/v1/global/selling/:companyId/billing": "PARTLY EMPTY PREMISE (0 CompanyOverride rows): plan version and price on data; the override arm of effectiveMonthly/discountAmount never exercised",
  "/api/v1/admin/dashboard": "PARTLY EMPTY PREMISE (0 Facility, 0 SmsBatch rows): buildings, units, leases, payments and maintenance on data; facilities and SMS batches compare empty",
  "/api/v1/tenant/dashboard": "PARTLY EMPTY PREMISE (0 UtilityBill rows): leases, schedules, payments and requests on data; utility bills compare empty",
  "/api/v1/admin/module-access":"PARTLY EMPTY PREMISE (0 UserModuleAccess rows): the company's 3 Entitlements and its logins are on data; no per-login override is stored",
};
const UNREACHED = {
  "/api/v1/global/entitlements/companies/:companyId": "UNREACHED: 200 (MongoDB) vs 400 (PostgreSQL) for the real company - the ObjectId regex, ticket 54; declared, not covered",
};

const file = process.argv[2];
let r;
try {
  r = JSON.parse(fs.readFileSync(file, "utf8"));
} catch (e) {
  console.error(`cannot read ${file}: ${e.message}`);
  process.exit(2);
}
const routes = new Map();
for (const q of r.perRequest) {
  const k = q.route;
  if (!routes.has(k)) routes.set(k, { n: 0, statuses: {}, five: false, disagree: false });
  const m = routes.get(k);
  m.n++;
  const s = q.status.join("/");
  m.statuses[s] = (m.statuses[s] || 0) + 1;
  if (q.status[0] >= 500 || q.status[1] >= 500) m.five = true;
  if (q.status[0] !== q.status[1]) m.disagree = true;
}
const declaredBy = new Map();
for (const d of r.differences || []) {
  const route = d.key.split(" | ")[0].replace(/^GET /, "");
  declaredBy.set(route, (declaredBy.get(route) || 0) + 1);
}
const any5 = [...routes.values()].some((m) => m.five);
const anyDis = [...routes.values()].some((m) => m.disagree);
const out = [];
out.push(`route summary of ${file.split(/[\\/]/).pop()} (verdict ${r.verdict})`);
out.push(`routes compared: ${routes.size} of 25; requests: ${r.perRequest.length}; coverage.unplanned=${JSON.stringify(r.coverage?.unplanned ?? [])} coverage.foreign=${JSON.stringify(r.coverage?.foreign ?? [])}`);
out.push(`money: comparedExactly=${r.money?.comparedExactly} epsilonUsed=${r.money?.epsilonUsed}`);
out.push(any5 ? "a request answered 5xx on a side - see below" : "no request answered 5xx on either side");
out.push(anyDis ? "status disagreements exist - see below" : "every request status-agrees");
out.push("");
const w = Math.max(...[...routes.keys()].map((k) => k.length));
for (const [k, m] of routes) {
  const dec = declaredBy.get(k) || 0;
  const label = UNREACHED[k] ?? PREMISE[k] ?? (dec ? `ON DATA; ${dec} declared difference(s)` : "ON DATA; identical");
  out.push(`${k.padEnd(w)}  requests=${String(m.n).padStart(3)} statuses(mongo/postgres)=${JSON.stringify(m.statuses)} declared-differences=${dec}  ${label}`);
}
console.log(out.join("\n"));
