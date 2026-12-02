#!/usr/bin/env node
/*
 * M2 ticket 66 - RETIRE EXACTLY THE DECLARED CLASSES A COMPARATOR REPORT NAMES STALE, AND NOTHING ELSE.
 *
 * The ticket's rule: a stale declaration is retired ONLY on the comparator's own naming
 * (`judgement.classesStale` of a committed report). So this takes the naming from the report, never
 * from a person: it removes those class names from the declaration file, refuses (exit 1) if the
 * report names a class the file does not hold (the file and the report disagree, so the naming is not
 * about this file), and never touches any other class - not its reason, not its membersSha.
 *
 *   node retire-stale-classes.mjs <expected-differences.json> <comparator-report.json>
 *   exit 0 = retired (each name printed); 1 = a named class is not in the file; 2 = cannot answer.
 */
import fs from "node:fs";

const [expectedPath, reportPath] = process.argv.slice(2);
if (!expectedPath || !reportPath) {
  console.error("usage: node retire-stale-classes.mjs <expected-differences.json> <comparator-report.json>");
  process.exit(2);
}
let file;
let report;
try {
  file = JSON.parse(fs.readFileSync(expectedPath, "utf8"));
  report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
} catch (e) {
  console.error(`CANNOT ANSWER: ${e.message}`);
  process.exit(2);
}
const named = report?.judgement?.classesStale;
if (!Array.isArray(named)) {
  console.error("CANNOT ANSWER: the report has no judgement.classesStale array");
  process.exit(2);
}
const missing = named.filter((n) => !(n in (file.classes || {})));
if (missing.length) {
  console.error(`REFUSED: the report names ${missing.length} stale class(es) the file does not hold:\n  ${missing.join("\n  ")}`);
  process.exit(1);
}
for (const n of named) delete file.classes[n];
// Preserve the file's own line endings.
const raw = fs.readFileSync(expectedPath, "utf8");
const eol = raw.includes("\r\n") ? "\r\n" : "\n";
fs.writeFileSync(expectedPath, JSON.stringify(file, null, 2).replace(/\n/g, eol) + eol);
console.log(`retired ${named.length} class(es) named stale by ${reportPath} (verdict ${report.verdict}, lane ${report.lane ?? "?"}, takenAt ${report.takenAt ?? "?"}):`);
for (const n of named) console.log(`  ${n}`);
console.log(`${Object.keys(file.classes).length} class(es) remain declared`);
process.exit(0);
