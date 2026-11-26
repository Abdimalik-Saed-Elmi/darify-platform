#!/usr/bin/env node
/*
 * M2 — WHY A LANE'S DECLARATION MOVED, judged rather than narrated.
 *
 * The question this answers. `run-comparator-accounting.sh` re-run on 26 Nov against freshly
 * migrated databases exits 1 with report verdict FAIL, and the whole of the FAIL is
 * `judgement.classesChanged`: four declared difference classes whose recorded content hash no
 * longer matches what the run found. 0 unexpected, 0 stale, 0 unhashed, 27 of 27 routes compared.
 * "The declaration moved" has three candidate explanations and they are not the same thing:
 *
 *   1. EXPIRED_BY_DAY   - the class contains a member whose own difference content embeds the day
 *                         the run happened. A hash over content that contains the current date
 *                         CANNOT match on any later day: the declaration expired at midnight, and
 *                         nothing about the port, the data or the machine changed.
 *   2. NONDETERMINISTIC - the content is not even stable within one day: two runs against the SAME
 *                         databases disagree with each other. A declaration over that can never be
 *                         re-verified at all.
 *   3. UNEXPLAINED      - it moved, it is stable today, and no member carries today's date. That is
 *                         a real behaviour change and it is the one that must not be waved through.
 *
 * Only (1) is a property of the declaration's own shape. (2) and (3) are findings about the system.
 * THE DISTINCTION IS THE DELIVERABLE, and it is why this is a judge and not a paragraph.
 *
 * DISCIPLINE, taken from this project's own standing rules:
 *   - the verdict is this process's EXIT CODE plus a JSON report; neither is grepped out of prose;
 *   - every fact is read BY FIELD NAME out of the comparator's own JSON reports. Nothing is read
 *     from a log, and a report that is missing or is not JSON is CANNOT-ANSWER (2), never a verdict;
 *   - `--today` must be given explicitly. A judge that reads the clock to decide whether a hash
 *     expired yesterday is the same defect it is judging: a number nobody chose;
 *   - `--prove` runs synthetic fact-sets through THE SAME `judge()` the real run uses, including a
 *     negative control (a member carrying only YESTERDAY's date is NOT an explanation for a hash
 *     that moved today) and a case where no report exists at all;
 *   - `collect()` is where 02:18's lesson lives: a gate proved only through its pure judge is
 *     proved only where it is pure. So `--prove` also runs two arms through `collect()` itself
 *     against real files on disk.
 *
 * Exit codes:
 *   0 = every moved declaration is EXPIRED_BY_DAY — the declarations aged, the system did not move.
 *   1 = at least one moved declaration is NONDETERMINISTIC or UNEXPLAINED.
 *   2 = it could not answer.
 *
 * NOTE ON WHAT EXIT 0 DOES AND DOES NOT MEAN: it does not say the lane passes. The lane's own gate
 * says FAIL and that verdict stands. It says only that the cause of that FAIL is in the
 * declaration's shape, which is a decision for a reviewer who did not write it.
 *
 *   node scripts/m2/judge-stale-declarations.mjs --report=<run1.json> --report2=<run2.json> \
 *        --today=YYYY-MM-DD [--report-out=<path>]
 *   node scripts/m2/judge-stale-declarations.mjs --prove [--report-out=<path>]
 */
import fs from "node:fs";
import path from "node:path";

const argv = process.argv.slice(2);
const flag = (n) => {
  const hit = argv.find((a) => a.startsWith(`--${n}=`));
  return hit ? hit.slice(`--${n}=`.length) : null;
};

// =================================================================================================
// THE PURE JUDGE. Facts in, verdict out. No file system, no clock, no network.
// =================================================================================================
/**
 * @param {{today: string|null, unexpected: number|null, stale: number|null,
 *          comparedRoutes: number|null, plannedRoutes: number|null,
 *          classes: Array<{name: string, recordedSha: string, foundSha: string,
 *                          foundShaSecondRun: string|null,
 *                          members: Array<{name: string, datesInContent: string[]}>}>}} facts
 */
