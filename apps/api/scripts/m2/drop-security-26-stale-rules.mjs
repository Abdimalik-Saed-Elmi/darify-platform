#!/usr/bin/env node
/*
 * SECURITY #26 (owner's ruling, 6 Dec 2026) - remove from a lane's rules file the normalisation rules a
 * comparator report names as STALE, and ONLY those on the routes the fix changed. After the fix the
 * MongoDB side answers 500 on those manager routes for every request (issue #25: Prisma's MongoDB
 * connector fails denyIfManagerTenantDenied's OR of some + none), so no MongoDB body carries the ids
 * these rules resolve; a rule that matches nothing fails the run, and keeping it would be a guess.
 *
 *   node scripts/m2/drop-security-26-stale-rules.mjs <comparator-report.json> <rules-file.ts> <route> [<route> ...]
 *
 * Each stale key "<kind> <route> <pointer>" must match exactly ONE one-line rule in the file, or this
 * refuses (exit 1) and changes nothing. A stale rule on any other route is listed and left alone.
 */
import fs from "node:fs";

const [reportPath, rulesPath, ...routes] = process.argv.slice(2);
if (!reportPath || !rulesPath || !routes.length) {
  console.error("usage: drop-security-26-stale-rules.mjs <report.json> <rules.ts> <route> [...]");
  process.exit(2);
}
const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
const lines = fs.readFileSync(rulesPath, "utf8").split("\n");
const stale = (report.staleNormalisationRules ?? []).map((k) => k.replace(/ tiesBy$/, ""));
const mine = [...new Set(stale.filter((k) => routes.some((r) => k.split(" ")[1] === r)))];
const others = stale.filter((k) => !mine.includes(k));
const has = (line, key, value) =>
  line.includes(`"${key}":${JSON.stringify(value)}`) || line.includes(`${key}: ${JSON.stringify(value)}`);
const drop = new Set();
for (const k of mine) {
  const [kind, route, ...rest] = k.split(" ");
  const pointer = rest.join(" ");
  const hits = lines.map((l, i) => [l, i]).filter(([l]) => has(l, "kind", kind) && has(l, "route", route) && has(l, "pointer", pointer));
  if (hits.length !== 1) {
    console.error(`REFUSED: ${hits.length} line(s) match stale rule ${k}`);
    process.exit(1);
  }
  drop.add(hits[0][1]);
}
fs.writeFileSync(rulesPath, lines.filter((_, i) => !drop.has(i)).join("\n"));
console.log(JSON.stringify({ dropped: drop.size, staleOnOtherRoutesLeftAlone: others }));
