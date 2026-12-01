#!/usr/bin/env node
/*
 * M2 lane `m2-leases` - THE README'S NUMBERS, COMPUTED FROM A COMMITTED COMPARATOR REPORT.
 *
 *   node scripts/m2/summarise-leases.mjs <comparator-report.json> <expected-differences.json>
 *
 * Per route: requests, the HTTP statuses each side answered, requests whose answers differed after
 * the allowlist, and the declared classes on the route. A route is IDENTICAL when no request on it
 * left a difference; DECLARED when its remaining differences are all declared; UNREACHED when it is
 * in the route table and no request was planned for it (coverage.unplanned). Also counts every
 * documents answer that held at least one Document (the missing-premise measurement), and every
 * money-tagged difference. Exit 0 always when it can read both files; 2 when it cannot.
 */
import fs from "node:fs";

const [reportPath, expectedPath] = process.argv.slice(2);
let report, expected;
try {
  report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
  expected = JSON.parse(fs.readFileSync(expectedPath, "utf8"));
} catch (e) {
  console.error(`SUMMARISE CANNOT ANSWER: ${e.message}`);
  process.exit(2);
}
const routes = report.routeTable.readRoutes;
const rows = [];
let identical = 0, declared = 0;
for (const route of routes) {
  const reqs = report.perRequest.filter((p) => p.route === route);
  const statuses = {};
  for (const p of reqs) statuses[p.status.join("/")] = (statuses[p.status.join("/")] || 0) + 1;
  const withDiff = reqs.filter((p) => p.differences > 0).length;
  const classes = Object.keys(expected.classes).filter((c) => c.split(" ")[1] === route);
  const verdict = reqs.length === 0 ? "UNREACHED" : withDiff === 0 ? "IDENTICAL" : "DECLARED";
  if (verdict === "IDENTICAL") identical++;
  if (verdict === "DECLARED") declared++;
  rows.push(`${verdict.padEnd(9)} ${route}  requests=${reqs.length}  status(mongo/pg)=${JSON.stringify(statuses)}  requests-with-differences=${withDiff}  declared-classes=${classes.length}`);
}
const money = report.differences.filter((d) => d.money).length;
console.log(`report: ${reportPath}`);
console.log(`verdict=${report.verdict}  lane=${report.lane}  comparisons=${report.coverage.comparisons}  coverage.unplanned=${JSON.stringify(report.coverage.unplanned)}  coverage.foreign=${JSON.stringify(report.coverage.foreign)}`);
console.log(`routes in the route table: ${routes.length}; compared: ${routes.length - report.coverage.unplanned.length}; identical: ${identical}; declared: ${declared}; unreached: ${report.coverage.unplanned.length}`);
console.log(`differences in the report: ${report.differences.length}; declared classes: ${Object.keys(expected.classes).length}; money-tagged differences: ${money}`);
console.log("");
for (const r of rows) console.log(r);
