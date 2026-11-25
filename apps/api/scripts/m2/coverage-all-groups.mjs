#!/usr/bin/env node
/*
 * M2 step 4, ACROSS THE WHOLE INVENTORY — compared · identical · declared · UNREACHED, per group,
 * for all 100 read groups and all 452 read routes, not one lane at a time.
 *
 * The owner, 25 Nov 18:15:
 *
 *   "The only thing I want in the report: coverage per group - compared, identical, declared,
 *    unreached. A group that compares 40 of its 81 has sampled."
 *
 * and M2's own done-when:
 *
 *   "every read route either answers identically or carries a difference declared by name, content
 *    and reason - AND THE UNREACHED COUNT IS ZERO."
 *
 * `scripts/m2/coverage-table.mjs` already does this FOR ONE LANE, against the groups named on its
 * command line. It cannot answer the done-when, because a lane that is told only its own group
 * names can never report a group nobody ran: the 391 untouched routes are invisible to it by
 * construction. This script is given the INVENTORY and is told nothing about which groups were
 * attempted, so an unrun group appears as 100% UNREACHED rather than as an absence.
 *
 * WHAT IT IS COMPUTED FROM, and it is never typed by hand:
 *
 *   - apps/api/scripts/m2/route-inventory.json  the committed enumeration of all 452 GET
 *                                               registrations, taken from Express's own router
 *                                               stack, grouped. THE AUTHORITY on what exists.
 *   - zero or more comparator reports            each lane's own `comparator-report.json`: the
 *                                               routes it served, the requests it put to each, and
 *                                               how many differences each request found.
 *
 * Zero reports is a legal run and it is the useful degenerate case: it prints 452 UNREACHED, which
 * is what M2 looked like before any of it was done.
 *
 * THE JUDGEMENT, and the four things that make the measurement itself unsound rather than merely
 * incomplete. `judge()` is one pure function over the assembled numbers, and `--prove` puts
 * synthetic inputs through THAT SAME FUNCTION:
 *
 *   1. a report whose own `verdict` is not PASS       - a lane's coverage cannot be read off a run
 *                                                       that did not pass;
 *   2. TWO lanes with requests to the SAME route      - the route would be counted twice and
 *                                                       coverage would read higher than it is;
 *   3. a lane serving a route the inventory does NOT  - either the inventory is stale or the lane
 *      own ("foreign")                                  invented a path. Both make the denominator
 *                                                       wrong, which is the whole number;
 *   4. the inventory's own `totals.reads` disagreeing - the file changed shape under the script.
 *      with the routes actually enumerated in it
 *
 * UNREACHED > 0 is NOT one of them. It is the measurement's answer, not its failure, so the
 * verdict and the done-when are two separate fields and `--require-complete` is what ties an exit
 * code to the done-when. A gate that wants to assert "M2 is finished" passes that flag; a run that
 * wants today's number does not.
 *
 *   node scripts/m2/coverage-all-groups.mjs --report <comparator-report.json> [--report ...] \
 *        [--out coverage-all-groups.json] [--require-complete] [--quiet]
 *   node scripts/m2/coverage-all-groups.mjs --prove
 *
 * Exit: 0 verdict PASS · 1 verdict FAIL, or PASS with --require-complete and unreached > 0 · 2 the
 * script could not answer (a missing file, unreadable JSON, a bad argument). 2 is never a verdict.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import os from "node:os";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_INVENTORY = path.join(HERE, "route-inventory.json");

// =================================================================================================
// THE JUDGE. One pure function: (inventory, reports) -> the whole report object. No I/O, no clock,
// no process.exit - so --prove can hand it anything and read the same verdict a real run gets.
// =================================================================================================

/**
 * @param {{totals: {reads: number, readGroups: number}, groups: Array<{group: string, reads: number, paths: string[]}>}} inventory
 * @param {Array<{file: string, lane: string, verdict: string, takenAt?: string, routeTable: {readRoutes: string[]}, perRequest: Array<{route: string, status: [number, number], differences: number}>}>} reports
 */