export function judge(facts) {
  const cannot = (why) => ({ verdict: "CANNOT_ANSWER", exit: 2, why, classes: [] });

  if (!facts || typeof facts !== "object") return cannot("no facts were given");
  if (typeof facts.today !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(facts.today)) {
    return cannot("--today was not given as YYYY-MM-DD; a judge that reads the clock to decide whether a hash expired is the defect it is judging");
  }
  if (!Array.isArray(facts.classes)) return cannot("the report gave no classesChanged array");
  if (facts.unexpected === null || facts.stale === null) {
    return cannot("the report does not state judgement.unexpected and judgement.stale, so a moved declaration cannot be separated from an undeclared difference");
  }
  if (facts.comparedRoutes === null) return cannot("the report does not state how many routes were compared");

  const classes = facts.classes.map((c) => {
    if (!c.recordedSha || !c.foundSha) {
      return { name: c.name, state: "CANNOT_ANSWER", why: "a class with no recorded or found hash states nothing" };
    }
    if (c.recordedSha === c.foundSha) {
      return { name: c.name, state: "NOT_MOVED", why: "the recorded hash and the found hash are equal" };
    }
    if (c.foundShaSecondRun === null) {
      return { name: c.name, state: "CANNOT_ANSWER", why: "no second run against the same databases, so stable-today cannot be separated from nondeterministic" };
    }
    if (c.foundShaSecondRun !== c.foundSha) {
      return {
        name: c.name,
        state: "NONDETERMINISTIC",
        why: "two runs against the SAME databases produced two different hashes, so no declaration over this content can ever be re-verified",
      };
    }
    const carriers = (c.members || []).filter((m) => (m.datesInContent || []).includes(facts.today));
    if (carriers.length === 0) {
      return {
        name: c.name,
        state: "UNEXPLAINED",
        why: "the hash moved, it is stable today, and no member's content carries today's date - so this is a behaviour change and not an expiring declaration",
      };
    }
    return {
      name: c.name,
      state: "EXPIRED_BY_DAY",
      why: `a hash over content containing ${facts.today} cannot match a hash recorded on any other day`,
      carriers: carriers.map((m) => m.name),
    };
  });

  const moved = classes.filter((c) => c.state !== "NOT_MOVED");
  const bad = classes.filter((c) => c.state === "NONDETERMINISTIC" || c.state === "UNEXPLAINED");
  const unanswerable = classes.filter((c) => c.state === "CANNOT_ANSWER");

  if (unanswerable.length > 0) {
    return { verdict: "CANNOT_ANSWER", exit: 2, why: `${unanswerable.length} class(es) state nothing: ${unanswerable[0].why}`, classes };
  }
  if (facts.unexpected > 0) {
    return { verdict: "NOT_THE_DECLARATION", exit: 1, why: `${facts.unexpected} UNDECLARED difference(s): the FAIL is not about declarations aging`, classes };
  }
  if (bad.length > 0) {
    return {
      verdict: "NOT_EXPLAINED_BY_THE_DAY",
      exit: 1,
      why: `${bad.length} of ${moved.length} moved class(es) are not explained by the day: ${bad.map((c) => `${c.name} [${c.state}]`).join("; ")}`,
      classes,
    };
  }
  if (moved.length === 0) {
    return { verdict: "NOTHING_MOVED", exit: 0, why: "no declared class moved", classes };
  }
  return {
    verdict: "EXPIRED_BY_DAY",
    exit: 0,
    why: `all ${moved.length} moved class(es) carry today's date (${facts.today}) in their own content, so the declaration expired rather than the system moving`,
    classes,
  };
}

// =================================================================================================
// COLLECT. Reads the comparator's OWN JSON reports, by field name. Never a log, never prose.
// =================================================================================================
/*
 * A date inside a difference's content. The trailing `\b` this started with was a DEFECT and the
 * prove arm through `collect()` caught it: every date in this system's bodies is an ISO instant
 * (`2026-11-26T21:00:00.996Z`), so a word boundary after the day never matches and the judge saw no
 * dates at all. Leading and trailing guards are therefore "not another digit", not word boundaries.
 */
const DATE_IN_CONTENT = /(?<!\d)2\d{3}-\d{2}-\d{2}(?!\d)/g;

