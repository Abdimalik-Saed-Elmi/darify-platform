#!/usr/bin/env node
// THE PROVER FOR scripts/check-no-dist-tests-undeclared.mjs.
//
// THE CLAIM, in one sentence, because every plant has to be on the side of it:
//
//   "A package testing its own dist without declaring its build reddens."
//
// So each plant builds the thing the sentence says cannot stand - a package whose test reaches into
// its own dist/, with a turbo.json that does not declare that package's own build, uncached - and
// requires the check to redden on it, naming the package and the property. A guard that never
// passes is not a guard either, so a correct tree must be green; a gate that cannot look must say
// 2, not 0 and not 1; and a declaration that answers nothing must redden too.
//
// THE PLANT THAT MATTERS MOST is the dynamic import. The three real references in this repository
// are `await import("../dist/index.js")`, and a sweep written with a `from` / `require(` pattern
// finds ZERO of them - a mistake made here twice. That plant asserts, before it believes anything,
// that the planted file really contains no `from` and no `require(`, so that a check written the
// old way would walk past it and this prover would fail.
//
// Fixtures are built in a temporary directory and handed to the real check script, spawned as a
// child process, through TURBO_JSON and PACKAGES_DIR - the same runner the gate uses. Nothing in
// the repository is written to. That is asserted rather than assumed: the real turbo.json and every
// file the check reads under packages/ are hashed before and after, and a byte that moved fails
// the prover.
//
// The verdict of every case is read from the check's exit code AND its JSON report, never from its
// prose, and the two are required to agree (report.exit_code === the process's status).
//
//   node scripts/prove-no-dist-tests-undeclared.mjs
//
// Exit 0 = every case gave the verdict it was supposed to give, for the right reason, and no byte
//          of the real tree moved.
// Exit 1 = one did not, or a byte moved.
// Exit 2 = the prover could not run.
// The JSON report goes to stdout, the human case list to stderr.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  existsSync,
  readdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const NAME = "prove-no-dist-tests-undeclared";
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const CHECK = resolve(HERE, "check-no-dist-tests-undeclared.mjs");
const REAL_TURBO = resolve(ROOT, "turbo.json");
const REAL_PACKAGES = resolve(ROOT, "packages");

function die(why) {
  process.stdout.write(
    JSON.stringify({ prover: "no-dist-tests-undeclared", pass: false, ran: false, why }) + "\n",
  );
  process.stderr.write(`${NAME}: PROVER CANNOT RUN - ${why}\n`);
  process.exit(2);
}
for (const f of [CHECK, REAL_TURBO, REAL_PACKAGES]) if (!existsSync(f)) die(`missing ${f}`);

// ---- the real tree, hashed, so "nothing was touched" is a measurement --------------------------
const SKIP = new Set(["node_modules", "dist", ".turbo", ".next", ".git", "coverage"]);
function realInputs() {
  const files = [REAL_TURBO];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP.has(e.name)) walk(full);
      } else if (e.isFile()) files.push(full);
    }
  };
  walk(REAL_PACKAGES);
  return files.sort();
}
const sha = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
const snapshot = () => new Map(realInputs().map((f) => [f, sha(f)]));
const before = snapshot();

// ---- the runner --------------------------------------------------------------------------------
/** Run the real check. The verdict is the exit code plus the JSON on stdout - never the prose. */
function runCheck(turboPath, packagesDir) {
  const r = spawnSync(process.execPath, [CHECK, "--json"], {
    env: { ...process.env, TURBO_JSON: turboPath, PACKAGES_DIR: packagesDir },
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  if (r.error) die(`could not spawn the check: ${r.error.message}`);
  let report = null;
  try {
    report = JSON.parse(r.stdout);
  } catch {
    report = null; // a check that cannot emit JSON fails every case below
  }
  return { status: r.status, report };
}

// ---- the fixtures ------------------------------------------------------------------------------
let tmp;
try {
  tmp = mkdtempSync(join(tmpdir(), "prove-no-dist-tests-undeclared-"));
} catch (e) {
  die(`cannot create a temporary directory: ${e.message}`);
}
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));

