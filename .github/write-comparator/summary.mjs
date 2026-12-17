#!/usr/bin/env node
/*
 * THE WRITE-COMPARATOR WORKFLOW'S AGGREGATE (.github/workflows/write-comparator.yml, job `summary`).
 *
 * It reads every lane's downloaded artifact and writes ONE summary.json. Each verdict in it comes from a
 * machine channel, never from human output:
 *   - the lane's as-run.sh EXIT CODE, which the lane job wrote into lane.json (the slice's own verdict);
 *   - every report-runN.json the comparator (run.ts) wrote: its `verdict` and `exitCode` fields;
 *   - cmp: run 1's and run 2's report files compared BYTE FOR BYTE here (the same question as `cmp`);
 *   - every money-checksum.json the slice wrote: its top-level `equal`.
 *
 * A lane is PASS only when ALL of these hold:
 *   as-run.sh exited 0; at least one preserved report family exists; each family holds exactly `runs` reports
 *   (run1 .. runN); every report outside a `ruled/` directory says verdict PASS with exitCode 0; every run1/run2
 *   pair is byte-identical; every money-checksum.json outside `ruled/` and `seen-red/` says equal true.
 * A `ruled/` report is the slice's deliberate difference (an owner ruling): its verdict is recorded, and judged
 * only through as-run.sh's exit code, as the slice itself judges it.
 *
 *   node summary.mjs <lanes-dir> <out.json>
 *   env: LANES (the JSON list the plan job emitted), RUNS, SLICE, PIN_SHA, HEAD_SHA, RUN_URL
 *
 * Exit: 0 every lane PASS; 1 a lane FAILED (each one named on stderr and in summary.json); 2 could not answer.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const [dir, outPath] = process.argv.slice(2);
if (!dir || !outPath) { console.error("usage: summary.mjs <lanes-dir> <out.json>"); process.exit(2); }
let lanes, runs;
try {
  lanes = JSON.parse(process.env.LANES || "");
  runs = Number(process.env.RUNS);
} catch { console.error("LANES is not JSON"); process.exit(2); }
if (!Array.isArray(lanes) || lanes.length === 0) { console.error("LANES names no lane"); process.exit(2); }
if (!Number.isInteger(runs) || runs < 1) { console.error("RUNS is not a positive integer"); process.exit(2); }

const walk = (d) => readdirSync(d).flatMap((n) => {
  const p = join(d, n);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const readJson = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return undefined; } };
const posix = (p) => p.split(sep).join("/");

const result = {};
for (const lane of lanes) {
  const root = join(dir, `lane-${lane}`);
  const reasons = [];
  const row = { verdict: "FAIL", reasons, asRunExit: null, seconds: null, reports: [], cmp: [], moneyChecksums: [] };
  result[lane] = row;
  if (!existsSync(root)) { reasons.push("no artifact: the lane job uploaded nothing"); continue; }
  const meta = readJson(join(root, "lane.json"));
  if (!meta || typeof meta.asRunExit !== "number") { reasons.push("lane.json missing or without asRunExit"); continue; }
  row.asRunExit = meta.asRunExit;
  row.seconds = meta.seconds ?? null;
  if (meta.lane !== lane) reasons.push(`lane.json names lane ${meta.lane}, the artifact is ${lane}`);
  if (meta.asRunExit !== 0) reasons.push(`as-run.sh exited ${meta.asRunExit}`);

  const files = walk(root).map((p) => posix(relative(root, p)));
  const families = new Map(); // family dir (parent of runN/) -> { kind, runs: Map<n, rel> }
  for (const rel of files) {
    const m = rel.match(/^(?:(.*)\/)?run(\d+)\/report-run(\d+)\.json$/);
    if (!m || m[2] !== m[3]) continue;
    if (/(^|\/)(seen-red|judge-runs|judge-plants|plants)\//.test(rel)) continue;
    const family = m[1] ?? "";
    const kind = /(^|\/)ruled(\/|$)/.test(family) ? "ruled" : "preserved";
    const r = readJson(join(root, rel));
    const report = { report: rel, kind, verdict: r?.verdict ?? null, exitCode: r?.exitCode ?? null, route: r?.route ?? null };
    report.pass = report.verdict === "PASS" && report.exitCode === 0;
    row.reports.push(report);
    if (!r) reasons.push(`${rel} is not JSON`);
    else if (kind === "preserved" && !report.pass) reasons.push(`${rel}: ${report.verdict} exitCode ${report.exitCode}`);
    if (!families.has(family)) families.set(family, { kind, runs: new Map() });
    families.get(family).runs.set(Number(m[2]), rel);
  }
  const preserved = [...families.values()].filter((f) => f.kind === "preserved");
  if (preserved.length === 0) reasons.push("no preserved report: the comparator answered nothing for this lane");
  for (const [family, f] of families) {
    const have = [...f.runs.keys()].sort((a, b) => a - b);
    const want = Array.from({ length: runs }, (_, i) => i + 1);
    if (have.join(",") !== want.join(",")) reasons.push(`${family || "."}: runs ${have.join(",") || "none"}, expected ${want.join(",")}`);
    for (let n = 2; n <= runs; n++) {
      const a = f.runs.get(1), b = f.runs.get(n);
      if (!a || !b) continue;
      const equal = readFileSync(join(root, a)).equals(readFileSync(join(root, b)));
      row.cmp.push({ a, b, kind: f.kind, equal });
      if (!equal) reasons.push(`cmp ${a} ${b}: the reports differ`);
    }
  }
  for (const rel of files) {
    if (!/(^|\/)money-checksum\.json$/.test(rel) || /(^|\/)seen-red\//.test(rel)) continue;
    const kind = /(^|\/)ruled\//.test(rel) ? "ruled" : "preserved";
    const c = readJson(join(root, rel));
    const equal = c && typeof c.equal === "boolean" ? c.equal : null;
    row.moneyChecksums.push({ file: rel, kind, equal, postgres: c?.postgres ?? null, mongo: c?.mongo ?? null });
    if (kind === "preserved" && equal !== true) reasons.push(`${rel}: money checksum equal is ${equal}`);
  }
  if (reasons.length === 0) row.verdict = "PASS";
}

const failedLanes = lanes.filter((l) => result[l].verdict !== "PASS");
const summary = {
  verdict: failedLanes.length ? "FAIL" : "PASS",
  slice: process.env.SLICE ?? null,
  pin: process.env.PIN_SHA ?? null,
  head: process.env.HEAD_SHA ?? null,
  runs,
  run: process.env.RUN_URL ?? null,
  lanesPassed: lanes.length - failedLanes.length,
  lanesTotal: lanes.length,
  failedLanes,
  lanes: result,
};
writeFileSync(outPath, JSON.stringify(summary, null, 2) + "\n");
for (const l of failedLanes) console.error(`LANE FAILED: ${l}: ${result[l].reasons.join("; ")}`);
console.error(`write comparator: ${summary.verdict}, ${summary.lanesPassed} of ${summary.lanesTotal} lanes PASS`);
process.exit(failedLanes.length ? 1 : 0);