export function collect({ reportPath, report2Path, today }) {
  const readJson = (p, what) => {
    if (!p) return { error: `${what} was not given` };
    if (!fs.existsSync(p)) return { error: `${what} does not exist at ${p} - a report that is not there is not a verdict` };
    try {
      return { value: JSON.parse(fs.readFileSync(p, "utf8")) };
    } catch (e) {
      return { error: `${what} at ${p} is not JSON (${e.message}), so it states no verdict` };
    }
  };

  const a = readJson(reportPath, "the comparator report");
  if (a.error) return { error: a.error };
  const b = report2Path ? readJson(report2Path, "the second comparator report") : { value: null };
  if (b.error) return { error: b.error };

  const r1 = a.value;
  const r2 = b.value;
  if (r2 && r1.lane !== r2.lane) {
    return { error: `the two reports are different lanes (${r1.lane} vs ${r2.lane}), so they cannot be two runs of one thing` };
  }

  const changed = Array.isArray(r1?.judgement?.classesChanged) ? r1.judgement.classesChanged : null;
  if (changed === null) return { error: "the report has no judgement.classesChanged array" };

  const secondBySha = new Map(
    (r2 && Array.isArray(r2?.judgement?.classesChanged) ? r2.judgement.classesChanged : []).map((c) => [c.name, c.foundSha]),
  );

  // Every member's own difference content, by field name out of `differences[]`.
  const diffs = Array.isArray(r1.differences) ? r1.differences : [];
  const classOfMember = (key) => {
    // a difference key is `<route> | <member name> | <pointer>`; the class is route + pointer.
    const parts = String(key).split("|").map((s) => s.trim());
    if (parts.length < 3) return null;
    return { className: `${parts[0]} ${parts[parts.length - 1]}`, memberName: parts.slice(1, -1).join(" | ") };
  };

  const membersByClass = new Map();
  for (const d of diffs) {
    const split = classOfMember(d.key);
    if (!split) continue;
    const content = JSON.stringify({ left: d.left, right: d.right });
    const dates = [...new Set(content.match(DATE_IN_CONTENT) || [])];
    if (!membersByClass.has(split.className)) membersByClass.set(split.className, []);
    membersByClass.get(split.className).push({ name: split.memberName, datesInContent: dates });
  }

  return {
    facts: {
      today,
      lane: r1.lane ?? null,
      verdictInReport: r1.verdict ?? null,
      takenAt: r1.takenAt ?? null,
      takenAtSecondRun: r2?.takenAt ?? null,
      unexpected: Array.isArray(r1?.judgement?.unexpected) ? r1.judgement.unexpected.length : null,
      stale: Array.isArray(r1?.judgement?.stale) ? r1.judgement.stale.length : null,
      comparedRoutes: Array.isArray(r1?.routeTable?.readRoutes) ? r1.routeTable.readRoutes.length : (r1?.coverage?.comparisons ?? null),
      plannedRoutes: r1?.coverage?.comparisons ?? null,
      coverageOk: r1?.coverage?.ok ?? null,
      classes: changed.map((c) => ({
        name: c.name,
        recordedSha: c.recordedSha ?? null,
        foundSha: c.foundSha ?? null,
        foundShaSecondRun: r2 ? (secondBySha.get(c.name) ?? null) : null,
        members: membersByClass.get(c.name) || [],
      })),
    },
  };
}