const ALPHA = "@fx/alpha";
const BETA = "@fx/beta";
const BASE_TASKS = {
  build: { dependsOn: ["^build"], outputs: ["dist/**"] },
  test: { dependsOn: ["^build"], cache: false },
};
const turboWith = (extra) => JSON.stringify({ tasks: { ...BASE_TASKS, ...extra } }, null, 2);
const CORRECT = { dependsOn: ["build"], cache: false };

const pkgJson = (name, scripts = { build: "tsc", test: "node --test" }) =>
  JSON.stringify({ name, version: "0.0.0", private: true, type: "module", scripts }, null, 2);

/** The ways a test can reach its own dist. None is privileged; the check must see every one. */
const FORMS = {
  "static-from": 'import { x } from "../dist/index.js";\nconsole.log(x);\n',
  "await-import": 'const { x } = await import("../dist/index.js");\nconsole.log(x);\n',
  "bare-import-call": 'import("../dist/index.js").then((m) => console.log(m.x));\n',
  require: 'const { x } = require("../dist/index.js");\nconsole.log(x);\n',
  "side-effect-import": 'import "../dist/index.js";\n',
  "single-quoted-await-import": "const m = await import('../dist/index.js');\nconsole.log(m);\n",
  "new-URL": 'const u = new URL("../dist/index.js", import.meta.url);\nconsole.log(u);\n',
};
const SRC_ONLY = 'import { x } from "../src/index.js";\nconsole.log(x);\n';

let caseNo = 0;
/**
 * Build a fixture tree. `packages` is { dirName: { name, files: { relPath: text }, scripts? } };
 * `turbo` is the literal text of turbo.json, or null to leave it absent.
 */
function buildTree({ packages, turbo, noPackagesDir = false }) {
  caseNo += 1;
  const root = join(tmp, `case-${String(caseNo).padStart(2, "0")}`);
  const pkgs = join(root, "packages");
  mkdirSync(root, { recursive: true });
  if (!noPackagesDir) mkdirSync(pkgs, { recursive: true });
  for (const [dirName, p] of Object.entries(packages ?? {})) {
    const dir = join(pkgs, dirName);
    mkdirSync(dir, { recursive: true });
    if (p.name) writeFileSync(join(dir, "package.json"), pkgJson(p.name, p.scripts), "utf8");
    for (const [rel, text] of Object.entries(p.files ?? {})) {
      const full = join(dir, rel);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, text, "utf8");
    }
  }
  const turboPath = join(root, "turbo.json");
  if (turbo !== null) writeFileSync(turboPath, turbo, "utf8");
  return { root, pkgs, turboPath };
}

const alphaWith = (form, file = "src/a.test.mjs") => ({
  alpha: { name: ALPHA, files: { [file]: FORMS[form] } },
});
const betaSrcOnly = { beta: { name: BETA, files: { "src/b.test.mjs": SRC_ONLY } } };

// ---- the cases ---------------------------------------------------------------------------------
const results = [];
const wrong = [];

/**
 * One case. `landed(tree)` reads the fixture back from disk and returns true, or a string saying
 * what is missing - a plant that did not land is indistinguishable from a guard that held.
 * `want` is { status, failure?: { package, kind, property }, references?, noFailures? }.
 */
