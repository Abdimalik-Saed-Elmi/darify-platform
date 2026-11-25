#!/usr/bin/env node
// THE PROVER FOR scripts/check-no-skipped-gates.mjs.
//
// THE CLAIM, in one sentence, because the plant has to be on the side of it:
//
//   "No gate task is green because it ran nothing: every application really executes every gate
//    task, or is exempt with a written reason - AND a task that runs has to touch at least one of
//    the files it is a gate over."
//
// So each plant creates a task that would be green while running nothing, and the check must redden.
// A plant that broke a script outright would prove the opposite sentence - that the gate notices a
// FAILING task - which was never in doubt and is not what this gate is for.
//
// The third plant is the N+1th: a NEW application, with no scripts at all. The check derives its
// list of applications from pnpm-workspace.yaml and apps/*, so if the list were really hand-written
// this plant would walk straight past it and the gate would stay green. That is the difference
// between "the four combinations I remembered" and "every application".
//
// THE FOURTH IS THE ONE THE SECOND HALF OF THE CLAIM EXISTS FOR, and it is the fault itself, not a
// likeness of it: `frontend#lint` was `next lint`, Next.js 16 had removed the subcommand, and the
// task ended at once having linted nothing - while this gate, which then only read turbo's plan,
// counted it as "really executes". The fixture application's lint script is literally `next lint`,
// against a stub `next` that prints a usage line and exits 0. Every one of the first three cases
// passes that fixture; only the rule that asks what the task READ can redden it.
//
// Beside it, on the side of the claim, because a rule that only ever says "no" is not a rule:
//   - a wrapper script that returns on its first line (the task's own entry script is not evidence);
//   - the same fixture with a lint task that really reads its files -> must be GREEN;
//   - a lint task the rule cannot watch at all (no Node process in it) -> must be exit 2, and must
//     NOT be reported as a task that checked nothing. "It read nothing" and "I could not tell" are
//     different answers, and this case is what keeps them apart.
//
//   node scripts/prove-no-skipped-gates.mjs
//
// Exit 0 = every plant was caught, for the right reason, and every file was put back.
// Exit 1 = one was not. 2 = the prover could not run.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { resolve, dirname, delimiter } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const CHECK = resolve(HERE, "check-no-skipped-gates.mjs");
const GATES = resolve(HERE, "gate-tasks.json");
const API_PKG = resolve(ROOT, "apps", "api", "package.json");
const PLANT_APP = resolve(ROOT, "apps", "__plant_app__");

const die = (why) => {
  console.error(`PROVER CANNOT RUN: ${why}`);
  process.exit(2);
};
for (const f of [CHECK, GATES, API_PKG]) if (!existsSync(f)) die(`missing ${f}`);
if (existsSync(PLANT_APP)) die(`${PLANT_APP} already exists; refusing to overwrite it`);

/** Run the check and return { code, report }. The verdict is the exit code plus the JSON. */
function runCheck() {
  let out = "";
  let code = 0;
  try {
    out = execFileSync(process.execPath, [CHECK], {
      cwd: ROOT,
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (e) {
    code = typeof e.status === "number" ? e.status : 2;
    out = e.stdout ?? "";
  }
  let report = null;
  const at = out.indexOf("{");
  if (at >= 0) {
    try {
      report = JSON.parse(out.slice(at));
    } catch {
      report = "unparseable";
    }
  }
  return { code, report };
}

const before = { gates: readFileSync(GATES, "utf8"), api: readFileSync(API_PKG, "utf8") };
const restore = () => {
  writeFileSync(GATES, before.gates, "utf8");
  writeFileSync(API_PKG, before.api, "utf8");
  rmSync(PLANT_APP, { recursive: true, force: true });
};
process.on("exit", restore);
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    restore();
    process.exit(2);
  });
}

const failures = [];
const cases = []; // every case, in order, with its verdict: the list printed at the end
let ran = 0;
const ok = (name, line) => {
  cases.push({ name, verdict: "ok" });
  console.log(`  ok   ${line}`);
};
const fail = (name, why) => {
  cases.push({ name, verdict: "FAIL" });
  failures.push(`${name}: ${why}`);
  console.log(`  FAIL ${name}`);
};

