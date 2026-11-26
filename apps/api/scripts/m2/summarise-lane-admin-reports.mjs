#!/usr/bin/env node
/*
 * M2 (worker `m2-admin-reports`) - THE LANE'S NUMBERS, ASSEMBLED FROM ITS COMMITTED ARTIFACTS.
 *
 * Every figure this lane reports is in a JSON file under docs/docs/findings/M2-admin-reports/ or
 * apps/api/scripts/m2/. This reads those files and writes one summary, so that the headline is
 * COMPUTED from the evidence and cannot drift from it by being retyped. It hashes nothing and
 * judges nothing: a number here is a number an artifact already holds, with the artifact named.
 *
 *   node scripts/m2/summarise-lane-admin-reports.mjs [--out <file>]
 *
 * Exit 0 written - 2 an artifact is missing or two artifacts disagree (named).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..", "..", "..");
const F = path.join(REPO, "docs", "docs", "findings", "M2-admin-reports");
const rel = (p) => path.relative(REPO, p).split(path.sep).join("/");
const cannot = (m) => {
  process.stderr.write(`SUMMARISE-LANE CANNOT ANSWER: ${m}\n`);
  process.exit(2);
};
const read = (p) => {
  if (!fs.existsSync(p)) cannot(`missing artifact: ${rel(p)}`);
  return JSON.parse(fs.readFileSync(p, "utf8"));
};
const argv = process.argv.slice(2);
const OUT = argv.includes("--out") ? argv[argv.indexOf("--out") + 1] : path.join(F, "lane-summary.json");

const reportPaths = ["run1", "run2", "run3-after-the-plants"].map((n) => path.join(F, "comparator", `m2-admin-reports-${n}-comparator-report.json`));
const reports = reportPaths.map(read);
const strip = (r) => JSON.stringify({ ...r, takenAt: 0 });
if (!reports.every((r) => strip(r) === strip(reports[0]))) cannot("the three committed comparator reports are not identical apart from takenAt");
const report = reports[0];

const expected = read(path.join(HERE, "expected-differences-admin-reports.json"));
const depth = read(path.join(F, "comparator", "answer-depth-run1.json"));
const money = read(path.join(HERE, "money-pointers-admin-reports.json"));
const arrays = read(path.join(HERE, "array-rules-admin-reports.json"));
const migrate = read(path.join(F, "migration", "migrate-run2.json"));
const set = read(path.join(HERE, "model-set-admin-reports.json"));

// ---- declared: cause -> routes, classes, differences ---------------------------------------------
const causes = {};
for (const [name, k] of Object.entries(expected.classes)) {
  const route = name.split(" ")[1];
  const c = (causes[k.cause] ??= { routes: new Set(), classes: 0, differences: 0, needsReviewer: k.needsReviewer });
  c.routes.add(route);
  c.classes += 1;
  c.differences += k.members;
}
const declaredRoutes = new Set(Object.values(causes).flatMap((c) => [...c.routes]));
if (declaredRoutes.size !== depth.buckets.DECLARED) cannot(`the declaration covers ${declaredRoutes.size} routes and the depth measurement files ${depth.buckets.DECLARED} as DECLARED`);

const statusOf = {};
for (const r of report.perRequest) (statusOf[r.route] ??= new Set()).add(r.status.join("/"));
const refusedByPostgres = [...declaredRoutes].filter((r) => [...statusOf[r]].includes("200/500")).sort();
const refusedByMongo = [...declaredRoutes].filter((r) => [...statusOf[r]].includes("500/200")).sort();

// ---- the plants -----------------------------------------------------------------------------------
const plants = {};
for (const arm of fs.readdirSync(path.join(F, "plant")).sort()) {
  const p = read(path.join(F, "plant", arm, "3-reddened.json"));
  const failing = read(path.join(F, "plant", arm, "the-failing-run.report.json"));
  const tagOf = new Map(failing.differences.map((d) => [d.key, d.money ?? ""]));
  const undeclared = failing.judgement.unexpected;
  plants[arm] = {
    what: p.arm,
    landed: fs.readFileSync(path.join(F, "plant", arm, "1-plant.txt"), "utf8").trim().split(/\r?\n/),
    failingRunVerdict: failing.verdict,
    reddened: p.reddened,
    moneyTagged: `${p.moneyTagged.differences} of ${p.moneyTagged.of}`,
    taggedBecauseARuledColumn: undeclared.filter((k) => /DERIVED/.test(tagOf.get(k))).length,
    taggedOnlyBecauseDeclaredComputedMoney: undeclared.filter((k) => /^COMPUTED MONEY/.test(tagOf.get(k))).length,
    pointers: p.byPointer.map((r) => `${r.pointer}  x${r.differences}  ${JSON.stringify(r.sample.left)} -> ${JSON.stringify(r.sample.right)}`),
    reverted: fs.readFileSync(path.join(F, "plant", arm, "4-revert.txt"), "utf8").trim().split(/\r?\n/),
  };
}

const writes = {
  acrossTheFirstPass: read(path.join(F, "writes", "diff-first-pass.json")),
  acrossTwoJudgedPasses: read(path.join(F, "writes", "reads-do-not-write.json")),
  afterEveryPlantProbeAndRevert: read(path.join(F, "writes", "everything-is-back.json")),
};
const probe = read(path.join(F, "write-probe", "4-what-one-get-wrote.json"));
const probeBack = read(path.join(F, "write-probe", "7-restored-equals-clean.json"));

const narrowed = Object.entries(arrays.narrowedToMembership).filter(([k]) => !k.startsWith("$"));
const pg = Object.values(migrate.postgresSide.counts).reduce((a, b) => a + b, 0);

const summary = {
  note: "COMPUTED by scripts/m2/summarise-lane-admin-reports.mjs from the committed artifacts named in `from`. A DECLARED DIFFERENCE IS NOT A PASS, and a combined `identical` count is a lie: the split below is by what each answer rested on.",
  lane: report.lane,
  from: {
    comparatorReports: reportPaths.map(rel),
    declaration: rel(path.join(HERE, "expected-differences-admin-reports.json")),
    answerDepth: rel(path.join(F, "comparator", "answer-depth-run1.json")),
    moneyMap: rel(path.join(HERE, "money-pointers-admin-reports.json")),
    arrayDecisions: rel(path.join(HERE, "array-rules-admin-reports.json")),
  },
  headline: {
    readRoutesInTheGroup: report.routeTable.readRoutes.length,
    compared: report.routeTable.readRoutes.length - report.coverage.unplanned.length,
    unreached: report.coverage.unplanned.length,
    identical: {
      answeredOnNonEmpty200sOnBothSides: depth.buckets.ANSWERED + depth.buckets["ANSWERED-IN-PART"],
      ofWhichEvery200Answered: depth.buckets.ANSWERED,
      ofWhichSome200sWereVacuous: depth.buckets["ANSWERED-IN-PART"],
      onlyAsAMatchedError: depth.buckets["MATCHED-ERROR-ONLY"],
      onlyBecauseBothSidesAreEmpty: depth.buckets.EMPTY,
    },
    declaredToAReviewer: depth.buckets.DECLARED,
    ofWhichThePostgresSideAnswers500AndTheBodyWasNeverCompared: refusedByPostgres.length,
    ofWhichTheMongoSideAnswers500: refusedByMongo.length,
  },
  comparator: {
    verdict: report.verdict,
    takenAt: reports.map((r) => r.takenAt),
    theThreeReportsAreIdenticalApartFromTakenAt: true,
    comparisons: report.perRequest.length,
    differences: report.differences.length,
    declaredClasses: Object.keys(expected.classes).length,
    causes: Object.keys(causes).length,
    undeclared: report.judgement.unexpected.length,
    stale: report.judgement.stale.length + report.judgement.classesStale.length,
    changed: report.judgement.changed.length + report.judgement.classesChanged.length,
    staleNormalisationRules: report.staleNormalisationRules.length,
    moneyTaggedDifferences: report.differences.filter((d) => d.money).length,
  },
  routes: Object.fromEntries(
    Object.entries(depth.routes).map(([route, r]) => [
      route,
      { bucket: r.bucket, comparisons: r.comparisons, statuses: [...statusOf[route]].sort(), answered200: r.answered200, vacuous200: r.vacuous200, matchedErrors: r.matchedErrors, recordsPerAnsweredBody: r.recordsPerAnswered, declaredDifferences: r.differences },
    ]),
  ),
  declared: Object.fromEntries(Object.entries(causes).map(([name, c]) => [name, { routes: [...c.routes].sort(), classes: c.classes, differences: c.differences, needsReviewer: c.needsReviewer }])),
  moneyMap: { ...money.completeness, taggedOnOneSideOnly: money.taggedOnOneSideOnly.count },
  plants,
  doTheseGetsWrite: {
    measuredBy: "scripts/m2/measure-both-sides.mjs: every PostgreSQL table and every MongoDB collection, counted and checksummed inside its own database",
    tablesAndCollections: writes.acrossTwoJudgedPasses.measured,
    acrossTheFirstPass: { verdict: writes.acrossTheFirstPass.verdict, moved: writes.acrossTheFirstPass.moved.length },
    acrossTwoJudgedPasses: { verdict: writes.acrossTwoJudgedPasses.verdict, moved: writes.acrossTwoJudgedPasses.moved.length },
    afterEveryPlantProbeAndRevert: { verdict: writes.afterEveryPlantProbeAndRevert.verdict, moved: writes.afterEveryPlantProbeAndRevert.moved.length },
    theProbe: {
      what: "one stock item made unopened on the MongoDB side, then ONE GET /admin/reports/stock-valuation",
      verdict: probe.verdict,
      moved: probe.moved.map((m) => `${m.side} ${m.table}: ${m.change} (${m.before?.rows} -> ${m.after?.rows} rows)`),
      restoredToTheCleanChecksums: probeBack.verdict === "PASS",
    },
  },
  order: {
    narrowedToMembership: narrowed.map(([k]) => k),
    comparedInOrder: arrays.rules.filter((r) => r.kind === "ordered-array").map((r) => `${r.route} ${r.pointer}`),
    pagedOrCutWithNoTiebreak: narrowed.filter(([, v]) => v.pagedWithoutTiebreak).map(([k, v]) => `${k} - ${v.orderedBy}`),
  },
  migration: {
    tables: migrate.tables.length,
    rowsOnThePostgresSide: pg,
    moneyFields: Object.keys(migrate.moneyFields).length,
    scales: [...new Set(Object.values(migrate.moneyFields).map((m) => m.scale))],
    nulledForeignKeys: migrate.nulledForeignKeys,
    unresolvedDiscriminated: migrate.unresolvedDiscriminated,
    sharedIdentity: Object.keys(set.sharedIdentity).filter((k) => !k.startsWith("$")),
  },
};
fs.writeFileSync(OUT, `${JSON.stringify(summary, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(summary.headline, null, 2)}\n-> ${rel(OUT)}\n`);
