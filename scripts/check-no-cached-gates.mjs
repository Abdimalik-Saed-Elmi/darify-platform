#!/usr/bin/env node
// A cache must never decide a verdict (ADR-053). This gate reads turbo.json and the declared gate
// list in scripts/gate-tasks.json and fails unless every gate task is explicitly uncached.
//
// Exit 0 = every declared gate task carries "cache": false, and no task matching a gate prefix is
//          missing from the declaration.
// Exit 1 = it does not.
// Exit 2 = the gate could not run (a missing or unparseable file). Never 0.
//
// The verdict goes to the exit code and to a JSON report on stdout; the human lines go to stderr,
// so no verdict ever has to be read out of prose or through a pipe.
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const TURBO = process.env.TURBO_JSON ?? resolve(ROOT, "turbo.json");
const GATES = process.env.GATE_TASKS_JSON ?? resolve(HERE, "gate-tasks.json");

function cannotRun(why) {
  process.stdout.write(
    JSON.stringify({ gate: "no-cached-gates", pass: false, ran: false, why }) + "\n",
  );
  process.stderr.write(`no-cached-gates: CANNOT RUN - ${why}\n`);
  process.exit(2);
}

let turbo, gates;
try {
  // turbo.json is JSONC in practice (turbo accepts // comments), so strip whole-line comments.
  turbo = JSON.parse(readFileSync(TURBO, "utf8").replace(/^\s*\/\/.*$/gm, ""));
} catch (e) {
  cannotRun(`cannot read ${TURBO}: ${e.message}`);
}
try {
  gates = JSON.parse(readFileSync(GATES, "utf8"));
} catch (e) {
  cannotRun(`cannot read ${GATES}: ${e.message}`);
}

const tasks = turbo?.tasks;
if (!tasks || typeof tasks !== "object")
  cannotRun(`${TURBO} has no "tasks" object (Turborepo 2 shape)`);
const declared = gates?.gateTasks;
if (!Array.isArray(declared) || declared.length === 0) cannotRun(`${GATES} declares no gateTasks`);
const prefixes = Array.isArray(gates?.gateTaskPrefixes) ? gates.gateTaskPrefixes : [];

const failures = [];
const checked = [];

for (const name of declared) {
  const t = tasks[name];
  if (t === undefined) {
    failures.push({ task: name, fault: "declared a gate but absent from turbo.json" });
    continue;
  }
  checked.push(name);
  if (t.cache !== false) {
    failures.push({
      task: name,
      fault: `a gate task must carry "cache": false; found ${JSON.stringify(t.cache)}`,
    });
  }
}

// The other side of the same claim: a task that looks like a gate but was never declared.
for (const name of Object.keys(tasks)) {
  const bare = name.includes("#") ? name.slice(name.indexOf("#") + 1) : name;
  if (prefixes.some((p) => bare.startsWith(p)) && !declared.includes(name)) {
    failures.push({ task: name, fault: `matches a gate prefix but is not declared in ${GATES}` });
  }
}

const pass = failures.length === 0;
process.stdout.write(
  JSON.stringify(
    {
      gate: "no-cached-gates",
      pass,
      ran: true,
      turbo_json: TURBO,
      gate_tasks_json: GATES,
      declared_gate_tasks: declared.length,
      checked_gate_tasks: checked.length,
      failures,
    },
    null,
    2,
  ) + "\n",
);
for (const f of failures) process.stderr.write(`no-cached-gates: ${f.task}: ${f.fault}\n`);
process.stderr.write(
  `no-cached-gates: ${pass ? "PASS" : "FAIL"} - ${checked.length}/${declared.length} declared gate tasks present, ${failures.length} failure(s)\n`,
);
process.exit(pass ? 0 : 1);
