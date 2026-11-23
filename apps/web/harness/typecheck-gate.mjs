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

const VERDICT = path.join(OUT, "typecheck-verdict.json");

/*
 * THE STALE VERDICT IS REMOVED BEFORE ANYTHING RUNS. A reviewer found two faults here. The file was
 * never cleared, so a run that died before writing left the PREVIOUS run's verdict on disk for
 * anything reading the JSON channel - and a run whose write FAILED (full disk, read-only temp, the
 * path held open) printed PASS, exited 0, and discarded the one variable that knew, with a literal
 * `void verdictWritten;`. The header claimed the verdict was "available BOTH WAYS, as the house rule
 * requires", and it could silently be available one way and wrong the other.
 */
try {
  fs.rmSync(VERDICT, { force: true });
} catch {
  /* nothing to clear is the normal case */
}

let writeError = null;
function write(v) {
  try {
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(VERDICT, JSON.stringify(v, null, 2));
  } catch (e) {
    writeError = e;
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

/* ---- 0. rule 0: the options this gate judges under cannot drift ---- */
/*
 * THE FAULT THIS CLOSES IS MINE, AND IT WAS THE SAME FAULT TWICE. Item S was ordered because `tsc`
 * answered differently on two machines with the same code. I built this gate, wrote in the diff
 * guard's allowlist that "the typecheck gate no longer reads this config", and an independent
 * reviewer ran one command and showed the sentence was false:
 *
 *   tsc -p tsconfig.gate.json --showConfig
 *     -> target, lib, strict, jsx, moduleResolution, paths, plugins ... all of them from tsconfig.json
 *
 * `tsconfig.gate.json` line 16 is `"extends": "./tsconfig.json"`. Only `include`, `exclude`,
 * `noEmit` and `incremental` are the gate's own; every compilerOption is inherited from the file
 * NEXT REWRITES. So I had replaced a false sentence with a different false sentence, in the place the
 * entry itself calls "the one place the guard trusts" - which is the W fault, from me, in the commit
 * that corrected it.
 *
 * The reviewer's concrete failure: flip `"strict": false` in `tsconfig.json` - a Next rewrite, a bad
 * merge, or a developer experimenting - and the diff guard still exits 0, because `tsconfig.json` is
 * on its allow list, and this gate reports PASS on code with null-safety errors. Same committed code,
 * two answers.
 *
 * WHY THE PIN, AND NOT DROPPING `extends`. Dropping it would mean restating every compilerOption
 * here, which then drifts from the options the BUILD uses - so the gate would check real code under
 * unreal settings, which is a worse version of the same disease. Inheriting is right; inheriting
 * SILENTLY is not. So the gate resolves its own effective options and refuses unless they are exactly
 * the committed set in `harness/gate-compiler-options.json`.
 *
 * It pins the RESOLVED set, which is the point: `strict: true` implies `strictNullChecks`,
 * `noImplicitAny` and six more, so flipping the one flag moves eight pinned values and the gate names
 * every one of them. A TypeScript upgrade that changes a default also fails here, deliberately - for
 * a gate whose purpose is "the same code gets the same answer", a changed default IS a change of
 * answer, and updating the pin is a decision somebody should have to make on purpose.
 */
const PINNED = path.join(ROOT, "harness", "gate-compiler-options.json");
if (!fs.existsSync(PINNED)) fail(`${rel(PINNED)} is missing - the gate cannot tell what it is judging under`);

const shown = tscAllowingErrors(["-p", norm(PROJECT), "--showConfig"]);
let effective;
try {
  effective = JSON.parse(shown.out).compilerOptions ?? {};
} catch {
  fail("tsc could not report the gate's effective configuration, so the gate cannot answer", {
    showConfigStatus: shown.status,
  });
}
const pinned = JSON.parse(fs.readFileSync(PINNED, "utf8"));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const drift = [];
for (const k of new Set([...Object.keys(pinned), ...Object.keys(effective)])) {
  if (!same(pinned[k], effective[k])) {
    drift.push(`${k}: pinned ${JSON.stringify(pinned[k]) ?? "(absent)"}, now ${JSON.stringify(effective[k]) ?? "(absent)"}`);
  }
}
if (drift.length)
  fail(
    `${drift.length} compiler option(s) differ from harness/gate-compiler-options.json. The gate ` +
      "inherits its options from tsconfig.json, which Next rewrites, so a drift here means this run " +
      "would judge the same code under different settings than the last one. Read the change, then " +
      "update the pin on purpose if it is wanted.",
    { drift },
  );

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
const trackedSet = new Set(tracked);

/*
 * RULE 2 WENT ONLY ONE WAY, which a reviewer caught from the gate's own output: it reported "1170
 * project files checked, 1169 committed .ts/.tsx tracked". One input was not a committed file and the
 * gate neither named nor refused it. `include` is a filesystem glob, so ANY untracked .ts/.tsx under
 * app/, components/, hooks/, lib/, types/ is an input - which means a developer with an uncommitted
 * `lib/scratch.ts` gets exit 1 while CI on the identical committed tree gets exit 0. That is the
 * machine-dependence this gate exists to remove, in the direction I had not looked.
 */
const uncommitted = inputs.filter((f) => !trackedSet.has(f) && !f.endsWith(".d.ts"));
if (uncommitted.length)
  fail(
    `${uncommitted.length} file(s) in the gate's program are NOT committed, so this run judged code ` +
      "that CI will not have. Commit them or move them out of the project's include globs.",
    { uncommitted: uncommitted.slice(0, 25), inputCount: inputs.length },
  );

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
  "TYPECHECK GATE: PASS - no type errors, no generated input, pinned compiler options, and every " +
    "committed source file in the program and nothing else.",
);

/*
 * AND IF THE JSON CHANNEL IS NOT THERE, SAY SO RATHER THAN CLAIM TWO. The exit code is the verdict
 * that always survives, which is why the gate still exits 0 here - but a reader told there are two
 * channels must not be left reading a file this run never wrote. The old code set a flag and then
 * discarded it with `void verdictWritten;`.
 */
if (writeError) {
  console.error(
    `TYPECHECK GATE: the verdict JSON could not be written (${writeError.code ?? writeError.message}). ` +
      "The exit code above is the only channel for this run; do not read " +
      `${rel(VERDICT)}, which is not this run's.`,
  );
}