/** The exit code and the JSON must say the same thing, or neither can be trusted. */
function disagreement(code, report) {
  const want = { 0: "pass", 1: "fail", 2: "could-not-tell" }[code];
  if (!report || report === "unparseable") return `exit ${code} with no parseable JSON report`;
  if (report.verdict !== want) return `exit ${code} but the JSON says verdict="${report.verdict}"`;
  if (report.pass !== (code === 0)) return `exit ${code} but the JSON says pass=${report.pass}`;
  return null;
}

// ---- the baseline: green, or every plant below is measuring a tree that was already red
ran += 1;
{
  const name = "baseline: the tree is green before any plant";
  const { code, report } = runCheck();
  if (code !== 0 || report?.pass !== true) {
    fail(
      name,
      `expected green before any plant, got exit ${code} / pass=${report?.pass}. ` +
        "Every plant below would then be measuring a tree that was already red.",
    );
  } else {
    ok(
      name,
      `baseline green: ${report.checked.length} app task(s) really execute, and ` +
        `${report.evidenceRule?.checkedSomething} of ${report.evidenceRule?.population} live gate ` +
        `task(s) touched a source file`,
    );
  }
}

/** Plant, assert it landed, run the check, require the named kind, restore. */
function plant(label, apply, assertLanded, wantKind, wantPackage, wantTask) {
  ran += 1;
  apply();
  const landed = assertLanded();
  if (landed !== true) {
    fail(label, `THE PLANT DID NOT LAND (${landed}) - the result proves nothing`);
    restore();
    return;
  }
  const { code, report } = runCheck();
  restore();
  if (code === 0) {
    fail(label, "the check exited 0 - it cannot see a task that runs nothing");
    return;
  }
  if (code !== 1) {
    fail(label, `expected exit 1 (a violation), got ${code}`);
    return;
  }
  const problems = report?.problems ?? [];
  const hit = problems.find(
    (p) =>
      (!wantKind || p.kind === wantKind) &&
      (!wantPackage || p.package === wantPackage) &&
      (!wantTask || p.task === wantTask),
  );
  if (!hit) {
    const seen = problems.map((p) => `${p.package}#${p.task}:${p.kind}`);
    fail(
      label,
      `reddened for the wrong reason - problems=${JSON.stringify(seen)}, wanted ` +
        `${wantPackage ?? "*"}#${wantTask ?? "*"}:${wantKind ?? "*"}`,
    );
    return;
  }
  ok(label, `caught: ${label}`);
}

// ---- 1. the original bug, reproduced: the script the task needs is gone
plant(
  "apps/api loses its type-check script (the 25 Nov bug itself)",
  () => {
    const d = JSON.parse(readFileSync(API_PKG, "utf8"));
    delete d.scripts["type-check"];
    writeFileSync(API_PKG, JSON.stringify(d, null, 2) + "\n", "utf8");
  },
  () => {
    const d = JSON.parse(readFileSync(API_PKG, "utf8"));
    return d.scripts["type-check"] === undefined ? true : "type-check is still declared";
  },
  "silently-skipped",
  "skyproperty-backend",
  "type-check",
);

// ---- 2. an exemption with no reason behind it
plant(
  "the lint exemption is kept but its reason is emptied",
  () => {
    const d = JSON.parse(readFileSync(GATES, "utf8"));
    d.exemptApps.lint["skyproperty-backend"] = "because";
    writeFileSync(GATES, JSON.stringify(d, null, 2) + "\n", "utf8");
  },
  () => {
    const d = JSON.parse(readFileSync(GATES, "utf8"));
    return d.exemptApps.lint["skyproperty-backend"] === "because"
      ? true
      : "the reason was not replaced";
  },
  "exemption-without-a-reason",
  "skyproperty-backend",
  "lint",
);