function prove(label, treeSpec, landed, want) {
  const tree = treeSpec.real ? { turboPath: REAL_TURBO, pkgs: REAL_PACKAGES } : buildTree(treeSpec);
  const didLand = landed ? landed(tree) : true;
  const reasons = [];
  if (didLand !== true)
    reasons.push(`THE PLANT DID NOT LAND (${didLand}) - the result proves nothing`);

  const { status, report } = runCheck(tree.turboPath, tree.pkgs);
  if (status !== want.status) reasons.push(`expected exit ${want.status}, got ${status}`);
  if (report === null) reasons.push("the check wrote no parseable JSON report");
  else {
    if (report.exit_code !== status)
      reasons.push(`the JSON says exit_code ${report.exit_code} and the process exited ${status}`);
    const wantPass = want.status === 0;
    if (report.pass !== wantPass) reasons.push(`expected pass=${wantPass}, got ${report.pass}`);
    const wantRan = want.status !== 2;
    if (report.ran !== wantRan) reasons.push(`expected ran=${wantRan}, got ${report.ran}`);
    if (want.status === 2 && (typeof report.why !== "string" || report.why === ""))
      reasons.push("a gate that cannot run must say why");
    if (want.references !== undefined && report.references_found !== want.references)
      reasons.push(`expected ${want.references} reference(s), found ${report.references_found}`);
    if (want.status === 0 && (report.failures ?? []).length !== 0)
      reasons.push(`green with ${report.failures.length} failure(s) listed`);
    if (want.failure) {
      const fs = report.failures ?? [];
      const hit = fs.find(
        (f) =>
          f.package === want.failure.package &&
          f.kind === want.failure.kind &&
          f.property === want.failure.property,
      );
      if (!hit)
        reasons.push(
          `reddened for the wrong reason: wanted ${want.failure.package}:${want.failure.kind}:` +
            `${want.failure.property}, saw ${JSON.stringify(fs.map((f) => `${f.package}:${f.kind}:${f.property}`))}`,
        );
      if (want.onlyFailure && fs.length !== 1)
        reasons.push(`expected exactly one failure, saw ${fs.length}`);
    }
  }
  const ok = reasons.length === 0;
  const verdict = want.status === 0 ? "passed" : want.status === 1 ? "reddened" : "refused";
  results.push({
    case: label,
    expected_exit: want.status,
    exit: status,
    json_exit_code: report?.exit_code ?? null,
    json_pass: report?.pass ?? null,
    references_found: report?.references_found ?? null,
    failures: (report?.failures ?? []).map((f) => `${f.package}:${f.kind}:${f.property}`),
    plant_landed: didLand === true,
    ok,
    reasons,
  });
  if (!ok) wrong.push(label);
  process.stderr.write(
    `  ${ok ? "ok  " : "FAIL"} ${ok ? verdict : "WRONG VERDICT"} (exit ${status}) - ${label}` +
      `${ok ? "" : "\n         " + reasons.join("\n         ")}\n`,
  );
  return report;
}

/** Read-back assertions. */
const fileHas = (path, needle) =>
  existsSync(path) && readFileSync(path, "utf8").includes(needle)
    ? true
    : `${path} lacks ${needle}`;
const turboTask = (tree, task) => JSON.parse(readFileSync(tree.turboPath, "utf8")).tasks[task];
const all = (...checks) => checks.find((c) => c !== true) ?? true;
const alphaTest = (tree, file = "src/a.test.mjs") => join(tree.pkgs, "alpha", file);

process.stderr.write(`${NAME}: the cases\n`);

// 0. The real tree must be green, or every plant below is measured against a red baseline.
const realReport = prove(
  "the real tree as it stands (real turbo.json, real packages/)",
  { real: true },
  null,
  {
    status: 0,
  },
);

// 1. No #test entry at all.
prove(
  "a package tests its own dist (static `from`) and turbo.json has NO #test entry",
  { packages: { ...alphaWith("static-from"), ...betaSrcOnly }, turbo: turboWith({}) },
  (t) =>
    all(
      fileHas(alphaTest(t), 'from "../dist/index.js"'),
      turboTask(t, `${ALPHA}#test`) === undefined ? true : "the #test entry is present",
    ),
  {
    status: 1,
    failure: { package: ALPHA, kind: "undeclared", property: "entry" },
    onlyFailure: true,
  },
);

// 2. An entry that builds the dependencies and not the package.
prove(
  'the same, with an entry whose dependsOn is only ["^build"]',
  {
    packages: { ...alphaWith("static-from"), ...betaSrcOnly },
    turbo: turboWith({ [`${ALPHA}#test`]: { dependsOn: ["^build"], cache: false } }),
  },
  (t) =>
    all(
      fileHas(alphaTest(t), 'from "../dist/index.js"'),
      JSON.stringify(turboTask(t, `${ALPHA}#test`)?.dependsOn) === '["^build"]'
        ? true
        : 'dependsOn is not ["^build"]',
    ),
  {
    status: 1,
    failure: { package: ALPHA, kind: "own-build-not-declared", property: "dependsOn" },
    onlyFailure: true,
  },
);

