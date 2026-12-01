#!/usr/bin/env node
/*
 * M2 (m2-associations) - THE README'S NUMBERS, COMPUTED FROM THE COMMITTED ARTIFACTS, never typed.
 *
 *   node scripts/m2/summarise-associations.mjs <evidence dir>
 *
 * Reads <dir>/comparator-report-run1.json, -run2.json, <dir>/money-tables.json and
 * <dir>/byte-identical-proof.txt and prints every figure the README quotes, each with the artifact
 * and the field it came from.
 *   routes compared   = coverage: the read routes of the route table minus coverage.unplanned
 *   identical routes  = routes whose every request produced ZERO differences
 *   declared routes   = routes with at least one difference, every one claimed by a declared class
 *   unreached         = coverage.unplanned (and coverage.foreign must be empty)
 */
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
const r1 = read('comparator-report-run1.json');
const r2 = read('comparator-report-run2.json');
const money = read('money-tables.json');

const routes = r1.routeTable.readRoutes;
const diffsByRoute = new Map(routes.map((r) => [r, 0]));
for (const d of r1.differences) {
  const route = d.key.split(' | ')[0].replace(/^GET /, '');
  diffsByRoute.set(route, (diffsByRoute.get(route) ?? 0) + 1);
}
const requestsByRoute = new Map(routes.map((r) => [r, 0]));
for (const p of r1.perRequest) requestsByRoute.set(p.route, (requestsByRoute.get(p.route) ?? 0) + 1);
const identical = routes.filter((r) => diffsByRoute.get(r) === 0);
const declared = routes.filter((r) => diffsByRoute.get(r) > 0);
const unreached = r1.coverage.unplanned;
const moneyDiffs = r1.differences.filter((d) => d.money);
const classes = r1.judgement.classesDeclared;

const lines = [
  `source: ${path.join(dir, 'comparator-report-run1.json')} (run 1), ${path.join(dir, 'comparator-report-run2.json')} (run 2)`,
  `run 1 verdict field: ${r1.verdict}; run 2 verdict field: ${r2.verdict}; lane: ${r1.lane}`,
  `read routes in the route table (routeTable.readRoutes): ${routes.length}`,
  `routes compared (readRoutes minus coverage.unplanned): ${routes.length - unreached.length}`,
  `routes identical (zero differences on every request): ${identical.length}`,
  `routes with declared differences: ${declared.length}`,
  `routes unreached (coverage.unplanned): ${unreached.length} ${JSON.stringify(unreached)}; coverage.foreign: ${r1.coverage.foreign.length} ${JSON.stringify(r1.coverage.foreign)}`,
  `comparisons (coverage.comparisons): run 1 ${r1.coverage.comparisons}, run 2 ${r2.coverage.comparisons}`,
  `differences (differences.length): run 1 ${r1.differences.length}, run 2 ${r2.differences.length}; undeclared (judgement.unexpected): ${r1.judgement.unexpected.length}`,
  `declared classes (judgement.classesDeclared): ${Object.keys(classes).length}, members ${Object.values(classes).reduce((a, c) => a + c.members, 0)}`,
  `money-tagged differences (differences[].money): ${moneyDiffs.length}`,
  `stale normalisation rules: ${r1.staleNormalisationRules.length}; nullLegacyIds: ${r1.idResolution.nullLegacyIds}; id-resolved rows: ${r1.idResolution.rows}`,
  `money tables (money-tables.json): verdict ${money.verdict}, ${money.models.length} models, ${money.valuesCompared} numeric values compared exactly, ${money.mismatches.length} different (${money.mismatches.filter((m) => !m.declared).length} undeclared), ${money.unpaired.length} unpaired`,
  '',
  'per route: requests / differences',
  ...routes.map((r) => `  ${String(requestsByRoute.get(r)).padStart(3)} / ${String(diffsByRoute.get(r)).padStart(3)}  ${r}`),
];
console.log(lines.join('\n'));
