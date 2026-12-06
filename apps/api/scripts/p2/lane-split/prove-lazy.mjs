#!/usr/bin/env node
/*
 * #121 - A LANE LOADS ONLY ITS OWN ROUTERS: judged from the deletion plant, both ways.
 *
 *   node prove-lazy.mjs --control <route-tables.json> --control-tsc <tsc.json> \
 *        --planted <route-tables.json> --planted-tsc <tsc.json> --plant <plant.json> --out <proof.json>
 *
 * Inputs, each taken by the committed tools:
 *   control      route-tables.mjs on this branch, UNPLANTED (every lane booted, its own route table);
 *   planted      route-tables.mjs on a THROWAWAY worktree whose ONE commit on top of this branch is
 *                plant-delete-module-routers.mjs (the module's routers deleted; pm's maintenance kept);
 *   *-tsc        `tsc -p scripts/postgres-boot/tsconfig.lanes.json` on each, as {exitCode, output};
 *   plant        plant-delete-module-routers.mjs's own JSON (what was deleted, asserted to have landed).
 *
 * AS-STATED needs every one of:
 *   1. CONTROL: every lane boots, and the lanes typecheck (exit 0).
 *   2. PLANTED, the module lanes (m1c and every `-module` lane): each REFUSES TO SERVE, and its own log
 *      names it - "harness lane <lane> cannot load|mount its routers".
 *   3. PLANTED, every other lane: boots, with its route table EQUAL, in order, to the control's.
 *   4. PLANTED typecheck: fails, every error is in a module lane's file (lanes/m1c.ts, lanes/*-module.ts),
 *      and every module lane's file has at least one - by name.
 *   5. the planted tables were served from the plant commit (each lane's identity states it) and the
 *      control tables from a clean tree.
 * Exit 0 = AS-STATED, 1 = NOT AS STATED, 2 = could not judge.
 */
import fs from "node:fs";

const argv = process.argv.slice(2);
const arg = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : undefined; };
const die = (m) => { console.error(`prove-lazy: CANNOT ANSWER: ${m}`); process.exit(2); };
const need = ["control", "control-tsc", "planted", "planted-tsc", "plant", "out"];
for (const n of need) if (!arg(n)) die(`--${n} is required`);
const read = (n) => JSON.parse(fs.readFileSync(arg(n), "utf8"));
const control = Object.fromEntries(read("control").lanes.map((l) => [l.lane, l]));
const planted = Object.fromEntries(read("planted").lanes.map((l) => [l.lane, l]));
const ctsc = read("control-tsc");
const ptsc = read("planted-tsc");
const plant = read("plant");

const isModuleLane = (l) => l === "m1c" || l.endsWith("-module");
const lines = (l) => (l?.routes ?? []).filter((r) => !r.path.startsWith("/__harness")).map((r) => `${r.method} ${r.path}`);
const problems = [];
const lanes = {};

if (JSON.stringify(Object.keys(control).sort()) !== JSON.stringify(Object.keys(planted).sort())) problems.push("control and planted name different lanes");
const controlShas = new Set(Object.values(control).map((l) => l.identity?.servingTree?.sha));
const controlDirty = Object.values(control).some((l) => l.identity?.servingTree?.dirty !== false);
if (controlShas.size !== 1 || controlDirty) problems.push(`the control was not served from one clean commit (${[...controlShas].join(", ")}${controlDirty ? ", dirty" : ""})`);
const plantedShas = new Set(Object.values(planted).filter((l) => l.booted).map((l) => l.identity?.servingTree?.sha));
const plantedDirty = Object.values(planted).filter((l) => l.booted).some((l) => l.identity?.servingTree?.dirty !== false);
if (plantedShas.size !== 1 || plantedDirty || [...plantedShas][0] === [...controlShas][0]) problems.push(`the planted tables were not served from one clean plant commit distinct from the control's (${[...plantedShas].join(", ")})`);

for (const [lane, c] of Object.entries(control)) {
  const p = planted[lane];
  if (!c.booted) problems.push(`control: ${lane} did not boot`);
  if (isModuleLane(lane)) {
    const named = (p?.logTail ?? []).find((x) => new RegExp(`harness lane ${lane} cannot (load|mount) its routers`).test(x)) ?? null;
    if (p?.booted) problems.push(`planted: module lane ${lane} BOOTED with the module's routers deleted`);
    else if (!named) problems.push(`planted: module lane ${lane} did not boot, but its log does not name it (${(p?.logTail ?? []).slice(-2).join(" | ")})`);
    lanes[lane] = { module: true, plantedBooted: Boolean(p?.booted), plantedExitCode: p?.exitCode ?? null, refusedByName: named };
  } else {
    const equal = JSON.stringify(lines(c)) === JSON.stringify(lines(p));
    if (!p?.booted) problems.push(`planted: ${lane} (not a module lane) did not boot: ${(p?.logTail ?? []).slice(-2).join(" | ")}`);
    else if (!equal) problems.push(`planted: ${lane}'s route table moved`);
    lanes[lane] = { module: false, plantedBooted: Boolean(p?.booted), registrations: lines(p).length, routeTableEqualInOrder: equal };
  }
}

// The typecheck: tsc's own "file(line,col): error" lines.
const errFiles = (out) => [...new Set([...String(out).matchAll(/^([^\s(][^(]*)\(\d+,\d+\): error/gm)].map((m) => m[1].replace(/\\/g, "/")))].sort();
if (ctsc.exitCode !== 0) problems.push(`control: the lanes do not typecheck (exit ${ctsc.exitCode}): ${errFiles(ctsc.output).join(", ")}`);
const pFiles = errFiles(ptsc.output);
const moduleFiles = Object.keys(control).filter(isModuleLane).map((l) => `scripts/postgres-boot/lanes/${l}.ts`);
if (ptsc.exitCode === 0) problems.push("planted: the lanes STILL typecheck with the module's routers deleted - the plant did not reach them");
for (const f of pFiles) if (!moduleFiles.some((m) => f.endsWith(m))) problems.push(`planted: a typecheck error in ${f}, which is not a module lane's file`);
for (const m of moduleFiles) if (!pFiles.some((f) => f.endsWith(m))) problems.push(`planted: module lane file ${m} has no typecheck error`);

const verdict = problems.length ? "NOT AS STATED" : "AS-STATED";
const proof = {
  tool: "scripts/p2/lane-split/prove-lazy.mjs (#121)",
  verdict,
  problems,
  plant,
  servedBy: { control: [...controlShas], planted: [...plantedShas] },
  typecheck: { control: { exitCode: ctsc.exitCode, errorFiles: errFiles(ctsc.output) }, planted: { exitCode: ptsc.exitCode, errorFiles: pFiles } },
  lanes,
};
fs.writeFileSync(arg("out"), JSON.stringify(proof, null, 2) + "\n");
console.log(JSON.stringify({ verdict, problems }, null, 2));
process.exit(problems.length ? 1 : 0);