export function judge(inventory, reports) {
  const problems = [];

  // ---- the inventory is the denominator, so it is checked before it is used ----------------------
  const enumerated = [];
  for (const g of inventory.groups ?? []) {
    for (const line of g.paths ?? []) enumerated.push(line.replace(/^GET\s+/, ""));
  }
  const declaredReads = inventory.totals?.reads;
  if (typeof declaredReads === "number" && declaredReads !== enumerated.length) {
    problems.push({
      kind: "inventory-totals-disagree",
      detail: `route-inventory.json declares totals.reads=${declaredReads} but enumerates ${enumerated.length} GET path(s) across its groups`,
    });
  }
  const owned = new Set(enumerated);

  // ---- fold every report into per-route facts, keeping the lane that produced each ---------------
  /** @type {Map<string, {lanes: Set<string>, requests: number, differences: number, statuses: Set<string>}>} */
  const byRoute = new Map();
  const foreign = [];
  for (const r of reports) {
    if (r.verdict !== "PASS") {
      problems.push({
        kind: "report-not-pass",
        detail: `lane ${r.lane} (${r.file}) carries verdict ${JSON.stringify(r.verdict)}; a lane's coverage is not read off a run that did not pass`,
      });
    }
    const servedByThisLane = new Set();
    for (const req of r.perRequest ?? []) {
      const route = req.route;
      servedByThisLane.add(route);
      if (!owned.has(route)) {
        foreign.push({ lane: r.lane, route });
        continue; // never counted: it has no group to be counted in
      }
      const f = byRoute.get(route) ?? { lanes: new Set(), requests: 0, differences: 0, statuses: new Set() };
      f.lanes.add(r.lane);
      f.requests += 1;
      f.differences += req.differences ?? 0;
      if (Array.isArray(req.status)) f.statuses.add(`${req.status[0]}/${req.status[1]}`);
      byRoute.set(route, f);
    }
    // A route listed in routeTable.readRoutes but given no request is SERVED AND NOT COMPARED. It
    // stays UNREACHED, which is coverage-table.mjs's own rule, and is named here so the difference
    // between "the harness mounted it" and "the comparator put a request to it" is visible.
    for (const route of r.routeTable?.readRoutes ?? []) {
      if (!servedByThisLane.has(route) && owned.has(route)) {
        const f = byRoute.get(route) ?? { lanes: new Set(), requests: 0, differences: 0, statuses: new Set() };
        f.servedNoRequest = true;
        byRoute.set(route, f);
      }
    }
  }
  for (const f of foreign) {
    problems.push({
      kind: "foreign-route",
      detail: `lane ${f.lane} put a request to ${f.route}, which no group in route-inventory.json owns`,
    });
  }
  const contested = [];
  for (const [route, f] of byRoute) {
    if (f.lanes.size > 1) {
      contested.push({ route, lanes: [...f.lanes].sort() });
      problems.push({
        kind: "contested-route",
        detail: `${route} has requests from ${f.lanes.size} lanes (${[...f.lanes].sort().join(", ")}); counting it once per lane would read coverage higher than it is`,
      });
    }
  }

  // ---- the per-group table ----------------------------------------------------------------------
  const groups = [];
  const totals = {
    groups: 0,
    groupsFinished: 0,
    groupsSampled: 0,
    groupsUntouched: 0,
    routes: 0,
    compared: 0,
    identicalReviewerFree: 0,
    identicalMatchedError: 0,
    declared: 0,
    unreached: 0,
    requests: 0,
    differences: 0,
  };
  for (const g of inventory.groups ?? []) {
    const row = {
      group: g.group,
      routes: 0,
      compared: 0,
      identicalReviewerFree: 0,
      identicalMatchedError: 0,
      declared: 0,
      unreached: 0,
      requests: 0,
      differences: 0,
      lanes: [],
      unreachedRoutes: [],
    };
    const lanes = new Set();
    for (const line of g.paths ?? []) {
      const route = line.replace(/^GET\s+/, "");
      row.routes += 1;
      const f = byRoute.get(route);
      if (!f || f.requests === 0) {
        row.unreached += 1;
        row.unreachedRoutes.push(route);
        continue;
      }
      row.compared += 1;
      row.requests += f.requests;
      row.differences += f.differences;
      for (const l of f.lanes) lanes.add(l);
      if (f.differences === 0) {
        // Identical is not one thing. Only an identical 2xx is the owner's reviewer-free verdict;
        // an identical error means the port did not change the failure and compared no data.
        const allOk = [...f.statuses].length > 0 && [...f.statuses].every((s) => s.startsWith("2"));
        if (allOk) row.identicalReviewerFree += 1;
        else row.identicalMatchedError += 1;
      } else {
        row.declared += 1;
      }
    }
    row.lanes = [...lanes].sort();
    row.state = row.compared === 0 ? "UNTOUCHED" : row.unreached === 0 ? "finished" : "SAMPLED";
    groups.push(row);
    totals.groups += 1;
    if (row.state === "finished") totals.groupsFinished += 1;
    else if (row.state === "SAMPLED") totals.groupsSampled += 1;
    else totals.groupsUntouched += 1;
    for (const k of ["routes", "compared", "identicalReviewerFree", "identicalMatchedError", "declared", "unreached", "requests", "differences"]) {
      totals[k] += row[k];
    }
  }

  const verdict = problems.length === 0 ? "PASS" : "FAIL";
  return {
    gate: "m2-coverage-all-groups",
    verdict,
    problems,
    /** M2's own done-when, as a separate field: UNREACHED > 0 is an answer, not an unsound run. */
    m2Done: verdict === "PASS" && totals.unreached === 0,
    inventory: {
      declaredReads: declaredReads ?? null,
      declaredReadGroups: inventory.totals?.readGroups ?? null,
      enumeratedReads: enumerated.length,
      enumeratedGroups: (inventory.groups ?? []).length,
    },
    reports: reports.map((r) => ({ lane: r.lane, verdict: r.verdict, takenAt: r.takenAt ?? null, file: r.file, readRoutes: (r.routeTable?.readRoutes ?? []).length, requests: (r.perRequest ?? []).length })),
    contested,
    foreign,
    totals,
    groups,
  };
}

