#!/usr/bin/env node
/**
 * THE TYPECHECK GATE (item S; the owner, 23 November 2026, 16:50, and the queue's rule for S).
 *
 * Two rules it exists to satisfy, both his words:
 *
 *   "A gate must not be able to answer differently on two machines with the same code."
 *   "A gate that cannot answer must say so and fail. It must never exit 2 and be interpreted by
 *    hand" - least of all by the person whose work it is judging.
 *
 * WHAT WAS WRONG. `npx tsc --noEmit` exited 2 with hundreds of parse errors on a clean tree, but
 * only on a machine where a dev server had run. Next 16.2.1 regenerates the gitignored
 * `next-env.d.ts` containing `import "./.next/dev/types/routes.d.ts"`, that generated file uses
 * syntax the pinned tsc cannot parse, and `exclude` CANNOT keep out a file that is imported -
 * `exclude` only filters the `include` globs. `tsc --explainFiles` said so in as many words:
 * "Imported via "./.next/dev/types/routes.d.ts" from file 'next-env.d.ts'".
 *
 * The allowlist in harness/allowlist.json declared that hole closed, by `tsconfig.json`'s
 * `exclude: [".next"]`. That declaration could not have worked, and a false sentence sitting in the
 * one place the guard trusts is the more dangerous half of the fault - it is item W's fault again.
 *
 * WHAT THIS DOES INSTEAD. It typechecks against `tsconfig.gate.json`, whose inputs are committed
 * files only, and then it checks the two things that would let the old fault back in:
 *
 *   1. NO INPUT MAY COME FROM `.next/`. If one does, the program is reading a generated artifact and
 *      the answer depends on the machine, so the gate REFUSES rather than reporting the errors.
 *   2. EVERY COMMITTED SOURCE FILE MUST BE IN THE PROGRAM. A directory added to the repo and
 *      forgotten in tsconfig.gate.json would otherwise shrink the check silently - which is the
 *      green-by-checking-less fault the suite gate already refuses. Here it is a refusal too.
 *
 * The verdict is available BOTH WAYS, as the house rule requires: this exits 0 or 1 and writes
 * `typecheck-verdict.json`. Nothing is read from human output, and there is no exit 2.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, "..");
const PROJECT = path.join(ROOT, "tsconfig.gate.json");
const OUT = path.join(os.tmpdir(), "web-typecheck-gate");

const norm = (p) => String(p).split("\\").join("/");
const rel = (p) => {
  const n = norm(path.resolve(p));
  const r = norm(ROOT) + "/";
  return n.startsWith(r) ? n.slice(r.length) : n;
};

let verdictWritten = false;
function write(v) {
  try {
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, "typecheck-verdict.json"), JSON.stringify(v, null, 2));
    verdictWritten = true;
  } catch {
    /* the exit code is the verdict that always survives */
  }
}
function fail(reason, extra = {}) {
  console.error(`\nTYPECHECK GATE: FAILED - ${reason}`);
  write({ pass: false, reason, ...extra });
  process.exit(1);
}

/* tsc, run twice over the same program: once for the file list, once for the diagnostics. */
function tsc(args) {
  const bin = path.join(ROOT, "node_modules", "typescript", "bin", "tsc");
  if (!fs.existsSync(bin)) fail(`typescript is not installed at ${rel(bin)}`);
  const r = execFileSync(process.execPath, [bin, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  // tsc exits non-zero when there are diagnostics, which is not an exception here.
  }).toString?.() ?? "";
  return r;
}
function tscAllowingErrors(args) {
  const bin = path.join(ROOT, "node_modules", "typescript", "bin", "tsc");
  try {
    return { out: tsc(args), status: 0 };
  } catch (e) {
    return { out: `${e.stdout || ""}${e.stderr || ""}`, status: e.status ?? 1, bin };
  }
}

if (!fs.existsSync(PROJECT)) fail(`${rel(PROJECT)} is missing - the gate has no config to read`);

/* ---- 1. what is in the program? ---- */
const listed = tscAllowingErrors(["-p", norm(PROJECT), "--listFilesOnly"]);
const files = listed.out
  .split(/\r?\n/)
  .map((l) => l.trim())
  .filter(Boolean)
  .filter((l) => !/error TS/.test(l))
  .map(norm);
if (!files.length) fail("tsc listed no input files, so the gate cannot answer", { listedStatus: listed.status });

const fromNext = files.filter((f) => /\/\.next\//.test(f)).map(rel);
const inputs = files.filter((f) => !/\/node_modules\//.test(f)).map(rel);

/* ---- 2. rule 1: no generated input ---- */
if (fromNext.length)
  fail(
    `${fromNext.length} input file(s) come from .next/, which a dev server generates - the answer ` +
      "would depend on whether one had run. The gate refuses rather than reporting their errors.",
    { generatedInputs: fromNext.slice(0, 20), inputCount: inputs.length },
  );

/* ---- 3. rule 2: every committed source file is checked ---- */
let tracked = [];
try {
  tracked = execFileSync("git", ["ls-files", "*.ts", "*.tsx"], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  })
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map(norm);
} catch {
  fail("git ls-files failed, so the gate cannot tell whether it checked every committed source file");
}
const seen = new Set(inputs);
/* `.d.ts` files are ambient and may legitimately be pulled in by reference rather than by include. */
const unchecked = tracked.filter((f) => !seen.has(f) && !f.endsWith(".d.ts"));
if (unchecked.length)
  fail(
    `${unchecked.length} committed source file(s) are in the repository but NOT in the gate's ` +
      "program, so this run would have checked less than the code. Add their directory to " +
      "tsconfig.gate.json.",
    { unchecked: unchecked.slice(0, 25), inputCount: inputs.length },
  );

/* ---- 4. the diagnostics ---- */
const run = tscAllowingErrors(["-p", norm(PROJECT), "--pretty", "false"]);
const errors = run.out
  .split(/\r?\n/)
  .map((l) => l.trim())
  .filter((l) => /error TS\d+/.test(l));

const verdict = {
  pass: errors.length === 0 && run.status === 0,
  project: rel(PROJECT),
  inputCount: inputs.length,
  trackedSourceCount: tracked.length,
  generatedInputs: [],
  tscStatus: run.status,
  errorCount: errors.length,
  errors: errors.slice(0, 100),
};
write(verdict);

console.log(
  `TYPECHECK GATE: ${verdict.inputCount} project file(s) checked against ${rel(PROJECT)}; ` +
    `${tracked.length} committed .ts/.tsx tracked; 0 inputs from .next/.`,
);
if (!verdict.pass) {
  for (const e of errors.slice(0, 40)) console.error(`  ${e}`);
  fail(
    `${errors.length} type error(s) (tsc exit ${run.status}). Both channels agree: the error list ` +
      "and the exit code.",
    verdict,
  );
}
console.log(
  "TYPECHECK GATE: PASS - no type errors, no generated input, and every committed source file was " +
    "in the program.",
);
void verdictWritten;