// ---- 3. THE N+1th: a new application that nobody added to any list
plant(
  "a NEW application appears under apps/ with no scripts at all",
  () => {
    mkdirSync(PLANT_APP, { recursive: true });
    writeFileSync(
      resolve(PLANT_APP, "package.json"),
      JSON.stringify(
        { name: "plant-app", version: "0.0.0", private: true, scripts: {} },
        null,
        2,
      ) + "\n",
      "utf8",
    );
  },
  () => {
    const p = resolve(PLANT_APP, "package.json");
    if (!existsSync(p)) return "the planted app was not written";
    return JSON.parse(readFileSync(p, "utf8")).name === "plant-app" ? true : "wrong name on disk";
  },
  // Any kind will do here, so long as the planted app is NAMED. Whether it shows up as
  // `silently-skipped` or `not-in-plan` depends on whether turbo has re-resolved the workspace, and
  // both are correct answers: an application turbo has never heard of is not one whose tasks run.
  // What must not happen is silence.
  undefined,
  "plant-app",
  undefined,
);

/*
 * THE FIXTURE APPLICATION FOR THE EVIDENCE RULE.
 *
 * A whole application, with all four gate scripts, so that rules 1 and 2 have nothing to say about
 * it and whatever the check reports is the evidence rule's own work. It has two source files, a
 * `check.mjs` that really reads them, a `dead-wrapper.mjs` that returns on its first line, and a
 * stub `next` in node_modules/.bin - which .gitignore excludes, so the stub is a tool and not a
 * source file, exactly as the real `next` is.
 *
 * The stub is the fault reproduced, not described: given any arguments it prints a usage line and
 * exits 0, which is what a CLI does with a subcommand it no longer has.
 */
const REAL = "node check.mjs";
function writeFixture(scripts) {
  const bin = resolve(PLANT_APP, "node_modules", ".bin");
  mkdirSync(resolve(PLANT_APP, "src"), { recursive: true });
  mkdirSync(bin, { recursive: true });
  writeFileSync(
    resolve(PLANT_APP, "package.json"),
    JSON.stringify({ name: "plant-app", version: "0.0.0", private: true, scripts }, null, 2) + "\n",
    "utf8",
  );
  writeFileSync(resolve(PLANT_APP, "src", "a.js"), "export const a = 1;\n", "utf8");
  writeFileSync(resolve(PLANT_APP, "src", "b.js"), "export const b = 2;\n", "utf8");
  writeFileSync(
    resolve(PLANT_APP, "check.mjs"),
    [
      "// A gate task that really does check files: it reads every file under src/ and fails on none.",
      'import { readdirSync, readFileSync } from "node:fs";',
      'const files = readdirSync(new URL("./src/", import.meta.url));',
      "let bytes = 0;",
      'for (const f of files) bytes += readFileSync(new URL("./src/" + f, import.meta.url)).length;',
      "process.exit(files.length > 0 && bytes > 0 ? 0 : 1);",
      "",
    ].join("\n"),
    "utf8",
  );
  writeFileSync(
    resolve(PLANT_APP, "dead-wrapper.mjs"),
    "// A wrapper that returns before it does anything: green, and it has read nothing.\nprocess.exit(0);\n",
    "utf8",
  );
  writeFileSync(
    resolve(PLANT_APP, "node_modules", "next-stub.cjs"),
    'process.stdout.write("Usage: next [options] [command] [directory]\\n");\nprocess.exit(0);\n',
    "utf8",
  );
  writeFileSync(
    resolve(bin, "next"),
    '#!/bin/sh\nexec node "$(dirname "$0")/../next-stub.cjs" "$@"\n',
    { encoding: "utf8", mode: 0o755 },
  );
  writeFileSync(resolve(bin, "next.cmd"), '@node "%~dp0\\..\\next-stub.cjs" %*\r\n', "utf8");
}

/** Run one of the fixture's scripts the way the check does, with no probe, and return its exit code. */
function fixtureExit(command) {
  const env = { ...process.env };
  const pathKey = Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
  env[pathKey] = [resolve(PLANT_APP, "node_modules", ".bin"), env[pathKey] ?? ""].join(delimiter);
  return spawnSync(command, { cwd: PLANT_APP, env, shell: true, stdio: "ignore" }).status;
}