// =================================================================================================
// PROVE. The same judge(), fed facts nobody measured, plus two arms through collect() itself.
// =================================================================================================
function prove() {
  const arms = [];
  const want = (name, got, wantVerdict, wantExit) =>
    arms.push({ arm: name, wanted: `${wantVerdict}/${wantExit}`, got: `${got.verdict}/${got.exit}`, ok: got.verdict === wantVerdict && got.exit === wantExit, why: got.why });

  const cls = (over) => ({
    name: "GET /x /data",
    recordedSha: "aaa",
    foundSha: "bbb",
    foundShaSecondRun: "bbb",
    members: [{ name: "no dates (TODAY)", datesInContent: ["2026-11-26"] }],
    ...over,
  });
  const base = { today: "2026-11-26", unexpected: 0, stale: 0, comparedRoutes: 27, plannedRoutes: 210, classes: [] };

  want("a moved class whose member carries TODAY is the declaration expiring", judge({ ...base, classes: [cls({})] }), "EXPIRED_BY_DAY", 0);
  want("NEGATIVE CONTROL: a member carrying only YESTERDAY's date explains nothing",
    judge({ ...base, classes: [cls({ members: [{ name: "no dates", datesInContent: ["2026-11-25"] }] })] }), "NOT_EXPLAINED_BY_THE_DAY", 1);
  want("a class whose two runs disagree is NONDETERMINISTIC, not expiring",
    judge({ ...base, classes: [cls({ foundShaSecondRun: "ccc" })] }), "NOT_EXPLAINED_BY_THE_DAY", 1);
  want("a class with no date in any member is a behaviour change",
    judge({ ...base, classes: [cls({ members: [{ name: "m", datesInContent: [] }] })] }), "NOT_EXPLAINED_BY_THE_DAY", 1);
  want("one undeclared difference outranks every aging declaration",
    judge({ ...base, unexpected: 1, classes: [cls({})] }), "NOT_THE_DECLARATION", 1);
  want("no second run means stable-today cannot be separated from nondeterministic",
    judge({ ...base, classes: [cls({ foundShaSecondRun: null })] }), "CANNOT_ANSWER", 2);
  want("a class with no recorded hash states nothing",
    judge({ ...base, classes: [cls({ recordedSha: null })] }), "CANNOT_ANSWER", 2);
  want("no --today is refused: a judge must not read the clock to date an expiry",
    judge({ ...base, today: null, classes: [cls({})] }), "CANNOT_ANSWER", 2);
  want("a judge given no unexpected/stale counts cannot separate aging from undeclared",
    judge({ ...base, unexpected: null, classes: [cls({})] }), "CANNOT_ANSWER", 2);
  want("nothing moved is not the same answer as expired",
    judge({ ...base, classes: [cls({ foundSha: "aaa", foundShaSecondRun: "aaa" })] }), "NOTHING_MOVED", 0);
  want("TODAY must be a date and not a word",
    judge({ ...base, today: "today", classes: [cls({})] }), "CANNOT_ANSWER", 2);
  want("four moved classes, every one carrying today, is one answer and not four",
    judge({ ...base, classes: [cls({ name: "a" }), cls({ name: "b" }), cls({ name: "c" }), cls({ name: "d" })] }), "EXPIRED_BY_DAY", 0);
  want("one of four unexplained reddens the whole answer",
    judge({ ...base, classes: [cls({ name: "a" }), cls({ name: "b" }), cls({ name: "c" }), cls({ name: "d", members: [{ name: "m", datesInContent: [] }] })] }), "NOT_EXPLAINED_BY_THE_DAY", 1);
  want("no classes and no movement is NOTHING_MOVED", judge({ ...base, classes: [] }), "NOTHING_MOVED", 0);

  // --- through collect(), against real files, because a pure judge is proved only where it is pure
  const tmp = fs.mkdtempSync(path.join(process.env.TEMP || "/tmp", "judge-stale-"));
  try {
    const missing = collect({ reportPath: path.join(tmp, "nope.json"), report2Path: null, today: "2026-11-26" });
    arms.push({ arm: "collect(): a report that is not on disk is CANNOT-ANSWER and never a verdict", wanted: "error", got: missing.error ? "error" : "facts", ok: Boolean(missing.error), why: missing.error || "it returned facts for a file that does not exist" });

    const notJson = path.join(tmp, "bad.json");
    fs.writeFileSync(notJson, "M2-ACCT-COMPARATOR-FAIL: this is prose, not a report\n");
    const broken = collect({ reportPath: notJson, report2Path: null, today: "2026-11-26" });
    arms.push({ arm: "collect(): prose where a report should be is CANNOT-ANSWER", wanted: "error", got: broken.error ? "error" : "facts", ok: Boolean(broken.error), why: broken.error || "it read a verdict out of prose" });

    const laneA = path.join(tmp, "a.json");
    const laneB = path.join(tmp, "b.json");
    const skeleton = (lane) => JSON.stringify({ lane, verdict: "FAIL", takenAt: "x", judgement: { classesChanged: [], unexpected: [], stale: [] }, differences: [], coverage: { ok: true, comparisons: 1 }, routeTable: { readRoutes: [] } });
    fs.writeFileSync(laneA, skeleton("m2-accounting"));
    fs.writeFileSync(laneB, skeleton("m2-core-admin"));
    const mixed = collect({ reportPath: laneA, report2Path: laneB, today: "2026-11-26" });
    arms.push({ arm: "collect(): two DIFFERENT lanes are not two runs of one thing", wanted: "error", got: mixed.error ? "error" : "facts", ok: Boolean(mixed.error), why: mixed.error || "it accepted two lanes as a repeat run" });

    // and one arm that proves collect() really extracts a member's date out of `differences[]`
    const withDate = path.join(tmp, "c.json");
    fs.writeFileSync(withDate, JSON.stringify({
      lane: "m2-accounting", verdict: "FAIL", takenAt: "x",
      judgement: { classesChanged: [{ name: "GET /r /data", recordedSha: "aaa", foundSha: "bbb" }], unexpected: [], stale: [] },
      differences: [{ key: "GET /r | no dates (TODAY) | /data", left: { asOf: "2026-11-26T21:00:00.000Z" }, right: null }],
      coverage: { ok: true, comparisons: 1 }, routeTable: { readRoutes: ["GET /r"] },
    }));
    const got = collect({ reportPath: withDate, report2Path: withDate, today: "2026-11-26" });
    const carried = got.facts?.classes?.[0]?.members?.[0]?.datesInContent || [];
    arms.push({ arm: "collect(): the date is read out of the member's CONTENT, by field name", wanted: "2026-11-26", got: carried.join(","), ok: carried.includes("2026-11-26"), why: "left/right of the difference, not the log" });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  const passed = arms.filter((a) => a.ok).length;
  return { gate: "m2-judge-stale-declarations-prove", arms, armsTotal: arms.length, armsAsWanted: passed, verdict: passed === arms.length ? "PASS" : "FAIL", exit: passed === arms.length ? 0 : 1 };
}

// =================================================================================================
const out = flag("report-out");
const write = (obj) => {
  if (out) {
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    fs.writeFileSync(path.resolve(out), `${JSON.stringify(obj, null, 2)}\n`);
  }
};

if (argv.includes("--prove")) {
  const r = prove();
  write(r);
  for (const a of r.arms) console.log(`${a.ok ? "as wanted" : "NOT AS WANTED"}  ${a.arm}  [wanted ${a.wanted}, got ${a.got}]`);
  console.log(`\n# gate ${r.gate}  ${r.armsAsWanted} of ${r.armsTotal} as wanted  verdict ${r.verdict}`);
  process.exit(r.exit);
}

const got = collect({ reportPath: flag("report"), report2Path: flag("report2"), today: flag("today") });
if (got.error) {
  const r = { gate: "m2-judge-stale-declarations", verdict: "CANNOT_ANSWER", exit: 2, why: got.error };
  write(r);
  console.error(`M2-STALE-DECLARATIONS-CANNOT-ANSWER: ${got.error}`);
  process.exit(2);
}
const verdict = judge(got.facts);
const report = {
  gate: "m2-judge-stale-declarations",
  ran: true,
  lane: got.facts.lane,
  today: got.facts.today,
  theLanesOwnVerdict: got.facts.verdictInReport,
  takenAt: got.facts.takenAt,
  takenAtSecondRun: got.facts.takenAtSecondRun,
  comparedRoutes: got.facts.comparedRoutes,
  comparisons: got.facts.plannedRoutes,
  coverageOk: got.facts.coverageOk,
  undeclaredDifferences: got.facts.unexpected,
  staleDeclarations: got.facts.stale,
  ...verdict,
};
write(report);
console.log(`# lane ${report.lane}  its own verdict ${report.theLanesOwnVerdict}  undeclared ${report.undeclaredDifferences}  stale ${report.staleDeclarations}`);
for (const c of verdict.classes) {
  console.log(`${c.state}  ${c.name}${c.carriers ? `  <- ${c.carriers.join(" ; ")}` : ""}`);
  console.log(`    ${c.why}`);
}
console.log(`\n# verdict ${verdict.verdict}  exit ${verdict.exit}\n# ${verdict.why}`);
process.exit(verdict.exit);