// =================================================================================================
// I/O
// =================================================================================================

function readJson(p) {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch (e) {
    console.error(`CANNOT ANSWER (2): ${p}: ${e.message}`);
    process.exit(2);
  }
}

function sha256(p) {
  return crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
}

function render(out, quiet) {
  const t = out.totals;
  const lines = [];
  lines.push(`# gate ${out.gate}  verdict ${out.verdict}  M2 done-when met: ${out.m2Done ? "YES" : "NO"}`);
  lines.push(`# inventory: ${out.inventory.enumeratedReads} read route(s) across ${out.inventory.enumeratedGroups} group(s)`);
  for (const r of out.reports) lines.push(`# report: lane ${r.lane} verdict ${r.verdict} takenAt ${r.takenAt} - ${r.requests} request(s) over ${r.readRoutes} read route(s)`);
  if (!out.reports.length) lines.push("# report: NONE GIVEN - every route is UNREACHED, which is what M2 looked like before it started");
  lines.push("group|routes|compared|reviewer-free|matched-error|declared|UNREACHED|state|lane(s)");
  for (const g of out.groups) {
    if (quiet && g.state === "UNTOUCHED") continue;
    lines.push(`${g.group}|${g.routes}|${g.compared}|${g.identicalReviewerFree}|${g.identicalMatchedError}|${g.declared}|${g.unreached}|${g.state}|${g.lanes.join(",")}`);
  }
  lines.push(`TOTAL|${t.routes}|${t.compared}|${t.identicalReviewerFree}|${t.identicalMatchedError}|${t.declared}|${t.unreached}||`);
  lines.push(`# groups: ${t.groupsFinished} finished · ${t.groupsSampled} SAMPLED · ${t.groupsUntouched} UNTOUCHED, of ${t.groups}`);
  lines.push(`# ${t.requests} comparison(s), ${t.differences} declared difference(s)`);
  lines.push(`# reviewer-free is identical AND 2xx on both sides. A matched error compared no data and is not a pass.`);
  for (const p of out.problems) lines.push(`# PROBLEM ${p.kind}: ${p.detail}`);
  return lines.join("\n");
}

