#!/usr/bin/env node
/*
 * M2 - SPLIT THE IDENTICAL ROUTES THREE WAYS, because a combined count is a lie.
 *
 * THE OWNER'S STANDARD (25 November, 14:30 and the worker brief): for a ported READ route the
 * comparator's PASS replaces the reviewer. But an identical verdict can rest on nothing:
 *
 *   NON-EMPTY 200 ON BOTH SIDES   the answer was real on both sides and byte-identical. THIS is the
 *                                 reviewer-free set, and it is the only one of the three that is.
 *   SAME ERROR ON BOTH SIDES      both sides refused, or both 500ed, in the same words. An answer
 *                                 both sides must agree on - and no evidence at all about the data.
 *   EMPTY ON BOTH SIDES           `200 {"data":[]}`. The failure shape a data migration has to
 *                                 fear: not an error, a silent empty answer. It compares identical
 *                                 and proves nothing.
 *
 * A route counts as identical only when EVERY request plan that reached it had zero differences, so
 * one declared difference anywhere on a route takes the whole route out of the reviewer-free set.
 *
 *   node scripts/m2/split-identical-routes.mjs <comparator-report.json> <dump-dir>
 *
 * Exit 0 having printed the split; 2 if it cannot read its inputs. A survey, not a gate.
 */
import fs from "node:fs";
import path from "node:path";

const [reportPath, dumpDir] = process.argv.slice(2);
if (!reportPath || !dumpDir) {
  process.stderr.write("usage: split-identical-routes.mjs <comparator-report.json> <dump-dir>\n");
  process.exit(2);
}
for (const p of [reportPath, dumpDir]) {
  if (!fs.existsSync(p)) {
    process.stderr.write(`CANNOT ANSWER: ${p} does not exist\n`);
    process.exit(2);
  }
}

const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));

/** route -> the dumped bodies of every comparison on it, in plan order. */
const bodies = new Map();
for (const f of fs.readdirSync(dumpDir).filter((x) => x.endsWith(".json")).sort()) {
  const d = JSON.parse(fs.readFileSync(path.join(dumpDir, f), "utf8"));
  bodies.set(d.route, [...(bodies.get(d.route) ?? []), d]);
}

/** Is this body a REAL answer: a 200 whose payload is not empty and not absent? */
const substantive = (side) => {
  if (side.status !== 200) return false;
  const b = side.body;
  if (b === null || typeof b !== "object") return false;
  const data = "data" in b ? b.data : b;
  if (data === null || data === undefined) return false;
  if (Array.isArray(data)) return data.length > 0;
  if (typeof data === "object") return Object.keys(data).length > 0;
  return true;
};
const errored = (side) => side.status >= 400;

const byRoute = new Map();
for (const r of report.perRequest) {
  const e = byRoute.get(r.route) ?? { comparisons: 0, differences: 0, statuses: new Set() };
  e.comparisons += 1;
  e.differences += r.differences;
  e.statuses.add(r.status.join("/"));
  byRoute.set(r.route, e);
}

const buckets = { nonEmpty: [], sameError: [], bothEmpty: [], mixed: [], declared: [] };
for (const [route, e] of [...byRoute.entries()].sort()) {
  const label = `${route}  (${e.comparisons} comparison(s), statuses ${[...e.statuses].sort().join(" ")})`;
  if (e.differences > 0) {
    buckets.declared.push(`${label}  ${e.differences} declared difference(s)`);
    continue;
  }
  const bs = bodies.get(route) ?? [];
  if (!bs.length) {
    buckets.mixed.push(`${label}  NO DUMPED BODY - cannot be classified, so it is NOT counted reviewer-free`);
    continue;
  }
  const allSubstantive = bs.every((d) => substantive(d.left) && substantive(d.right));
  const allErrored = bs.every((d) => errored(d.left) && errored(d.right));
  const allEmpty = bs.every((d) => !substantive(d.left) && !substantive(d.right) && !errored(d.left) && !errored(d.right));
  if (allSubstantive) buckets.nonEmpty.push(label);
  else if (allErrored) buckets.sameError.push(label);
  else if (allEmpty) buckets.bothEmpty.push(label);
  else {
    const n = bs.filter((d) => substantive(d.left) && substantive(d.right)).length;
    buckets.mixed.push(`${label}  ${n} of ${bs.length} comparison(s) non-empty on both sides, the rest empty or errored`);
  }
}

const show = (title, rows) => {
  process.stdout.write(`\n${title}: ${rows.length}\n`);
  for (const r of rows) process.stdout.write(`  ${r}\n`);
};
process.stdout.write(
  `lane ${report.lane}, verdict ${report.verdict}, ${report.coverage.comparisons} comparison(s) over ` +
    `${report.routeTable.readRoutes.length} read route(s), ${report.coverage.unplanned.length} uncompared\n`,
);
show("IDENTICAL over NON-EMPTY 200s on BOTH sides - REVIEWER-FREE", buckets.nonEmpty);
show("IDENTICAL only because BOTH SIDES RETURN THE SAME ERROR - proves nothing about the data", buckets.sameError);
show("IDENTICAL only because BOTH SIDES ARE EMPTY - proves nothing", buckets.bothEmpty);
show("IDENTICAL but MIXED across its comparisons - NOT counted reviewer-free", buckets.mixed);
show("CARRIES A DECLARED DIFFERENCE - not a pass, goes to a reviewer", buckets.declared);
process.stdout.write(
  `\nreviewer-free ${buckets.nonEmpty.length} | same-error ${buckets.sameError.length} | both-empty ${buckets.bothEmpty.length} | mixed ${buckets.mixed.length} | declared ${buckets.declared.length} | total ${byRoute.size}\n`,
);
