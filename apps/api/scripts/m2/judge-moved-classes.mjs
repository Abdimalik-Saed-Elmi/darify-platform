#!/usr/bin/env node
/*
 * M2 — WHY DID A DECLARED CLASS MOVE? The four explanations, separated by measurement.
 *
 * Three re-takes in a row have now ended on `class(es) moved` and each one spent its cycle arguing
 * about which explanation it was. The explanations are not equally interesting and three of them
 * are cheap to rule out, so this is the reasoning as a tool, reading every fact BY FIELD NAME out
 * of the comparator's own JSON reports:
 *
 *   NOT_THE_DECLARATION  judgement.unexpected > 0, or coverage.unplanned/foreign non-empty. An
 *                        undeclared difference, or a route that went uncompared, OUTRANKS every
 *                        aging declaration and the moved classes are not the story.
 *   NONDETERMINISTIC     the same class has a different foundSha in two runs against the SAME two
 *                        databases. Then nothing about the declaration is being measured at all.
 *   INDEX_KEYED          every moved class's member keys carry an ARRAY INDEX (`/data/14/balance`)
 *                        and the two runs agree on the foundSha. The difference is the same
 *                        difference at a different address: the class pins an OBSERVATION of one
 *                        pair of databases, which a correctly built pair is free to contradict.
 *                        This is the owner's ruling I one level deeper — I ruled on `(order)`
 *                        classes, and a value class whose member key contains an index has the
 *                        same defect.
 *   UNEXPLAINED          anything else. It is not a weaker version of the above; it is the answer
 *                        that earns a human.
 *
 * TWO RUNS ARE REQUIRED and that is deliberate: a single run cannot separate NONDETERMINISTIC from
 * INDEX_KEYED, and a judge that cannot tell them apart would answer confidently about the wrong
 * one. Both reports must name the same lane, or this cannot answer.
 *
 *   node scripts/m2/judge-moved-classes.mjs --run1=<report.json> --run2=<report.json> [--out=<p>]
 *   node scripts/m2/judge-moved-classes.mjs --prove
 *
 * Exit: 0 the verdict is INDEX_KEYED and nothing outranks it · 1 the verdict is NOT_THE_DECLARATION,
 * NONDETERMINISTIC or UNEXPLAINED · 2 it could not answer. 2 is never a verdict, and exit 0 does
 * NOT say the lane passes — the lane's own FAIL stands either way.
 */
import fs from "node:fs";

// =================================================================================================
// THE JUDGE. One pure function over two already-parsed reports. No I/O, no clock, no process.exit,
// so --prove can hand it synthetic facts and read the verdict a real run gets.
// =================================================================================================

const INDEX_IN_MEMBER = /\/\d+(\/|$)/;