/** The fixture is on disk with these scripts, and each of them exits as the case needs it to. */
function fixtureLanded(scripts, mustExitZero) {
  const p = resolve(PLANT_APP, "package.json");
  if (!existsSync(p)) return "the fixture application was not written";
  const d = JSON.parse(readFileSync(p, "utf8"));
  for (const [k, v] of Object.entries(scripts))
    if (d.scripts?.[k] !== v) return `scripts.${k} is ${JSON.stringify(d.scripts?.[k])} on disk`;
  for (const f of ["src/a.js", "src/b.js", "check.mjs", "dead-wrapper.mjs"])
    if (!existsSync(resolve(PLANT_APP, f))) return `${f} was not written`;
  for (const command of mustExitZero) {
    const status = fixtureExit(command);
    if (status !== 0) return `\`${command}\` exits ${status} in the fixture, not 0`;
  }
  return true;
}

const evidenceProblems = (report) =>
  (report?.problems ?? [])
    .filter((p) => p.package === "plant-app")
    .map((p) => `${p.task}:${p.kind}`);

// ---- 4 and 5. THE PLANT THE OWNER NAMED: `next lint`, green in an instant, having linted nothing
ran += 1;
{
  const nextLint = "frontend#lint's own fault: a lint script of `next lint` that exits 0 at once";
  const wrapper = "a wrapper script that returns on its first line is not evidence of itself";
  const scripts = {
    lint: "next lint",
    "type-check": "node dead-wrapper.mjs",
    test: REAL,
    build: REAL,
  };
  writeFixture(scripts);
  // Both dead scripts must really exit 0 here: a plant that fails outright proves the other sentence.
  const landed = fixtureLanded(scripts, ["next lint", "node dead-wrapper.mjs", REAL]);
  if (landed !== true) {
    fail(nextLint, `THE PLANT DID NOT LAND (${landed}) - the result proves nothing`);
    fail(wrapper, `THE PLANT DID NOT LAND (${landed}) - the result proves nothing`);
    restore();
  } else {
    const { code, report } = runCheck();
    restore();
    const seen = evidenceProblems(report);
    const touched = (report?.evidence ?? []).filter((e) => e.id.startsWith("plant-app#"));
    const clash = disagreement(code, report);
    const common =
      code === 0
        ? "the check exited 0 - a task that exits 0 having read nothing still passes it"
        : code !== 1
          ? `expected exit 1 (a violation), got ${code}: ${report?.why ?? "no reason given"}`
          : clash;
    for (const [name, task] of [
      [nextLint, "lint"],
      [wrapper, "type-check"],
    ]) {
      if (common) fail(name, common);
      else if (!seen.includes(`${task}:ran-but-checked-nothing`))
        fail(
          name,
          `plant-app#${task} was not named as ran-but-checked-nothing - saw ${JSON.stringify(seen)}`,
        );
      // The two live tasks beside it must NOT be accused: a rule that reddens everything in the
      // fixture has not recognised the dead one, it has merely disliked the fixture.
      else if (seen.length !== 2)
        fail(name, `expected exactly the two dead tasks to be named, saw ${JSON.stringify(seen)}`);
      else if (
        !["plant-app#test", "plant-app#build"].every((id) => touched.some((e) => e.id === id))
      )
        fail(
          name,
          `the fixture's two live tasks were not recorded as having touched a source file`,
        );
      else ok(name, `caught: plant-app#${task} [ran-but-checked-nothing] - ${name}`);
    }
  }
}

