#!/usr/bin/env node
// A package testing its own `dist` without declaring its build reddens.
//
// The owner's ruling this gate exists for: "'Three turbo entries are a list somebody has to
// remember' is not a list - it is a guard waiting to be written."
//
// The base `test` task in turbo.json depends on `^build`: the build of a package's DEPENDENCIES,
// never its own. A package whose test imports its own dist/ therefore needs a package-scoped
// override, `"<pkgName>#test": { "dependsOn": ["build"], "cache": false }`, or its test runs
// against a dist/ that was never built (CI: Cannot find module ".../packages/types/dist/index.js")
// or, worse, against a stale one left on disk. Nothing made anybody add that entry for the next
// package. This does.
//
// WHAT IT DOES
//   1. DERIVES the set from the files - it carries no list of packages. It walks packages/*, reads
//      every test file (*.test.* / *.spec.*, and code files under a __tests__, test or tests
//      directory) and finds every reference that resolves into that same package's own dist/.
//   2. Reads turbo.json, comments stripped by the SAME rule check-no-cached-gates.mjs uses
//      (whole-line // comments only), and for each package from step 1 requires a task
//      "<pkgName>#test" whose dependsOn contains "build" - its OWN build, `^build` does not count -
//      and whose cache is exactly false.
//   3. THE OPPOSITE DIRECTION: a "<pkgName>#test" override for a package under packages/ that does
//      NOT test its own dist is a stale declaration, and it is a FAILURE, not a warning. A
//      declaration that answers nothing is the same shape as the stale-declaration rule the web
//      diff guard enforces; a warning is a line nobody reads, and a stale entry left standing makes
//      the next reader believe the package tests its dist when it does not - and makes that
//      package's test wait on a build it does not need.
//
// HOW A REFERENCE IS FOUND - and why it is not an import pattern
//   The three real references are DYNAMIC: `await import("../dist/index.js")`. A pattern that
//   requires `from` or `require(` returns ZERO matches on this repository, and that mistake was
//   made here twice. So this does not match import syntax at all. It takes EVERY string literal in
//   a test file and resolves it as a path against the file's own directory; if it lands inside the
//   package's dist/, it is a reference. `await import(...)`, `import(...)`, `from "..."`,
//   `require(...)`, a bare `import "..."`, `require.resolve(...)` and `new URL("../dist/x",
//   import.meta.url)` are all the same thing to it. The syntax around the literal is recorded as
//   `kind` for the reader and decides nothing.
//   Also counted: a literal that names the package itself (`@sukaan/types`, when its package.json
//   entry points are in dist/), and a `test` script that runs a path under dist/.
//   Stated limits: a dist path assembled from pieces (`join(here, "..", "dist")`) is not seen; a
//   literal inside a comment IS seen, which errs toward demanding a declaration. Only the root
//   turbo.json is read: a declaration made in a package's own turbo.json is not accepted.
//
// VERDICT
//   Exit 0 = every package that tests its own dist declares its own build, uncached, and no
//            "<pkg>#test" override is stale.
//   Exit 1 = at least one package is undeclared, wrongly declared, or staly declared. Each failure
//            names the package and the property at fault.
//   Exit 2 = the gate COULD NOT RUN: turbo.json unreadable or unparseable after comment-stripping,
//            packages/ missing, no package found at all. Never 0, and never 1 - 1 means "a package
//            is undeclared" and a gate that could not look has not found that.
//
// The verdict goes to the exit code AND to a JSON report on stdout; the human lines go to stderr,
// so no verdict ever has to be read out of prose. The two agree by construction: the report
// carries `exit_code`, and the process exits with that same value - 0 iff pass:true, 1 iff
// ran:true and pass:false, 2 iff ran:false. `--json` is accepted and changes nothing; the JSON is
// always written.
//
// Inputs can be pointed elsewhere for the prover: TURBO_JSON, PACKAGES_DIR.
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { resolve, dirname, join, relative, isAbsolute, basename, sep } from "node:path";
import { fileURLToPath } from "node:url";

const GATE = "no-dist-tests-undeclared";
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const TURBO = process.env.TURBO_JSON ?? resolve(ROOT, "turbo.json");
const PACKAGES = process.env.PACKAGES_DIR ?? resolve(ROOT, "packages");

/** Whole-line // comments only - the exact rule check-no-cached-gates.mjs applies. */
const stripJsonc = (text) => text.replace(/^\s*\/\/.*$/gm, "");

function cannotRun(why) {
  process.stdout.write(
    JSON.stringify({ gate: GATE, pass: false, ran: false, exit_code: 2, why }, null, 2) + "\n",
  );
  process.stderr.write(`${GATE}: CANNOT RUN - ${why}\n`);
  process.exit(2);
}