// =================================================================================================
// --prove: nine synthetic inputs through the SAME judge(). A new gate is proved both ways.
// =================================================================================================

function prove() {
  const inv = (groups, reads) => ({ totals: { reads: reads ?? groups.reduce((n, g) => n + g.paths.length, 0), readGroups: groups.length }, groups });
  const g = (name, ...paths) => ({ group: name, reads: paths.length, paths: paths.map((p) => `GET ${p}`) });
  const rep = (lane, routes, perRequest, verdict = "PASS") => ({ file: `synthetic/${lane}.json`, lane, verdict, takenAt: "2026-11-26T00:00:00.000Z", routeTable: { readRoutes: routes }, perRequest });
  const req = (route, differences, status = [200, 200]) => ({ route, status, differences });

  const ONE = inv([g("a", "/x", "/y")]);
  const cases = [
    {
      name: "clean: both routes compared, one identical 2xx, one declared",
      run: () => judge(ONE, [rep("lane-a", ["/x", "/y"], [req("/x", 0), req("/y", 3)])]),
      want: (o) => o.verdict === "PASS" && o.totals.compared === 2 && o.totals.identicalReviewerFree === 1 && o.totals.declared === 1 && o.totals.unreached === 0 && o.m2Done === true && o.groups[0].state === "finished",
    },
    {
      name: "no reports at all: every route UNREACHED, the run is still sound",
      run: () => judge(ONE, []),
      want: (o) => o.verdict === "PASS" && o.totals.unreached === 2 && o.totals.compared === 0 && o.m2Done === false && o.groups[0].state === "UNTOUCHED",
    },
    {
      name: "a lane whose own verdict is FAIL is refused",
      run: () => judge(ONE, [rep("lane-a", ["/x", "/y"], [req("/x", 0), req("/y", 0)], "FAIL")]),
      want: (o) => o.verdict === "FAIL" && o.problems.some((p) => p.kind === "report-not-pass") && o.m2Done === false,
    },
    {
      name: "two lanes claiming the same route is refused, so coverage cannot read high",
      run: () => judge(ONE, [rep("lane-a", ["/x"], [req("/x", 0)]), rep("lane-b", ["/x"], [req("/x", 0)])]),
      want: (o) => o.verdict === "FAIL" && o.contested.length === 1 && o.contested[0].route === "/x" && o.problems.some((p) => p.kind === "contested-route"),
    },
    {
      name: "a route the inventory does not own is refused, and is never counted",
      run: () => judge(ONE, [rep("lane-a", ["/x", "/zzz"], [req("/x", 0), req("/zzz", 0)])]),
      want: (o) => o.verdict === "FAIL" && o.foreign.length === 1 && o.foreign[0].route === "/zzz" && o.totals.compared === 1 && o.problems.some((p) => p.kind === "foreign-route"),
    },
    {
      name: "served with NO request counts UNREACHED, not compared",
      run: () => judge(ONE, [rep("lane-a", ["/x", "/y"], [req("/x", 0)])]),
      want: (o) => o.verdict === "PASS" && o.totals.compared === 1 && o.totals.unreached === 1 && o.groups[0].state === "SAMPLED" && o.groups[0].unreachedRoutes[0] === "/y",
    },
    {
      name: "an inventory whose totals.reads disagrees with its own paths is refused",
      run: () => judge(inv([g("a", "/x", "/y")], 99), [rep("lane-a", ["/x", "/y"], [req("/x", 0), req("/y", 0)])]),
      want: (o) => o.verdict === "FAIL" && o.problems.some((p) => p.kind === "inventory-totals-disagree"),
    },
    {
      name: "identical but a MATCHED 500 is not reviewer-free",
      run: () => judge(ONE, [rep("lane-a", ["/x", "/y"], [req("/x", 0, [500, 500]), req("/y", 0)])]),
      want: (o) => o.verdict === "PASS" && o.totals.identicalMatchedError === 1 && o.totals.identicalReviewerFree === 1,
    },
    {
      name: "a group with some routes compared reads SAMPLED while another reads UNTOUCHED",
      run: () => judge(inv([g("a", "/x", "/y"), g("b", "/z")]), [rep("lane-a", ["/x"], [req("/x", 0)])]),
      want: (o) => o.verdict === "PASS" && o.totals.groupsSampled === 1 && o.totals.groupsUntouched === 1 && o.totals.groupsFinished === 0 && o.totals.unreached === 2,
    },
  ];

  let ok = 0;
  const results = [];
  for (const c of cases) {
    let got, pass = false, err = null;
    try {
      got = c.run();
      pass = c.want(got) === true;
    } catch (e) {
      err = e.message;
    }
    if (pass) ok += 1;
    results.push({ name: c.name, pass, verdict: got?.verdict ?? null, error: err });
    console.log(`${pass ? "as wanted" : "WRONG   "}  ${c.name}${err ? `  (threw: ${err})` : ""}`);
  }
  const out = { gate: "m2-coverage-all-groups --prove", verdict: ok === cases.length ? "PASS" : "FAIL", cases: results.length, asWanted: ok, results };
  console.log(`\n# ${ok} of ${cases.length} as wanted  verdict ${out.verdict}`);
  const dest = path.join(os.tmpdir(), "m2-coverage-all-groups-prove.json");
  fs.writeFileSync(dest, `${JSON.stringify(out, null, 2)}\n`);
  console.log(`# report ${dest}`);
  process.exit(out.verdict === "PASS" ? 0 : 1);
}

