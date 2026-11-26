#!/usr/bin/env node
/*
 * M2 (worker `m2-sales-settings`) - THE LANE'S HEADLINE, COMPUTED FROM ITS COMMITTED ARTIFACTS.
 *
 * Every number in a lane's report should be recomputable from files git holds. This reads the
 * findings directory and prints the headline as JSON: routes compared, the identical split, the
 * declared count by cause, UNREACHED, the plant, the money-map measurement and the write
 * measurement. It types no number of its own; a missing artifact is CANNOT ANSWER (exit 2).
 *
 *   node scripts/m2/summarise-sales-settings.mjs <findings-dir> [--out=<lane-summary.json>]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const dir = argv.find((a) => !a.startsWith("--"));
const outPath = (argv.find((a) => a.startsWith("--out=")) || "").slice(6) || null;
const need = (name) => {
  const p = path.join(dir ?? "", name);
  if (!dir || !fs.existsSync(p)) {
    console.error(`SUMMARISE-CANNOT-ANSWER: ${p} is missing`);
    process.exit(2);
  }
  return p;
};
const json = (name) => JSON.parse(fs.readFileSync(need(name), "utf8"));
const text = (name) => fs.readFileSync(need(name), "utf8");

const report = json("m2-sales-settings-final-comparator-report.json");
const survey = json("body-survey-final.json");
const plant = json("plant-reddened.json");
const reverted = json("plant-reverted-comparator-report.json");
const coverage = json("coverage-plant.json");
const expected = JSON.parse(fs.readFileSync(path.join(HERE, "expected-differences-sales-settings.json"), "utf8"));
const money = JSON.parse(fs.readFileSync(path.join(HERE, "money-pointers-sales-settings.json"), "utf8"));
const inventory = JSON.parse(fs.readFileSync(path.join(HERE, "route-inventory.json"), "utf8"));

const inventoryRoutes = Object.values(inventory.groups).filter((g) => ["admin/sales", "admin/settings"].includes(g.group)).flatMap((g) => g.paths.map((p) => p.replace(/^GET /, "")));
const comparedRoutes = new Set(report.perRequest.map((r) => r.route));
const unreached = inventoryRoutes.filter((r) => !comparedRoutes.has(r));

const byCause = {};
for (const c of Object.values(expected.classes)) {
  const e = (byCause[c.cause] ??= { classes: 0, differences: 0 });
  e.classes += 1;
  e.differences += c.members;
}
const statuses = {};
for (const r of report.perRequest) statuses[r.status.join("/")] = (statuses[r.status.join("/")] ?? 0) + 1;

// The verdict-derived map: how many of ITS pointers carry a MONEY verdict (as opposed to GEO/QUANTITY).
const derived = text("derived-money-map-from-verdicts.txt").split(/\r?\n/).filter((l) => l.startsWith("/"));
const derivedMoney = derived.filter((l) => /- MONEY\b/.test(l.split("|")[2] ?? "")).length;
const handMoney = Object.keys(money.pointers).length + Object.keys(money.moneyAsText).length;

const same = (a, b) => text(a) === text(b);
const lines = (name) => text(name).split(/\r?\n/).filter(Boolean).length;

const out = {
  gate: "m2-sales-settings-lane-summary",
  lane: report.lane,
  reportVerdict: report.verdict,
  routes: {
    inInventory: inventoryRoutes.length,
    compared: comparedRoutes.size,
    unreached: unreached.length,
    unreachedNames: unreached,
    identical_answeredOverRows: survey.split.answeredOverRows,
    identical_answeredButReadsNoTable: survey.split.answeredButReadsNoTable,
    identical_onlyAsAMatchedError: survey.split.matchedError,
    identical_onlyBecauseBothSidesEmpty: survey.split.empty,
    declaredToAReviewer: survey.split.declared,
  },
  requests: { total: report.perRequest.length, byStatusMongoPostgres: statuses, split: survey.requestSplit },
  declared: { classes: Object.keys(expected.classes).length, differences: Object.values(expected.classes).reduce((a, c) => a + c.members, 0), byCause },
  moneyMap: {
    numericPointers: survey.numeric.distinctPointers,
    numericMoney: survey.numeric.money,
    numericNotMoney: survey.numeric.notMoney,
    numericUnclassified: survey.numeric.unclassified.length,
    moneyAsTextPointers: Object.keys(money.moneyAsText).length,
    currencyBearingStringsSurveyed: survey.moneyAsText.distinctPointers,
    currencyBearingStringsUnclassified: survey.moneyAsText.unclassified.length,
    moneyPointersTaggedInTheComparator: handMoney,
    foundByTheVerdictDerivedMap: derivedMoney,
    verdictDerivedMapPointers: derived.length,
    completenessOfTheVerdictDerivedMap: `${derivedMoney} of ${handMoney}`,
  },
  plant: {
    plantedReportVerdict: plant.reportVerdict,
    undeclaredDifferences: plant.undeclaredDifferences,
    moneyTagged: plant.moneyTagged,
    untagged: plant.untagged,
    requestsReddened: plant.requestsReddened,
    routesReddened: plant.routesReddened,
    declaredClassesMovedByThePlant: plant.declaredClassesMoved,
    afterRevert: { reportVerdict: reverted.verdict, undeclared: reverted.judgement.unexpected.length, all74TablesBackToTheCleanBytes: same("plant-postgres-after-revert.txt", "writes-postgres-before.txt") },
  },
  coveragePlant: { reportVerdict: coverage.reportVerdict, unplanned: coverage.coverage.unplanned },
  doTheGetsWrite: {
    mongoCollectionsMeasured: lines("writes-mongo-before.txt"),
    mongoBeforeEqualsAfter: same("writes-mongo-before.txt", "writes-mongo-after.txt"),
    postgresTablesMeasured: lines("writes-postgres-before.txt"),
    postgresBeforeEqualsAfter: same("writes-postgres-before.txt", "writes-postgres-after.txt"),
  },
  migration: { run1EqualsRun2: same("measure-run1.txt", "measure-run2.txt"), tables: lines("measure-run2.txt"), legacyIdCoverage: text("legacy-id-coverage.txt").trim() },
};
if (outPath) fs.writeFileSync(outPath, JSON.stringify(out, null, 1) + "\n");
console.log(JSON.stringify(out, null, 1));
