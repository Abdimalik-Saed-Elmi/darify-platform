#!/usr/bin/env node
/*
 * M2 (m2-accounting, taken from m2-core-admin) — THE PER-GROUP TABLE: compared · identical · declared · UNREACHED.
 *
 * The owner: "Coverage is part of the verdict - a group that compares 4 of its 11 routes has
 * sampled, not finished." So the table is COMPUTED from two artifacts and never typed by hand:
 *
 *   - apps/api/scripts/m2/route-inventory.json   which routes each group owns (the committed
 *                                                enumeration of all 452 GET registrations), and
 *   - the comparator's own report                which routes it served, which it put requests to,
 *                                                and how many differences each request found.
 *
 * UNREACHED is a route the group owns that the comparator's report does not list as served, or
 * serves with no request plan. It is printed even when it is zero, because the count being part of
 * the verdict means it has to be stated rather than omitted.
 *
 *   node scripts/m2/coverage-table.mjs <comparator-report.json> <group> [group ...]
 */
import fs from 'node:fs';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const [reportPath, ...groups] = process.argv.slice(2);
if (!reportPath || !groups.length) {
  console.error('usage: coverage-table.mjs <comparator-report.json> <group> [group ...]');
  process.exit(2);
}
const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
const inventory = JSON.parse(fs.readFileSync(path.join(HERE, 'route-inventory.json'), 'utf8'));

const served = new Set(report.routeTable.readRoutes);
const differencesByRoute = new Map();
for (const r of report.perRequest) differencesByRoute.set(r.route, (differencesByRoute.get(r.route) ?? 0) + r.differences);
const requestsByRoute = new Map();
for (const r of report.perRequest) requestsByRoute.set(r.route, (requestsByRoute.get(r.route) ?? 0) + 1);

let totals = { routes: 0, compared: 0, identical: 0, declared: 0, unreached: 0, requests: 0, differences: 0 };
console.log(`# report ${reportPath}`);
console.log(`# verdict=${report.verdict} takenAt=${report.takenAt}`);
console.log(`# left ${report.sides.mongo.provider} ${report.sides.mongo.database} | right ${report.sides.postgres.provider} ${report.sides.postgres.database}`);
console.log('group|routes|compared|identical|declared|UNREACHED');
const unreachedNames = [];
for (const name of groups) {
  const group = inventory.groups.find((g) => g.group === name);
  if (!group) {
    console.error(`no such group in route-inventory.json: ${name}`);
    process.exit(2);
  }
  const row = { routes: 0, compared: 0, identical: 0, declared: 0, unreached: 0, requests: 0, differences: 0 };
  for (const line of group.paths) {
    const route = line.replace(/^GET\s+/, '');
    row.routes += 1;
    const requests = requestsByRoute.get(route) ?? 0;
    if (!served.has(route) || requests === 0) {
      row.unreached += 1;
      unreachedNames.push(`${name}: ${route}`);
      continue;
    }
    row.compared += 1;
    row.requests += requests;
    const d = differencesByRoute.get(route) ?? 0;
    row.differences += d;
    if (d === 0) row.identical += 1;
    else row.declared += 1;
  }
  console.log(`${name}|${row.routes}|${row.compared}|${row.identical}|${row.declared}|${row.unreached}`);
  for (const k of Object.keys(totals)) totals[k] += row[k];
}
console.log(`TOTAL|${totals.routes}|${totals.compared}|${totals.identical}|${totals.declared}|${totals.unreached}`);
console.log(`# ${totals.requests} request(s) compared, ${totals.differences} difference(s)`);
if (unreachedNames.length) {
  console.log('# UNREACHED, by name:');
  for (const n of unreachedNames) console.log(`#   ${n}`);
}
/*
 * IDENTICAL IS NOT ONE THING, AND THE SPLIT IS THE HONEST PART.
 *
 * The owner's unlock says a read route byte-identical to the old system needs no human reviewer -
 * the comparator reviewed it, and it is a harsher reviewer than we have. But that holds only where
 * the two sides agreed on AN ANSWER. Two kinds of agreement prove much less and are reported apart
 * rather than counted in:
 *
 *   MATCHED ERROR   both sides answered 4xx or 5xx, identically. The port did not change the
 *                   failure - worth knowing - but nothing about the data was compared.
 *   MATCHED 200     both sides answered 200 identically. THIS is the reviewer-free verdict.
 *
 * An identical but EMPTY body is the third weak case; this report carries no bodies, so
 * scripts/m2/probe-identical-bodies.mjs measures those separately and names them.
 */
const statusByRoute = new Map();
for (const r of report.perRequest) {
  const seen = statusByRoute.get(r.route) ?? new Set();
  seen.add(`${r.status[0]}/${r.status[1]}`);
  statusByRoute.set(r.route, seen);
}
const identicalRoutes = [];
for (const name of groups) {
  const group = inventory.groups.find((g) => g.group === name);
  for (const line of group.paths) {
    const route = line.replace(/^GET\s+/, '');
    if ((requestsByRoute.get(route) ?? 0) > 0 && (differencesByRoute.get(route) ?? 0) === 0) {
      const statuses = [...(statusByRoute.get(route) ?? [])].sort();
      identicalRoutes.push({ route, statuses: statuses.join(','), ok: statuses.every((s) => s.startsWith('2')) });
    }
  }
}
const matched200 = identicalRoutes.filter((i) => i.ok);
const matchedError = identicalRoutes.filter((i) => !i.ok);
console.log('#');
console.log(`# IDENTICAL AND 200 - ${matched200.length} route(s). THESE are the reviewer-free ones:`);
for (const i of matched200) console.log(`#   ${i.route}  status(es) ${i.statuses}`);
console.log(`# IDENTICAL BUT A MATCHED ERROR - ${matchedError.length} route(s): the port did not change`);
console.log('# the failure, but no data was compared, so these are NOT a reviewer-free pass:');
for (const i of matchedError) console.log(`#   ${i.route}  status(es) ${i.statuses}`);
console.log('#');
console.log('# identical, by name, with the status pair the agreement rests on:');
for (const name of groups) {
  const group = inventory.groups.find((g) => g.group === name);
  for (const line of group.paths) {
    const route = line.replace(/^GET\s+/, '');
    if ((requestsByRoute.get(route) ?? 0) > 0 && (differencesByRoute.get(route) ?? 0) === 0) console.log(`#   ${route}`);
  }
}
process.exit(totals.unreached === 0 ? 0 : 1);