/** @param {{lane?: string, coverage?: object, judgement?: object}} r1 @param {object} r2 */
export function judge(r1, r2) {
  const problems = [];
  for (const [n, r] of [
    ["run1", r1],
    ["run2", r2],
  ]) {
    if (!r || typeof r !== "object") problems.push(`${n} is not an object`);
    else if (!r.judgement || typeof r.judgement !== "object") problems.push(`${n} carries no judgement`);
    else if (!Array.isArray(r.judgement.classesChanged)) problems.push(`${n}.judgement.classesChanged is not an array`);
  }
  if (problems.length) return { verdict: "CANNOT ANSWER", problems, movedClasses: null };
  if ((r1.lane || "?") !== (r2.lane || "?"))
    return {
      verdict: "CANNOT ANSWER",
      problems: [`the two reports are different lanes: ${r1.lane} and ${r2.lane}`],
      movedClasses: null,
    };

  const a = r1.judgement.classesChanged;
  const b = r2.judgement.classesChanged;
  const out = {
    verdict: "",
    lane: r1.lane || "?",
    movedClasses: a.length,
    movedClassesRun2: b.length,
    undeclared: num(r1.judgement.unexpected) + num(r2.judgement.unexpected),
    unplanned: len(r1.coverage && r1.coverage.unplanned) + len(r2.coverage && r2.coverage.unplanned),
    foreign: len(r1.coverage && r1.coverage.foreign) + len(r2.coverage && r2.coverage.foreign),
    reproducedAcrossRuns: 0,
    notReproduced: [],
    indexKeyed: 0,
    notIndexKeyed: [],
    routes: {},
    grew: 0,
    shrank: 0,
    sameCountDifferentContent: 0,
  };

  // 1. does anything outrank the moved classes?
  if (out.undeclared > 0 || out.unplanned > 0 || out.foreign > 0) {
    out.verdict = "NOT_THE_DECLARATION";
    return out;
  }
  if (a.length === 0) {
    out.verdict = "UNEXPLAINED";
    out.problems = ["no class moved in run 1, so there is nothing to explain"];
    return out;
  }

  // 2. the two runs, against the same two databases, on the same class
  const byName = new Map(b.map((c) => [c.name, c]));
  for (const c of a) {
    const d = byName.get(c.name);
    if (d && d.foundSha === c.foundSha && d.recordedSha === c.recordedSha) out.reproducedAcrossRuns += 1;
    else out.notReproduced.push(c.name);

    // 3. is every member key index-keyed?
    const members = Array.isArray(c.added) ? c.added : [];
    const indexed = members.length > 0 && members.every((m) => INDEX_IN_MEMBER.test(String(m)));
    if (indexed) out.indexKeyed += 1;
    else out.notIndexKeyed.push(c.name);

    const route = String(c.name).split(" ")[1] || "(unnamed)";
    out.routes[route] = (out.routes[route] || 0) + 1;
    const rec = num(c.recordedMembers);
    const fnd = num(c.foundMembers);
    if (fnd > rec) out.grew += 1;
    else if (fnd < rec) out.shrank += 1;
    else out.sameCountDifferentContent += 1;
  }

  if (out.notReproduced.length > 0) out.verdict = "NONDETERMINISTIC";
  else if (out.indexKeyed === a.length) out.verdict = "INDEX_KEYED";
  else out.verdict = "UNEXPLAINED";
  return out;
}

const num = (v) => (typeof v === "number" ? v : Array.isArray(v) ? v.length : 0);
const len = (v) => (Array.isArray(v) ? v.length : 0);

// =================================================================================================
// --prove: synthetic fact-sets through the SAME judge() a real run uses.
// =================================================================================================