// =================================================================================================
// main
// =================================================================================================

const argv = process.argv.slice(2);
if (argv.includes("--prove")) prove();

let inventoryPath = DEFAULT_INVENTORY;
const reportPaths = [];
let outPath = null;
let requireComplete = false;
let quiet = false;
for (let i = 0; i < argv.length; i += 1) {
  const a = argv[i];
  if (a === "--report") reportPaths.push(argv[(i += 1)]);
  else if (a === "--inventory") inventoryPath = argv[(i += 1)];
  else if (a === "--out") outPath = argv[(i += 1)];
  else if (a === "--require-complete") requireComplete = true;
  else if (a === "--quiet") quiet = true;
  else {
    console.error(`CANNOT ANSWER (2): unknown argument ${JSON.stringify(a)}`);
    process.exit(2);
  }
}
for (const p of [inventoryPath, ...reportPaths]) {
  if (!p || !fs.existsSync(p)) {
    console.error(`CANNOT ANSWER (2): no such file: ${p}`);
    process.exit(2);
  }
}

const inventory = readJson(inventoryPath);
const reports = reportPaths.map((p) => {
  const r = readJson(p);
  return { ...r, file: path.resolve(p), sha256: sha256(p) };
});

const out = judge(inventory, reports);
out.takenAt = new Date().toISOString();
out.inputs = {
  inventory: { file: path.resolve(inventoryPath), sha256: sha256(inventoryPath) },
  reports: reports.map((r) => ({ lane: r.lane, file: r.file, sha256: r.sha256 })),
};
out.requireComplete = requireComplete;

console.log(render(out, quiet));
if (outPath) {
  fs.writeFileSync(outPath, `${JSON.stringify(out, null, 2)}\n`);
  console.log(`# report ${path.resolve(outPath)}`);
}

if (out.verdict !== "PASS") process.exit(1);
if (requireComplete && out.totals.unreached > 0) {
  console.log(`# --require-complete: ${out.totals.unreached} UNREACHED, so M2's done-when is NOT met`);
  process.exit(1);
}
process.exit(0);
