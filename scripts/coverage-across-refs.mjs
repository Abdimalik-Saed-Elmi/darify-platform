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
import { writeFileSync } from "node:fs";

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
const identical = new Set();      // status-agreeing in some PASS report
const serving = new Set();        // status-agreeing AND no 5xx in some PASS report: the coverage number
const rows = [];

// A request is status-clean when both sides answered with the SAME code. A route is clean in a
// report when every one of its requests is. "PASS with a declared 200-vs-500" is a committed
// report, but it is not a route answering from PostgreSQL - a declared difference is not a pass.
export const requestStatusesAgree = (status) =>
  !Array.isArray(status) || status[0] === status[1];

// An owner-ruled route (scripts/owner-ruled-differences.json) counts toward coverage ONLY when a
// committed PASS report compared it (declared, reviewer-signed). Ruled but never reported is not
// coverage; serving routes never need the ruling.
export const countsAsOwnerRuled = (route, { inPass, isServing, isRuled }) =>
  isRuled && inPass && !isServing;

// A held route (scripts/held-routes.json) carries a DECLARED SORT-SEMANTICS difference (enum order
// / NULL placement / collation / a paged read with no total order - tickets 57/63/64/72): declared
// breakage of "preserve Mongo's behaviour", excluded from COVERED until the fix ticket's re-run
// deletes the classes.
//
// WHICH TIES ARE HELD AND WHICH ARE NOT - the distinction, made explicit after PR #54's review
// round, because "tie classes are never held" read as if no tie-related class could ever be held
// and that is not the rule:
//
//   NEVER HELD - a TICKET-58 SET-COMPARABLE TIE. Neither engine defines an order over the tied
//   rows, BOTH ARE EQUALLY CORRECT, and the comparator's `tiesBy` compares the tied rows AS A SET,
//   so the response's CONTENT is identical and only the order of the same rows differs. Nothing is
//   broken, so nothing is held: these routes count toward COVERED normally.
//
//   HELD - NON-DETERMINISTIC ORDERING THAT CHANGES A PAGED RESPONSE'S CONTENT (ticket 72's class).
//   An unstable sort key under skip/take cuts the page boundary inside a tie, so the two engines
//   put DIFFERENT ROWS IN THE SAME SLOT: the response holds different records, and every field of
//   those records then differs - on /api/v1/admin/financial/invoices, including money. That is
//   declared sort-semantics breakage exactly as 57/63/64 are, and it IS held pending its fix
//   ticket (72: a deterministic second key after invoiceDate), whose re-run deletes the classes.
//
// The test is the RESPONSE, not the word "tie": same rows in another order is not held; different
// rows in the same slot is.
export const countsAsCovered = (route, { isServing, isRuledCounted, isHeld }) =>
  (isServing || isRuledCounted) && !isHeld;

