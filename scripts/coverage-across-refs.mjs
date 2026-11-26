/*
 * COVERAGE ACROSS EVERY REF, counting DISTINCT routes rather than summing lane totals.
 *
 * Summing lanes double-counts: five lanes were re-taken under new names, and several lanes carry
 * several runs of the same route set. A union of the routes each committed report says it compared
 * is the only honest total.
 *
 * Only PASS reports count. A planted FAIL run proves the plant, not the coverage.
 */
import { execFileSync } from "node:child_process";

const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });

const refs = git("for-each-ref", "--format=%(refname:short)", "refs/heads", "refs/remotes/origin")
  .split("\n").map((s) => s.trim()).filter(Boolean);

// Prefer origin/<name> over a local <name> of the same lane, so a stale local does not add routes.
const byLane = new Map();
for (const r of refs) {
  const lane = r.replace(/^origin\//, "");
  const prev = byLane.get(lane);
  if (!prev || (!prev.startsWith("origin/") && r.startsWith("origin/"))) byLane.set(lane, r);
}

const all = new Set();
const passOnly = new Set();
const rows = [];

for (const ref of [...byLane.values()].sort()) {
  let files;
  try {
    files = git("ls-tree", "-r", "--name-only", ref).split("\n")
      .filter((p) => /comparator-report.*\.json$/.test(p));
  } catch { continue; }
  if (!files.length) continue;

  const laneRoutes = new Set();
  const lanePass = new Set();
  let verdicts = [];
  for (const f of files) {
    let rep;
    try { rep = JSON.parse(git("show", `${ref}:${f}`)); } catch { continue; }
    verdicts.push(rep.verdict ?? "?");
    const routes = new Set();
    for (const p of rep.perRequest ?? []) if (p.route) routes.add(p.route);
    if (!routes.size) for (const r of rep.routeTable?.readRoutes ?? []) routes.add(r);
    for (const r of routes) {
      laneRoutes.add(r);
      all.add(r);
      if (rep.verdict === "PASS") { lanePass.add(r); passOnly.add(r); }
    }
  }
  if (laneRoutes.size) {
    rows.push({ ref, reports: files.length, verdicts: [...new Set(verdicts)].join("/"), routes: laneRoutes.size, pass: lanePass.size });
  }
}

rows.sort((a, b) => b.pass - a.pass);
console.log("ref".padEnd(40), "reports", "verdicts".padEnd(10), "routes", "PASS-routes");
for (const r of rows) {
  console.log(r.ref.padEnd(40), String(r.reports).padStart(5), "  ", r.verdicts.padEnd(10), String(r.routes).padStart(5), String(r.pass).padStart(9));
}

// How much each lane adds that no earlier lane had - the double-counting made visible.
const seen = new Set();
console.log("\nincremental contribution, lanes in PASS-route order:");
for (const r of rows) {
  const files = git("ls-tree", "-r", "--name-only", r.ref).split("\n").filter((p) => /comparator-report.*\.json$/.test(p));
  const mine = new Set();
  for (const f of files) {
    let rep; try { rep = JSON.parse(git("show", `${r.ref}:${f}`)); } catch { continue; }
    if (rep.verdict !== "PASS") continue;
    for (const p of rep.perRequest ?? []) if (p.route) mine.add(p.route);
    if (!(rep.perRequest ?? []).length) for (const x of rep.routeTable?.readRoutes ?? []) mine.add(x);
  }
  let added = 0;
  for (const x of mine) if (!seen.has(x)) { seen.add(x); added += 1; }
  console.log("  +" + String(added).padStart(3), "new  (" + String(mine.size).padStart(3) + " in lane)  " + r.ref);
}

console.log("\nDISTINCT routes in any committed report:      ", all.size);
console.log("DISTINCT routes in a committed PASS report:   ", passOnly.size, " <- the coverage number");
console.log("sum of per-lane PASS counts (double-counted): ", rows.reduce((a, r) => a + r.pass, 0));