// 3. Built, but cached.
prove(
  'the same, with dependsOn ["build"] but "cache": true',
  {
    packages: { ...alphaWith("static-from"), ...betaSrcOnly },
    turbo: turboWith({ [`${ALPHA}#test`]: { dependsOn: ["build"], cache: true } }),
  },
  (t) => (turboTask(t, `${ALPHA}#test`)?.cache === true ? true : "cache is not true"),
  { status: 1, failure: { package: ALPHA, kind: "cached", property: "cache" }, onlyFailure: true },
);

// 4. Built, with cache omitted - turbo's default is cached.
prove(
  'the same, with dependsOn ["build"] and "cache" ABSENT (turbo\'s default is cached)',
  {
    packages: { ...alphaWith("static-from"), ...betaSrcOnly },
    turbo: turboWith({ [`${ALPHA}#test`]: { dependsOn: ["build"] } }),
  },
  (t) => {
    const task = turboTask(t, `${ALPHA}#test`);
    return task && !("cache" in task) ? true : "cache is present";
  },
  { status: 1, failure: { package: ALPHA, kind: "cached", property: "cache" }, onlyFailure: true },
);

// 5. A correct tree - and its turbo.json carries // comments, like the real one.
prove(
  "a CORRECT tree: the dist-testing package declared, the other not, turbo.json with // comments",
  {
    packages: { ...alphaWith("await-import"), ...betaSrcOnly },
    turbo:
      "{\r\n  // a whole-line comment, as the real turbo.json carries\r\n" +
      turboWith({ [`${ALPHA}#test`]: CORRECT }).slice(1),
  },
  (t) =>
    all(
      fileHas(t.turboPath, "// a whole-line comment"),
      fileHas(alphaTest(t), 'await import("../dist/index.js")'),
    ),
  { status: 0, references: 1 },
);

// 6. A test that never touches dist needs nothing.
prove(
  "no package tests its own dist (a test importing ../src) and nothing is declared",
  { packages: { ...betaSrcOnly }, turbo: turboWith({}) },
  (t) => fileHas(join(t.pkgs, "beta", "src/b.test.mjs"), 'from "../src/index.js"'),
  { status: 0, references: 0 },
);

// 7. The opposite direction: a declaration that answers nothing.
prove(
  "a STALE #test entry: declared for a package that has no dist test",
  {
    packages: { ...alphaWith("await-import"), ...betaSrcOnly },
    turbo: turboWith({ [`${ALPHA}#test`]: CORRECT, [`${BETA}#test`]: CORRECT }),
  },
  (t) =>
    all(
      turboTask(t, `${BETA}#test`) !== undefined ? true : "the stale entry is absent",
      fileHas(join(t.pkgs, "beta", "src/b.test.mjs"), "../src/index.js"),
    ),
  {
    status: 1,
    failure: { package: BETA, kind: "stale-declaration", property: "entry" },
    onlyFailure: true,
  },
);

// 8-10. The gate cannot run. 2 - never 0, never 1.
prove(
  "the guard cannot run: turbo.json is unparseable",
  {
    packages: { ...alphaWith("await-import") },
    turbo: '{ "tasks": { "test": { "cache": false }, ',
  },
  (t) => {
    try {
      JSON.parse(readFileSync(t.turboPath, "utf8"));
      return "the planted turbo.json parses";
    } catch {
      return true;
    }
  },
  { status: 2 },
);
prove(
  "the guard cannot run: turbo.json is missing",
  { packages: { ...alphaWith("await-import") }, turbo: null },
  (t) => (existsSync(t.turboPath) ? "turbo.json exists" : true),
  { status: 2 },
);
prove(
  "the guard cannot run: packages/ is missing",
  { packages: {}, turbo: turboWith({}), noPackagesDir: true },
  (t) => (existsSync(t.pkgs) ? "packages/ exists" : true),
  { status: 2 },
);
prove(
  "the guard cannot run: packages/ holds no package at all",
  {
    packages: { empty: { files: { "src/x.test.mjs": FORMS["await-import"] } } },
    turbo: turboWith({}),
  },
  (t) => (existsSync(join(t.pkgs, "empty", "package.json")) ? "a package.json exists" : true),
  { status: 2 },
);

