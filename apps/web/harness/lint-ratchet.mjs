#!/usr/bin/env node
/**
 * THE LINT RATCHET: fail on anything new, leave today's findings alone, and tighten as they are fixed.
 *
 * The owner, 17 November 2026, 20:40:
 *
 *   "630 findings is not a gate, it is a wall. **Wire it so it fails on anything *new*, with today's
 *    findings recorded as a baseline**, then burn the baseline down as files are touched anyway. That
 *    is the only version of this that is neither ignoring it nor stopping everything."
 *
 * ESLint could not run here at all until today (`FlatCompat` was handed a config that is already flat,
 * and the eslintrc validator threw on a circular plugin object before reading a file). With it running:
 * 1161 files, 338 errors, 292 warnings.
 *
 * HOW IT JUDGES, and why it is this and not a total:
 *
 *   The baseline is a count per FILE per RULE. A total would let a new violation in one file hide
 *   behind a fix in another, which is the same trick as a gate that greps a summary line. Per file and
 *   per rule, a new `no-explicit-any` in `Column.tsx` fails even if ten were fixed elsewhere.
 *
 *   A count that GOES DOWN is not a failure — it is the ratchet turning. The script says so and writes
 *   the tightened baseline when asked, so the floor only ever moves one way.
 *
 *   A file not in the baseline either is new or was clean, and the script cannot tell which without
 *   git. It does not need to: both must stay clean, so it reports what it knows - "had none, and must
 *   keep none". Today's mess is grandfathered; tomorrow's is not.
 *
 * `--tighten` rewrites the baseline from the current run. It is deliberately a separate command and
 * never automatic: a gate that rewrites its own standard whenever it runs is the wrapper that cannot
 * fail, in a new costume.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const BASELINE = path.join(here, "lint-baseline.json");

/** The current findings, as { "relative/path.tsx": { "rule-id": count } }. */
function currentFindings() {
  let raw;
  try {
    raw = execFileSync("npx", ["eslint", ".", "--format", "json"], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      shell: process.platform === "win32",
    });
  } catch (e) {
    // ESLint exits non-zero when it finds errors; that is expected and its stdout is still the report.
    raw = e.stdout;
    if (!raw) {
      console.error("lint-ratchet: ESLint produced no report at all.");
      console.error(String(e.stderr || e.message).slice(0, 2000));
      process.exit(2);
    }
  }
  const report = JSON.parse(raw);
  const out = {};
  for (const file of report) {
    if (!file.messages?.length) continue;
    const rel = path.relative(root, file.filePath).split(path.sep).join("/");
    const byRule = (out[rel] ??= {});
    for (const m of file.messages) {
      const rule = m.ruleId ?? "(parse-error)";
      byRule[rule] = (byRule[rule] ?? 0) + 1;
    }
  }
  return out;
}

const current = currentFindings();

if (process.argv.includes("--tighten") || process.argv.includes("--write")) {
  fs.writeFileSync(BASELINE, `${JSON.stringify(current, null, 2)}\n`);
  const total = Object.values(current).reduce((n, r) => n + Object.values(r).reduce((a, b) => a + b, 0), 0);
  console.log(`lint-ratchet: baseline written — ${Object.keys(current).length} file(s), ${total} finding(s).`);
  console.log("Commit harness/lint-baseline.json. The floor only moves down.");
  process.exit(0);
}

if (!fs.existsSync(BASELINE)) {
  console.error("lint-ratchet: no baseline. Create one with `node harness/lint-ratchet.mjs --tighten`.");
  process.exit(2);
}

const baseline = JSON.parse(fs.readFileSync(BASELINE, "utf8"));

const worse = [];
const better = [];
for (const [file, rules] of Object.entries(current)) {
  const base = baseline[file] ?? {};
  for (const [rule, count] of Object.entries(rules)) {
    const was = base[rule] ?? 0;
    if (count > was) worse.push({ file, rule, was, now: count, wasClean: !(file in baseline) });
  }
}
for (const [file, rules] of Object.entries(baseline)) {
  const now = current[file] ?? {};
  for (const [rule, was] of Object.entries(rules)) {
    const count = now[rule] ?? 0;
    if (count < was) better.push({ file, rule, was, now: count });
  }
}

const sum = (o) => Object.values(o).reduce((n, r) => n + Object.values(r).reduce((a, b) => a + b, 0), 0);
console.log(`lint-ratchet: ${sum(current)} finding(s) now, ${sum(baseline)} in the baseline.`);

if (better.length) {
  console.log(`\nFixed since the baseline (${better.length}) — run with --tighten to lower the floor:`);
  for (const b of better.slice(0, 20)) console.log(`  ${b.file}  ${b.rule}  ${b.was} -> ${b.now}`);
  if (better.length > 20) console.log(`  … and ${better.length - 20} more`);
}

if (worse.length) {
  console.log(`\nNEW since the baseline (${worse.length}) — this is what fails:`);
  for (const w of worse) {
    /* A file absent from the baseline either is new or was clean. The script cannot tell which
       without git, and it does not need to: both must stay clean. It says the thing it KNOWS. */
    const how = w.wasClean ? "had none, and must keep none" : `was ${w.was}`;
    console.log(`  ${w.file}  ${w.rule}  ${how} -> ${w.now}`);
  }
  console.log("\nlint-ratchet: FAIL");
  process.exit(1);
}

console.log("\nlint-ratchet: OK (nothing new)");
process.exit(0);