if (process.argv.includes("--self-test")) {
  const cases = [
    [[200, 200], true],
    [[200, 500], false],
    [[500, 200], false],
    [[403, 400], false],
    [[404, 404], true],
    [[500, 500], true], // agreement on a 5xx is preserved (broken) behaviour; counted separately
    [undefined, true],  // old reports without statuses keep their standing
  ];
  for (const [input, want] of cases) {
    if (requestStatusesAgree(input) !== want) {
      console.error("SELF-TEST FAIL:", JSON.stringify(input), "want", want);
      process.exit(1);
    }
  }
  const ruledCases = [
    [{ inPass: true,  isServing: false, isRuled: true  }, true],  // ruled, compared, mismatched: counts
    [{ inPass: false, isServing: false, isRuled: true  }, false], // ruled but never in a PASS report: not coverage
    [{ inPass: true,  isServing: true,  isRuled: true  }, false], // serving needs no ruling
    [{ inPass: true,  isServing: false, isRuled: false }, false], // mismatched without a ruling: never
  ];
  for (const [input, want] of ruledCases) {
    if (countsAsOwnerRuled("r", input) !== want) {
      console.error("SELF-TEST FAIL (ruled):", JSON.stringify(input), "want", want);
      process.exit(1);
    }
  }
  const heldCases = [
    [{ isServing: true,  isRuledCounted: false, isHeld: false }, true],  // clean route counts
    [{ isServing: true,  isRuledCounted: false, isHeld: true  }, false], // held: declared sort-semantics breakage
    [{ isServing: false, isRuledCounted: true,  isHeld: false }, true],  // owner-ruled counts
    [{ isServing: false, isRuledCounted: true,  isHeld: true  }, false], // held beats ruled
    [{ isServing: false, isRuledCounted: false, isHeld: false }, false], // neither: never
  ];
  for (const [input, want] of heldCases) {
    if (countsAsCovered("r", input) !== want) {
      console.error("SELF-TEST FAIL (held):", JSON.stringify(input), "want", want);
      process.exit(1);
    }
  }
  console.log("self-test PASS (" + (cases.length + ruledCases.length + heldCases.length) + " cases)");
  process.exit(0);
}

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
    // A listed report that cannot be read or parsed is a FAILURE, not a skip: a gate that
    // silently drops reports can answer green on a partial read (found 2 Dec: "Filename too
    // long" without core.longpaths dropped 2 reports per ref and the gate still exited 0).
    try { rep = JSON.parse(git("show", `${ref}:${f}`)); }
    catch (e) {
      console.error(`FATAL: cannot read or parse ${ref}:${f} - ${String(e.message || e).split("\n")[0]}`);
      console.error("The union would be computed on a partial read. Fix the cause (core.longpaths?) and re-run.");
      process.exit(3);
    }
    verdicts.push(rep.verdict ?? "?");
    const routes = new Set();
    const routeClean = new Map();   // route -> every request's statuses agree in THIS report
    const routeWorst = new Map();   // route -> highest agreed status (5xx detection)
    for (const p of rep.perRequest ?? []) {
      if (!p.route) continue;
      routes.add(p.route);
      const agree = requestStatusesAgree(p.status);
      routeClean.set(p.route, (routeClean.get(p.route) ?? true) && agree);
      const code = Array.isArray(p.status) ? p.status[1] : 200;
      routeWorst.set(p.route, Math.max(routeWorst.get(p.route) ?? 0, code));
    }
    if (!routes.size) for (const r of rep.routeTable?.readRoutes ?? []) { routes.add(r); routeClean.set(r, true); routeWorst.set(r, 200); }
    for (const r of routes) {
      laneRoutes.add(r);
      all.add(r);
      if (rep.verdict === "PASS") {
        lanePass.add(r); passOnly.add(r);
        if (routeClean.get(r)) {
          identical.add(r);
          if ((routeWorst.get(r) ?? 0) < 500) serving.add(r);
        }
      }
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

// Owner-ruled differences: read from the working tree (rulings are global facts, not per-ref).
let ruled = new Set();
try {
  const { readFileSync } = await import("node:fs");
  const file = JSON.parse(readFileSync(new URL("./owner-ruled-differences.json", import.meta.url), "utf8"));
  ruled = new Set((file.rulings ?? []).map((r) => r.route));
} catch { /* no rulings file: nothing is ruled */ }
const ruledCounted = [...ruled].filter((r) =>
  countsAsOwnerRuled(r, { inPass: passOnly.has(r), isServing: serving.has(r), isRuled: true }));

// Held routes: declared sort-semantics breakage (tickets 57/63/64/72 - see countsAsCovered above
// for which ties are held and which are not).
let held = new Set();
try {
  const { readFileSync } = await import("node:fs");
  const file = JSON.parse(readFileSync(new URL("./held-routes.json", import.meta.url), "utf8"));
  held = new Set((file.holds ?? []).map((h) => h.route));
} catch { /* no holds file: nothing is held */ }
const ruledSet = new Set(ruledCounted);
const coveredRoutes = [...new Set([...serving, ...ruledSet])].filter((r) =>
  countsAsCovered(r, { isServing: serving.has(r), isRuledCounted: ruledSet.has(r), isHeld: held.has(r) }));
const heldOut = [...held].filter((r) => serving.has(r) || ruledSet.has(r));

console.log("\nDISTINCT routes in any committed report:      ", all.size);
console.log("DISTINCT routes in a committed PASS report:   ", passOnly.size, " (report-level; overcounts declared breakage)");
/*
 * --covered-routes=<file> (ticket 64): WRITE THE SET, not only its size. Every figure below is a
 * count, so a question like "is THIS route covered?" could only be answered by re-deriving the
 * doctrine somewhere else - and a second copy of a doctrine is a second chance to get it wrong.
 * Opt-in and output-only: without the flag nothing is written and nothing changes.
 */
{
  const flag = process.argv.find((a) => a.startsWith("--covered-routes="));
  if (flag) {
    const out = flag.slice("--covered-routes=".length);
    writeFileSync(
      out,
      JSON.stringify(
        {
          gate: "coverage-across-refs",
          takenAt: new Date().toISOString(),
          counts: { answeringIdentically: serving.size, ownerRuledCounted: ruledCounted.length, held: heldOut.length, covered: coveredRoutes.length },
          coveredRoutes: [...coveredRoutes].sort(),
          answeringIdentically: [...serving].sort(),
          heldOut: [...heldOut].sort(),
          ownerRuledCounted: [...ruledCounted].sort(),
        },
        null,
        2,
      ) + String.fromCharCode(10),
    );
    console.log(`covered-route set written to ${out}`);
  }
}
console.log("DISTINCT routes ANSWERING IDENTICALLY:        ", serving.size, " (statuses agree, and no 5xx, in some PASS report)");
console.log("  agreed only on a 5xx (excluded):            ", identical.size - serving.size, " (faithfully broken - each needs an owner ruling, like PR #16)");
console.log("owner-ruled differences counted:              ", ruledCounted.length, " of", ruled.size, "ruled (scripts/owner-ruled-differences.json; counts only with a committed PASS report)");
console.log("held on fix tickets (excluded):               ", heldOut.length, " of", held.size, "listed (scripts/held-routes.json; declared sort semantics - enum/NULL/collation/no-total-order-under-paging, tickets 57/63/64/72)");
console.log("COVERED (identical + owner-ruled - held):     ", coveredRoutes.length, " <- the coverage number");
console.log("counted by report-level PASS but never status-clean:", passOnly.size - identical.size);
console.log("sum of per-lane PASS counts (double-counted): ", rows.reduce((a, r) => a + r.pass, 0));