// ---- 6. THE SAME FIXTURE, REALLY CHECKING: it must be green
ran += 1;
{
  const name = "the same application with a lint task that really reads its files is GREEN";
  const scripts = { lint: REAL, "type-check": REAL, test: REAL, build: REAL };
  writeFixture(scripts);
  const landed = fixtureLanded(scripts, [REAL]);
  if (landed !== true) {
    fail(name, `THE FIXTURE DID NOT LAND (${landed}) - the result proves nothing`);
    restore();
  } else {
    const { code, report } = runCheck();
    restore();
    const lint = (report?.evidence ?? []).find((e) => e.id === "plant-app#lint");
    const clash = disagreement(code, report);
    if (code !== 0)
      fail(
        name,
        `expected exit 0, got ${code}: problems=${JSON.stringify(evidenceProblems(report))} ` +
          `could-not-tell=${JSON.stringify((report?.couldNotTell ?? []).map((c) => c.id))}`,
      );
    else if (clash) fail(name, clash);
    else if (!lint) fail(name, "exit 0, but plant-app#lint is not in the evidence list at all");
    else if (!lint.file.startsWith("apps/__plant_app__/src/"))
      fail(name, `plant-app#lint passed on ${lint.file}, which is not one of the files it reads`);
    else ok(name, `passed: plant-app#lint touched ${lint.file} - ${name}`);
  }
}

// ---- 7. A TASK THE RULE CANNOT WATCH: exit 2, and not called a failure
ran += 1;
{
  const name = "a lint task with no Node process in it cannot be evaluated: exit 2, never 0 or 1";
  // `exit 0` is the shell's own built-in under both cmd.exe and sh: it is green, and no process
  // ever exists that the probe could have been loaded into.
  const scripts = { lint: "exit 0", "type-check": REAL, test: REAL, build: REAL };
  writeFixture(scripts);
  const landed = fixtureLanded(scripts, ["exit 0", REAL]);
  if (landed !== true) {
    fail(name, `THE FIXTURE DID NOT LAND (${landed}) - the result proves nothing`);
    restore();
  } else {
    const { code, report } = runCheck();
    restore();
    const untold = (report?.couldNotTell ?? []).map((c) => c.id);
    const clash = disagreement(code, report);
    if (code !== 2) fail(name, `expected exit 2 (could not tell), got ${code}`);
    else if (clash) fail(name, clash);
    else if (report.ran !== false) fail(name, `exit 2, but the JSON says ran=${report.ran}`);
    else if (untold.length !== 1 || untold[0] !== "plant-app#lint")
      fail(
        name,
        `expected could-not-tell to name exactly plant-app#lint, saw ${JSON.stringify(untold)}`,
      );
    else if (evidenceProblems(report).length)
      fail(
        name,
        `"could not tell" was ALSO reported as a problem: ${JSON.stringify(evidenceProblems(report))}`,
      );
    else ok(name, `refused: plant-app#lint [could-not-tell], exit 2 - ${name}`);
  }
}

// ---- the restore is part of the claim: a prover that litters cannot conclude
ran += 1;
{
  const name = "every planted file is restored byte-for-byte, and the check is green again";
  if (existsSync(PLANT_APP)) {
    fail(name, "the planted application is still on disk");
  } else if (readFileSync(GATES, "utf8") !== before.gates) {
    fail(name, "gate-tasks.json was not restored byte-for-byte");
  } else if (readFileSync(API_PKG, "utf8") !== before.api) {
    fail(name, "apps/api/package.json was not restored byte-for-byte");
  } else {
    const { code, report } = runCheck();
    if (code !== 0 || report?.pass !== true) {
      fail(name, `after the restore the check is not green again (exit ${code})`);
    } else {
      ok(name, "every file restored byte-for-byte, and the check is green again");
    }
  }
}

console.log("");
console.log(`THE CASES (${cases.length}, from ${ran} runs of the check):`);
cases.forEach((c, i) =>
  console.log(`  ${String(i + 1).padStart(2)}. ${c.verdict.padEnd(4)} ${c.name}`),
);
console.log("");
if (failures.length) {
  for (const f of failures) console.log(`FAIL  ${f}`);
  console.log(`\n${failures.length} of ${cases.length} case(s) failed`);
  process.exit(1);
}
console.log(
  `all ${cases.length} cases behaved: a task that would run nothing, or that runs and reads nothing, ` +
    `reddens this gate; one that really checks passes it; one it cannot watch stops it`,
);
process.exit(0);