// ---- the inputs --------------------------------------------------------------------------------
let turbo;
try {
  turbo = JSON.parse(stripJsonc(readFileSync(TURBO, "utf8")));
} catch (e) {
  cannotRun(`cannot read ${TURBO}: ${e.message}`);
}
const tasks = turbo?.tasks;
if (!tasks || typeof tasks !== "object" || Array.isArray(tasks))
  cannotRun(`${TURBO} has no "tasks" object (Turborepo 2 shape)`);

let packageDirs;
try {
  if (!statSync(PACKAGES).isDirectory()) throw new Error("not a directory");
  packageDirs = readdirSync(PACKAGES, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => join(PACKAGES, d.name))
    .sort();
} catch (e) {
  cannotRun(`cannot read the packages directory ${PACKAGES}: ${e.message}`);
}

// ---- the sweep ---------------------------------------------------------------------------------
const SKIP_DIRS = new Set(["node_modules", "dist", ".turbo", ".next", ".git", "coverage"]);
const TEST_DIRS = new Set(["__tests__", "test", "tests"]);
const CODE_FILE = /\.[cm]?[jt]sx?$/i;
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/i;

/** Every test file in a package: *.test.* / *.spec.*, or a code file under a test directory. */
function testFilesOf(pkgDir) {
  const found = [];
  const walk = (dir, underTestDir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walk(full, underTestDir || TEST_DIRS.has(entry.name));
      } else if (entry.isFile()) {
        if (TEST_FILE.test(entry.name) || (underTestDir && CODE_FILE.test(entry.name)))
          found.push(full);
      }
    }
  };
  walk(pkgDir, false);
  return found.sort();
}

const inside = (parent, child) => {
  const rel = relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
};

