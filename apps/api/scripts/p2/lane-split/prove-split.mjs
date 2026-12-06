#!/usr/bin/env node
/*
 * #121 - THE SPLIT CHANGES NO ROUTE: proved from the route tables the harness itself served.
 *
 *   node prove-split.mjs --before <route-tables.json> --after <route-tables.json> --out <proof.json>
 *
 * Both inputs are route-tables.mjs outputs: every harness lane booted, and its OWN
 * /__harness/route-table read back. `before` at the base ref (c7af2230, the mixed lanes); `after` at
 * this branch. The application (src/) is the same at both - the split moves harness code only.
 *
 * The verdict is the exit code and the JSON `verdict` (0 = AS-STATED, 1 = NOT AS STATED, 2 = could not
 * run). AS-STATED needs every one of:
 *   1. SPLIT LANES: for each of the four, the multiset of `METHOD path` lines of `<lane>-module` plus
 *      `<lane>-rest` equals the old lane's, byte for byte (sorted; /__harness/* excluded, it is the
 *      harness's own). `diff` lists any line on one side only - it must be empty.
 *   2. EVERY OTHER LANE: its table equals its old table, line for line IN ORDER.
 *   3. NO MIXED LANE, MEASURED AT RUNTIME (not only by reach.mjs's static reading): every route a
 *      `-module` half serves is one of the module's routes (core-writes/inventory.json's writes +
 *      mongo-bound-suites/module-reads.json's reads), and no route any other lane serves is - apart
 *      from m1c, which is module-only.
 *      A route inventory.json lists as CARVED OUT of a module router file (another area's route on the
 *      module's own Router object) is allowed on a module lane and listed by name.
 *   4. every lane booted, on both refs, and no lane is on one side only (apart from the split ones).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API = path.resolve(HERE, "../../..");
const argv = process.argv.slice(2);
const arg = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : undefined; };
const die = (m) => { console.error(`prove-split: CANNOT ANSWER: ${m}`); process.exit(2); };
const [beforeF, afterF, outF] = [arg("before"), arg("after"), arg("out")];
if (!beforeF || !afterF || !outF) die("usage: --before <json> --after <json> --out <json>");

const SPLIT = {
  "m2-core-admin": ["m2-core-admin-module", "m2-core-admin-rest"],
  "m2-core-manager": ["m2-core-manager-module", "m2-core-manager-rest"],
  "m2-tenancy-people": ["m2-tenancy-people-module", "m2-tenancy-people-rest"],
  "m2-hrm-branches": ["m2-hrm-branches-module", "m2-hrm-branches-rest"],
};
const MODULE_ONLY_UNSPLIT = new Set(["m1c"]);

const load = (f) => {
  const j = JSON.parse(fs.readFileSync(f, "utf8"));
  return Object.fromEntries(j.lanes.map((l) => [l.lane, l]));
};
const before = load(beforeF);
const after = load(afterF);
const lines = (l) => (l?.routes ?? []).filter((r) => !r.path.startsWith("/__harness")).map((r) => `${r.method} ${r.path}`);
const sorted = (a) => [...a].sort();
const multisetDiff = (a, b) => {
  const count = (xs) => xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map());
  const ca = count(a), cb = count(b);
  const out = [];
  for (const k of new Set([...ca.keys(), ...cb.keys()])) {
    const d = (ca.get(k) ?? 0) - (cb.get(k) ?? 0);
    if (d > 0) out.push(`- ${k}${d > 1 ? ` (x${d})` : ""}`);
    if (d < 0) out.push(`+ ${k}${-d > 1 ? ` (x${-d})` : ""}`);
  }
  return out.sort();
};

const inv = JSON.parse(fs.readFileSync(path.join(API, "scripts/p2/core-writes/inventory.json"), "utf8"));
const reads = JSON.parse(fs.readFileSync(path.join(API, "scripts/p2/mongo-bound-suites/module-reads.json"), "utf8")).reads;
const MODULE_ROUTES = new Set([...inv.routes.map((r) => r.key), ...reads.map((p) => `GET ${p}`)]);
// A route ANOTHER area owns that a module router file registers (inventory.json carvedOut: platform's owner
// login on Person.Routes.ts). Served by a module lane because it is on the module's own Router object;
// listed in the proof by name, never counted as the module's.
const CARVED_OUT = new Map((inv.carvedOut ?? []).map((c) => [c.key, c.reason]));

const problems = [];
const notBooted = [...Object.values(before), ...Object.values(after)].filter((l) => !l.booted).map((l) => l.lane);
if (notBooted.length) problems.push(`lanes that did not boot: ${notBooted.join(", ")}`);

const split = {};
for (const [old, [m, r]] of Object.entries(SPLIT)) {
  if (!before[old]) problems.push(`${old} is not in the before tables`);
  if (!after[m] || !after[r]) problems.push(`${m} / ${r} are not both in the after tables`);
  const oldLines = sorted(lines(before[old]));
  const union = sorted([...lines(after[m]), ...lines(after[r])]);
  const diff = multisetDiff(oldLines, union);
  const equal = JSON.stringify(oldLines) === JSON.stringify(union);
  if (!equal) problems.push(`${old}: the union of ${m} and ${r} is not its route table (${diff.length} line(s) differ)`);
  split[old] = { halves: [m, r], before: oldLines.length, module: lines(after[m]).length, rest: lines(after[r]).length, union: union.length, byteForByteEqual: equal, diff };
  if (before[old]) delete before[old];
}

const unsplit = {};
const allAfter = new Set(Object.keys(after));
for (const halves of Object.values(SPLIT)) for (const h of halves) allAfter.delete(h);
for (const lane of new Set([...Object.keys(before), ...allAfter])) {
  const b = lines(before[lane]), a = lines(after[lane]);
  const equal = JSON.stringify(b) === JSON.stringify(a);
  if (!before[lane] || !after[lane]) problems.push(`${lane} is on one side only`);
  else if (!equal) problems.push(`${lane}: its route table moved (${multisetDiff(b, a).length} line(s), or the order)`);
  unsplit[lane] = { registrations: a.length, equalInOrder: equal, diff: equal ? [] : multisetDiff(b, a) };
}

const isModuleLaneOf = (lane) => lane.endsWith("-module") || MODULE_ONLY_UNSPLIT.has(lane);
const moduleCheck = {};
for (const [lane, l] of Object.entries(after)) {
  const ls = lines(l);
  const mod = ls.filter((x) => MODULE_ROUTES.has(x));
  const carved = ls.filter((x) => CARVED_OUT.has(x));
  const notMod = ls.filter((x) => !MODULE_ROUTES.has(x) && !(isModuleLaneOf(lane) && CARVED_OUT.has(x)));
  const isModuleLane = isModuleLaneOf(lane);
  const kind = mod.length ? (notMod.length ? "mixed" : "module-only") : "none";
  if (isModuleLane && kind !== "module-only") problems.push(`${lane} is a module lane and serves ${notMod.length} route(s) that are not the module's: ${notMod.slice(0, 5).join(", ")}`);
  if (!isModuleLane && mod.length) problems.push(`${lane} is not a module lane and serves ${mod.length} module route(s): ${mod.slice(0, 5).join(", ")}`);
  moduleCheck[lane] = { kind, moduleRoutes: mod.length, otherRoutes: notMod.length, ...(carved.length ? { carvedOutOnAModuleRouter: carved.map((k) => ({ key: k, reason: CARVED_OUT.get(k) })) } : {}), ...(isModuleLane ? { notTheModules: notMod } : { theModules: mod }) };
}

const verdict = problems.length ? "NOT AS STATED" : "AS-STATED";
const proof = {
  tool: "scripts/p2/lane-split/prove-split.mjs (#121)",
  verdict,
  problems,
  inputs: {
    before: { file: path.basename(beforeF), servedBy: Object.values(load(beforeF))[0]?.identity?.servingTree?.sha ?? "c7af2230 (before #121: the harness stated no commit)" },
    after: { file: path.basename(afterF), servedBy: [...new Set(Object.values(after).map((l) => l.identity?.servingTree?.sha).filter(Boolean))], dirty: [...new Set(Object.values(after).map((l) => l.identity?.servingTree?.dirty))] },
  },
  moduleRoutes: { source: "scripts/p2/core-writes/inventory.json routes (writes) + scripts/p2/mongo-bound-suites/module-reads.json (reads)", count: MODULE_ROUTES.size },
  split,
  unsplit,
  moduleCheck,
  totals: {
    lanesBefore: Object.keys(load(beforeF)).length,
    lanesAfter: Object.keys(after).length,
    mixedLanesAfter: Object.values(moduleCheck).filter((c) => c.kind === "mixed").length,
    mixedLanesBefore: Object.entries(load(beforeF)).filter(([, l]) => { const ls = lines(l); return ls.some((x) => MODULE_ROUTES.has(x)) && ls.some((x) => !MODULE_ROUTES.has(x)); }).map(([n]) => n),
  },
};
fs.writeFileSync(outF, JSON.stringify(proof, null, 2) + "\n");
console.log(JSON.stringify({ verdict, problems, totals: proof.totals }, null, 2));
process.exit(problems.length ? 1 : 0);
