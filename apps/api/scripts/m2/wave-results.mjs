#!/usr/bin/env node
/*
 * TICKET 78 - THE POST-BACKFILL WAVE'S TABLE, read out of the lanes' own comparator reports.
 * Nothing here is transcribed: each row is that lane's report's own verdict, judgement counts and
 * perRequest length, plus the wrapper's exit code from its summary line.
 *
 *   node scripts/m2/wave-results.mjs <waveDir> [out.json]
 *
 * Exit 0 always - this is a reader, not a judge. The lanes' own exit codes are the verdicts.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2];
if (!dir) { console.error("usage: <waveDir> [out.json]"); process.exit(2); }
const rows = [];
for (const lane of readdirSync(dir).filter((n) => existsSync(join(dir, n, "driver.log"))).sort()) {
  const p = join(dir, lane, "comparator-report-run1.json");
  const p2 = join(dir, lane, "comparator-report-run2.json");
  const sum = existsSync(join(dir, lane, "00-wave-summary.txt")) ? readFileSync(join(dir, lane, "00-wave-summary.txt"), "utf8").trim() : "";
  const rc = /exit (\S+)/.exec(sum)?.[1] ?? "?";
  if (!existsSync(p)) { rows.push({ lane, exit: rc, verdict: "NO REPORT", note: "the driver stopped before the comparator - see driver.log" }); continue; }
  const r = JSON.parse(readFileSync(p, "utf8"));
  const byRoute = {};
  for (const k of r.judgement.unexpected ?? []) { const rt = k.split(" | ")[0]; byRoute[rt] = (byRoute[rt] ?? 0) + 1; }
  rows.push({
    lane, exit: rc, verdict: r.verdict,
    undeclared: (r.judgement.unexpected ?? []).length,
    staleClasses: (r.judgement.classesStale ?? []).length,
    declaredClasses: Object.keys(r.judgement.classesDeclared ?? {}).length,
    differences: Object.values(r.differences ?? {}).length,
    comparisons: r.perRequest.length,
    passedTwice: existsSync(p2) && JSON.parse(readFileSync(p2, "utf8")).verdict === "PASS" && r.verdict === "PASS",
    undeclaredByRoute: byRoute,
    staleClassNames: (r.judgement.classesStale ?? []).slice(0, 20),
  });
}
const out = {
  takenAt: new Date().toISOString(),
  lanes: rows.length,
  passedTwice: rows.filter((x) => x.passedTwice).length,
  failed: rows.filter((x) => x.verdict === "FAIL").length,
  noReport: rows.filter((x) => x.verdict === "NO REPORT").length,
  withStaleClasses: rows.filter((x) => x.staleClasses > 0).map((x) => x.lane),
  rows,
};
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(out, null, 1));
console.log(`${out.lanes} lane(s): ${out.passedTwice} passed twice, ${out.failed} FAIL, ${out.noReport} no report`);
for (const r of rows) {
  console.log(`  ${r.lane.padEnd(26)} exit ${String(r.exit).padEnd(3)} ${String(r.verdict).padEnd(10)} undeclared ${String(r.undeclared ?? "-").padEnd(5)} staleClasses ${String(r.staleClasses ?? "-").padEnd(4)} comparisons ${r.comparisons ?? "-"}${Object.keys(r.undeclaredByRoute ?? {}).length ? "  " + JSON.stringify(r.undeclaredByRoute) : ""}`);
}