/** The syntax around a literal. For the reader only - it decides nothing. */
function kindOf(before) {
  if (/\bawait\s+import\s*\(\s*$/.test(before)) return "await-import";
  if (/\bimport\s*\(\s*$/.test(before)) return "dynamic-import";
  if (/\brequire(\s*\.\s*resolve)?\s*\(\s*$/.test(before)) return "require";
  if (/\bfrom\s*$/.test(before)) return "static-from";
  if (/\bimport\s*$/.test(before)) return "side-effect-import";
  return "path-string";
}

const STRING_LITERAL = /(["'`])((?:\\.|(?!\1)[^\\\r\n])*)\1/g;
const SCRIPT_RUNS_DIST = /(^|[\s"'=/\\])dist([/\\]|\s|$)/;
const ENTRY_IN_DIST = /(^|[./\\"])dist[/\\]/;

const packages = [];
const references = [];
let testFilesRead = 0;

for (const dir of packageDirs) {
  const manifestPath = join(dir, "package.json");
  if (!existsSync(manifestPath)) continue; // a directory that is not a package
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch (e) {
    cannotRun(`cannot read ${manifestPath}: ${e.message}`);
  }
  const name = manifest?.name;
  if (typeof name !== "string" || name === "") cannotRun(`${manifestPath} has no "name"`);
  if (packages.some((p) => p.name === name))
    cannotRun(`two packages under ${PACKAGES} are both named ${name}`);

  const distDir = join(dir, "dist");
  const entryPointsInDist = ENTRY_IN_DIST.test(
    JSON.stringify([manifest.main ?? null, manifest.module ?? null, manifest.exports ?? null]),
  );
  const pkg = {
    name,
    dir: relative(PACKAGES, dir) || basename(dir),
    has_build_script: typeof manifest?.scripts?.build === "string",
    test_files: 0,
    references: 0,
  };
  packages.push(pkg);

  const add = (file, line, kind, specifier) => {
    pkg.references += 1;
    references.push({ package: name, file: file.split(sep).join("/"), line, kind, specifier });
  };

  let files;
  try {
    files = testFilesOf(dir);
  } catch (e) {
    cannotRun(`cannot walk ${dir}: ${e.message}`);
  }
  for (const file of files) {
    let text;
    try {
      text = readFileSync(file, "utf8");
    } catch (e) {
      cannotRun(`cannot read ${file}: ${e.message}`);
    }
    testFilesRead += 1;
    pkg.test_files += 1;
    const shown = join("packages", relative(PACKAGES, file));
    for (const m of text.matchAll(STRING_LITERAL)) {
      const spec = m[2];
      if (spec === "") continue;
      let hit = false;
      let viaName = false;
      if (spec.startsWith(".")) {
        hit = inside(distDir, resolve(dirname(file), spec));
      } else if (spec === name || spec.startsWith(name + "/")) {
        const sub = spec.slice(name.length + 1);
        hit = sub === "dist" || sub.startsWith("dist/") || (sub === "" && entryPointsInDist);
        viaName = hit;
      }
      if (!hit) continue;
      const lineStart = text.lastIndexOf("\n", m.index) + 1;
      const line = text.slice(0, m.index).split("\n").length;
      const kind = kindOf(text.slice(lineStart, m.index)) + (viaName ? " (own package name)" : "");
      add(shown, line, kind, spec);
    }
  }

  const testScript = manifest?.scripts?.test;
  if (typeof testScript === "string" && SCRIPT_RUNS_DIST.test(testScript))
    add(join("packages", relative(PACKAGES, manifestPath)), null, "test-script", testScript);
}

if (packages.length === 0)
  cannotRun(`no package (a directory with a package.json) found under ${PACKAGES}`);

// ---- the judgement -----------------------------------------------------------------------------
const failures = [];
const testing = packages.filter((p) => p.references > 0);
const testingNames = new Set(testing.map((p) => p.name));
const packageNames = new Set(packages.map((p) => p.name));

for (const p of testing) {
  const task = `${p.name}#test`;
  const where = references
    .filter((r) => r.package === p.name)
    .map((r) => (r.line ? `${r.file}:${r.line}` : r.file))
    .join(", ");
  const t = tasks[task];
  if (t === undefined || t === null || typeof t !== "object") {
    failures.push({
      package: p.name,
      task,
      kind: "undeclared",
      property: "entry",
      fault:
        `${p.name} tests its own dist (${where}) but turbo.json has no "${task}" task. ` +
        `Add "${task}": { "dependsOn": ["build"], "cache": false }.`,
    });
    continue;
  }
  const deps = Array.isArray(t.dependsOn) ? t.dependsOn : [];
  if (!deps.includes("build") && !deps.includes(`${p.name}#build`)) {
    failures.push({
      package: p.name,
      task,
      kind: "own-build-not-declared",
      property: "dependsOn",
      fault:
        `${p.name} tests its own dist (${where}) but "${task}".dependsOn is ` +
        `${JSON.stringify(t.dependsOn)}; it must contain "build" - the package's OWN build. ` +
        `"^build" is its dependencies' build and does not build ${p.name}.`,
    });
  }
  if (t.cache !== false) {
    failures.push({
      package: p.name,
      task,
      kind: "cached",
      property: "cache",
      fault:
        `"${task}" must carry "cache": false; found ${JSON.stringify(t.cache)}. A scoped task ` +
        `inherits nothing from the base "test" task, so without it this test verdict is cacheable.`,
    });
  }
  if (!p.has_build_script) {
    failures.push({
      package: p.name,
      task,
      kind: "no-build-script",
      property: "scripts.build",
      fault: `${p.name} tests its own dist (${where}) but has no "build" script to produce it.`,
    });
  }
}

// The opposite direction: a declaration that answers nothing.
const scopedTestOverrides = [];
const outOfScopeOverrides = [];
for (const task of Object.keys(tasks)) {
  const at = task.lastIndexOf("#");
  if (at <= 0 || task.slice(at + 1) !== "test") continue;
  const owner = task.slice(0, at);
  if (!packageNames.has(owner)) {
    outOfScopeOverrides.push(task); // not a package under packages/ - not this gate's question
    continue;
  }
  scopedTestOverrides.push(task);
  if (!testingNames.has(owner)) {
    failures.push({
      package: owner,
      task,
      kind: "stale-declaration",
      property: "entry",
      fault:
        `turbo.json declares "${task}" but no test file of ${owner} references its own dist. ` +
        `The entry answers nothing: remove it, or the test it was written for has gone.`,
    });
  }
}

const pass = failures.length === 0;
const exitCode = pass ? 0 : 1;
process.stdout.write(
  JSON.stringify(
    {
      gate: GATE,
      pass,
      ran: true,
      exit_code: exitCode,
      turbo_json: TURBO,
      packages_dir: PACKAGES,
      packages_found: packages.length,
      test_files_read: testFilesRead,
      references_found: references.length,
      packages_testing_own_dist: testing.map((p) => p.name),
      scoped_test_overrides: scopedTestOverrides,
      out_of_scope_test_overrides: outOfScopeOverrides,
      packages,
      references,
      failures,
    },
    null,
    2,
  ) + "\n",
);
for (const r of references)
  process.stderr.write(
    `${GATE}: reference - ${r.package}: ${r.file}${r.line ? ":" + r.line : ""} [${r.kind}] ${r.specifier}\n`,
  );
for (const f of failures)
  process.stderr.write(`${GATE}: ${f.package}: ${f.property}: ${f.fault}\n`);
process.stderr.write(
  `${GATE}: ${pass ? "PASS" : "FAIL"} - ${packages.length} package(s), ${testFilesRead} test file(s) read, ` +
    `${references.length} reference(s) into a package's own dist in ${testing.length} package(s) ` +
    `[${testing.map((p) => p.name).join(", ")}], ${scopedTestOverrides.length} scoped #test override(s), ` +
    `${failures.length} failure(s)\n`,
);
process.exit(exitCode);
