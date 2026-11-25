#!/usr/bin/env node
// THE PROVER FOR scripts/check-no-skipped-gates.mjs.
//
// THE CLAIM, in one sentence, because the plant has to be on the side of it:
//
//   "No gate task is green because it ran nothing: every application really executes every gate
//    task, or is exempt with a written reason."
//
// So each plant creates a task that would be green while running nothing, and the check must redden.
// A plant that broke a script outright would prove the opposite sentence - that the gate notices a
// FAILING task - which was never in doubt and is not what this gate is for.
//
// The third plant is the one that matters, and it is the N+1th: a NEW application, with no scripts
// at all. The check derives its list of applications from pnpm-workspace.yaml and apps/*, so if the
// list were really hand-written this plant would walk straight past it and the gate would stay
// green. That is the difference between "the four combinations I remembered" and "every application".
//
//   node scripts/prove-no-skipped-gates.mjs
//
// Exit 0 = every plant was caught, for the right reason, and every file was put back.
// Exit 1 = one was not. 2 = the prover could not run.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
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
let ran = 0;

// ---- the baseline: green, or every plant below is measuring a tree that was already red
ran += 1;
{
  const { code, report } = runCheck();
  if (code !== 0 || report?.pass !== true) {
    failures.push(
      `baseline: expected green before any plant, got exit ${code} / pass=${report?.pass}. ` +
        "Every plant below would then be measuring a tree that was already red.",
    );
  } else {
    console.log(`  ok   baseline green: ${report.checked.length} app task(s) really execute`);
  }
}

/** Plant, assert it landed, run the check, require the named kind, restore. */
function plant(label, apply, assertLanded, wantKind, wantPackage, wantTask) {
  ran += 1;
  apply();
  const landed = assertLanded();
  if (landed !== true) {
    failures.push(`${label}: THE PLANT DID NOT LAND (${landed}) - the result proves nothing`);
    restore();
    return;
  }
  const { code, report } = runCheck();
  restore();
  if (code === 0) {
    failures.push(`${label}: the check exited 0 - it cannot see a task that runs nothing`);
    return;
  }
  if (code !== 1) {
    failures.push(`${label}: expected exit 1 (a violation), got ${code}`);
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
    failures.push(
      `${label}: reddened for the wrong reason - problems=${JSON.stringify(seen)}, wanted ` +
        `${wantPackage ?? "*"}#${wantTask ?? "*"}:${wantKind ?? "*"}`,
    );
    return;
  }
  console.log(`  ok   caught: ${label}`);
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

// ---- the restore is part of the claim: a prover that litters cannot conclude
ran += 1;
if (existsSync(PLANT_APP)) {
  failures.push("the planted application is still on disk");
} else if (readFileSync(GATES, "utf8") !== before.gates) {
  failures.push("gate-tasks.json was not restored byte-for-byte");
} else if (readFileSync(API_PKG, "utf8") !== before.api) {
  failures.push("apps/api/package.json was not restored byte-for-byte");
} else {
  const { code, report } = runCheck();
  if (code !== 0 || report?.pass !== true) {
    failures.push(`after the restore the check is not green again (exit ${code})`);
  } else {
    console.log("  ok   every file restored byte-for-byte, and the check is green again");
  }
}

console.log("");
if (failures.length) {
  for (const f of failures) console.log(`FAIL  ${f}`);
  console.log(`\n${failures.length} of ${ran} case(s) failed`);
  process.exit(1);
}
console.log(`all ${ran} cases behaved: a task that would run nothing reddens this gate`);
process.exit(0);