// 11. THE DYNAMIC-IMPORT BLINDNESS CANNOT COME BACK.
prove(
  'DYNAMIC-IMPORT BLINDNESS: the only dist reference is `await import("../dist/index.js")`, undeclared',
  { packages: { ...alphaWith("await-import"), ...betaSrcOnly }, turbo: turboWith({}) },
  (t) => {
    const text = readFileSync(alphaTest(t), "utf8");
    // The pattern that was written here twice. It must find NOTHING in this file, or this case
    // would pass for a check written the old way and prove nothing about the new one.
    const oldPattern = /(\bfrom\s*["']|\brequire\s*\()/;
    return all(
      text.includes('await import("../dist/index.js")') ? true : "the await import is absent",
      oldPattern.test(text) ? "the file also contains a from/require( reference" : true,
    );
  },
  {
    status: 1,
    references: 1,
    failure: { package: ALPHA, kind: "undeclared", property: "entry" },
    onlyFailure: true,
  },
);

// 12+. Every other way of writing the reference, each undeclared, each must redden.
for (const form of Object.keys(FORMS).filter((f) => f !== "await-import" && f !== "static-from")) {
  prove(
    `the reference written as ${form}, undeclared`,
    { packages: { ...alphaWith(form), ...betaSrcOnly }, turbo: turboWith({}) },
    (t) => fileHas(alphaTest(t), "/dist/index.js"),
    {
      status: 1,
      references: 1,
      failure: { package: ALPHA, kind: "undeclared", property: "entry" },
      onlyFailure: true,
    },
  );
}

// A test file that is one only by its directory.
prove(
  "the reference sits in __tests__/helper.mjs (a test by directory, not by name), undeclared",
  {
    packages: {
      alpha: {
        name: ALPHA,
        files: { "__tests__/helper.mjs": 'await import("../dist/index.js");\n' },
      },
    },
    turbo: turboWith({}),
  },
  (t) => fileHas(alphaTest(t, "__tests__/helper.mjs"), 'await import("../dist/index.js")'),
  {
    status: 1,
    references: 1,
    failure: { package: ALPHA, kind: "undeclared", property: "entry" },
    onlyFailure: true,
  },
);

// ---- nothing in the real tree moved ------------------------------------------------------------
const after = snapshot();
const moved = [];
for (const [f, h] of before) if (after.get(f) !== h) moved.push(f);
for (const f of after.keys()) if (!before.has(f)) moved.push(f);
const untouched = moved.length === 0;
process.stderr.write(
  `  ${untouched ? "ok  " : "FAIL"} ${before.size} real file(s) (turbo.json and packages/) byte-identical before and after` +
    `${untouched ? "" : ": MOVED " + moved.join(", ")}\n`,
);

const pass = wrong.length === 0 && untouched;
process.stdout.write(
  JSON.stringify(
    {
      prover: "no-dist-tests-undeclared",
      pass,
      ran: true,
      exit_code: pass ? 0 : 1,
      cases: results.length,
      cases_wrong: wrong,
      real_tree: {
        references_found: realReport?.references_found ?? null,
        packages_testing_own_dist: realReport?.packages_testing_own_dist ?? null,
      },
      real_files_hashed: before.size,
      real_files_moved: moved,
      results,
    },
    null,
    2,
  ) + "\n",
);
process.stderr.write(
  `${NAME}: ${pass ? "PASS" : "FAIL"} - ${results.length - wrong.length}/${results.length} cases gave the verdict they were supposed to, ` +
    `${untouched ? "no byte of the real tree moved" : moved.length + " real file(s) MOVED"}\n`,
);
process.exit(pass ? 0 : 1);