function prove() {
  const cls = (name, foundSha, added, rec = 1, fnd = 1) => ({
    name,
    recordedSha: "rec",
    foundSha,
    recordedMembers: rec,
    foundMembers: fnd,
    added,
  });
  const rep = (classesChanged, extra = {}) => ({
    lane: "L",
    coverage: { unplanned: [], foreign: [] },
    judgement: { unexpected: 0, classesChanged, ...extra.judgement },
    ...extra,
  });
  const indexed = ["GET /r | plan | /data/14/balance"];
  const named = ["GET /r | plan | /data/abc/balance"];

  const cases = [
    ["an index-keyed class reproduced in both runs is INDEX_KEYED", rep([cls("GET /r /data/[]/balance", "f", indexed)]), rep([cls("GET /r /data/[]/balance", "f", indexed)]), "INDEX_KEYED"],
    ["a different foundSha in run 2 is NONDETERMINISTIC and never INDEX_KEYED", rep([cls("GET /r /data/[]/balance", "f", indexed)]), rep([cls("GET /r /data/[]/balance", "OTHER", indexed)]), "NONDETERMINISTIC"],
    ["a class missing from run 2 is NONDETERMINISTIC, not a pass", rep([cls("GET /r /data/[]/balance", "f", indexed)]), rep([]), "NONDETERMINISTIC"],
    ["ONE undeclared difference outranks every moved class", rep([cls("GET /r /data/[]/balance", "f", indexed)], { judgement: { unexpected: 1, classesChanged: [cls("GET /r /data/[]/balance", "f", indexed)] } }), rep([cls("GET /r /data/[]/balance", "f", indexed)]), "NOT_THE_DECLARATION"],
    ["an uncompared read route outranks it too", { lane: "L", coverage: { unplanned: ["GET /x"], foreign: [] }, judgement: { unexpected: 0, classesChanged: [cls("GET /r /data/[]/balance", "f", indexed)] } }, rep([cls("GET /r /data/[]/balance", "f", indexed)]), "NOT_THE_DECLARATION"],
    ["a plan for a route not served outranks it too", { lane: "L", coverage: { unplanned: [], foreign: ["GET /y"] }, judgement: { unexpected: 0, classesChanged: [cls("GET /r /data/[]/balance", "f", indexed)] } }, rep([cls("GET /r /data/[]/balance", "f", indexed)]), "NOT_THE_DECLARATION"],
    ["a member key with NO index is UNEXPLAINED - the negative control", rep([cls("GET /r /data/[]/balance", "f", named)]), rep([cls("GET /r /data/[]/balance", "f", named)]), "UNEXPLAINED"],
    ["one of two classes not index-keyed is UNEXPLAINED, not a majority vote", rep([cls("GET /r /a", "f", indexed), cls("GET /r /b", "g", named)]), rep([cls("GET /r /a", "f", indexed), cls("GET /r /b", "g", named)]), "UNEXPLAINED"],
    ["a class with NO recorded members is UNEXPLAINED: an empty list satisfies 'every' vacuously", rep([cls("GET /r /a", "f", [])]), rep([cls("GET /r /a", "f", [])]), "UNEXPLAINED"],
    ["no class moved at all is UNEXPLAINED and never INDEX_KEYED", rep([]), rep([]), "UNEXPLAINED"],
    ["two different lanes CANNOT ANSWER", { lane: "A", judgement: { classesChanged: [] } }, { lane: "B", judgement: { classesChanged: [] } }, "CANNOT ANSWER"],
    ["a report with no judgement CANNOT ANSWER", {}, rep([]), "CANNOT ANSWER"],
    ["classesChanged that is not an array CANNOT ANSWER", { lane: "L", judgement: { classesChanged: "40" } }, rep([]), "CANNOT ANSWER"],
  ];

  let bad = 0;
  const results = [];
  for (const [what, r1, r2, want] of cases) {
    const got = judge(r1, r2).verdict;
    const ok = got === want;
    if (!ok) bad += 1;
    results.push({ what, want, got, ok });
    console.log(`${ok ? "as wanted" : "WRONG   "}  ${want.padEnd(20)} ${what}${ok ? "" : `  (got ${got})`}`);
  }
  const report = { gate: "judge-moved-classes --prove", cases: cases.length, asWanted: cases.length - bad, results };
  const outPath = (process.argv.find((a) => a.startsWith("--out=")) || "").slice("--out=".length);
  if (outPath) fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\n${cases.length - bad} of ${cases.length} as wanted`);
  process.exit(bad === 0 ? 0 : 1);
}

// =================================================================================================

const flag = (n) => {
  const hit = process.argv.slice(2).find((a) => a.startsWith(`--${n}=`));
  return hit ? hit.slice(`--${n}=`.length) : "";
};

if (process.argv.includes("--prove")) prove();

const p1 = flag("run1");
const p2 = flag("run2");
if (!p1 || !p2) {
  console.error("judge-moved-classes CANNOT ANSWER: --run1=<report.json> and --run2=<report.json> are both required");
  process.exit(2);
}
let r1;
let r2;
try {
  r1 = JSON.parse(fs.readFileSync(p1, "utf8"));
  r2 = JSON.parse(fs.readFileSync(p2, "utf8"));
} catch (e) {
  console.error(`judge-moved-classes CANNOT ANSWER: ${e.message}`);
  process.exit(2);
}

const result = judge(r1, r2);
const outPath = flag("out");
if (outPath) fs.writeFileSync(outPath, `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result, null, 2));
if (result.verdict === "CANNOT ANSWER") process.exit(2);
process.exit(result.verdict === "INDEX_KEYED" ? 0 : 1);
