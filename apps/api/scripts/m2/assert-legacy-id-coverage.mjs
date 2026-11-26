#!/usr/bin/env node
/*
 * M2 — DOES `legacy_id` COVER EVERY SOURCE DOCUMENT, table by table?
 *
 * Lifted out of `run-core-manager.sh`'s inline `node -e` so that one script can serve any lane's
 * declared model set and so that the check itself is a file somebody can read, diff and plant a
 * failure into. The logic is the one that shipped there, unchanged:
 *
 *   - every model in the declared set must appear in the measurement output;
 *   - a model named in the set's `derivedTables` carries NO `legacy_id` column, and the rendered
 *     measurement reports -1 for it. Anything else means the exemption and the schema disagree;
 *   - for every other model, `legacy_id IS NOT NULL` must EQUAL the source document count, and the
 *     row count must be at least it. Fewer rows than documents is a migration that dropped data;
 *     fewer `legacy_id`s than documents is a migration that wrote rows it cannot trace back.
 *
 * Every number is read out of a file somebody else produced: the declared set, the migration's own
 * `--report` JSON, and the psql output of the rendered measurement. Nothing is counted here.
 *
 *   node scripts/m2/assert-legacy-id-coverage.mjs --set=<model-set.json> \
 *        --migrate-report=<migrate-runN.json> --measure=<measureN.txt>
 *
 * Exit: 0 every table matches · 1 at least one does not, each named on stderr · 2 it could not
 * answer (a missing file, unreadable JSON, a missing argument). 2 is never a verdict.
 */
import fs from "node:fs";

const argv = process.argv.slice(2);
const flag = (n) => {
  const hit = argv.find((a) => a.startsWith(`--${n}=`));
  return hit ? hit.slice(`--${n}=`.length) : "";
};

const SET_PATH = flag("set");
const REPORT_PATH = flag("migrate-report");
const MEASURE_PATH = flag("measure");

function cannot(message) {
  console.error(`LEGACY-ID-COVERAGE-CANNOT-ANSWER: ${message}`);
  process.exit(2);
}

if (!SET_PATH) cannot("--set=<model-set.json> is required");
if (!REPORT_PATH) cannot("--migrate-report=<migrate-runN.json> is required");
if (!MEASURE_PATH) cannot("--measure=<measureN.txt> is required");

let set;
let rep;
let lines;
try {
  set = JSON.parse(fs.readFileSync(SET_PATH, "utf8"));
} catch (e) {
  cannot(`could not read the declared set at ${SET_PATH}: ${e.message}`);
}
try {
  rep = JSON.parse(fs.readFileSync(REPORT_PATH, "utf8"));
} catch (e) {
  cannot(`could not read the migration report at ${REPORT_PATH}: ${e.message}`);
}
try {
  lines = fs.readFileSync(MEASURE_PATH, "utf8").split(/\r?\n/).filter(Boolean);
} catch (e) {
  cannot(`could not read the measurement at ${MEASURE_PATH}: ${e.message}`);
}

if (!Array.isArray(set.models) || set.models.length === 0) cannot(`${SET_PATH} declares no models`);
if (!Array.isArray(rep.tables)) cannot(`${REPORT_PATH} carries no 'tables' array`);
if (!rep.sourceCounts || typeof rep.sourceCounts !== "object") cannot(`${REPORT_PATH} carries no 'sourceCounts'`);
if (lines.length === 0) cannot(`${MEASURE_PATH} is empty, so nothing was measured`);

const byTable = new Map(
  lines.map((l) => {
    const p = l.split("|");
    return [p[0], { rows: Number(p[1]), legacy: Number(p[2]) }];
  }),
);
const tableOf = new Map(rep.tables.map((t) => [t.model, t.table]));
const derived = set.derivedTables || {};

let bad = 0;
for (const model of set.models) {
  const table = tableOf.get(model);
  if (!table) {
    console.error(`COVERAGE: ${model} is in the declared set and not in the migration's own table list`);
    bad++;
    continue;
  }
  const row = byTable.get(table);
  if (!row) {
    console.error(`COVERAGE: ${table} is not in the measurement output`);
    bad++;
    continue;
  }
  if (model in derived) {
    if (row.legacy !== -1) {
      console.error(`COVERAGE: ${table} is declared legacy_id-exempt but the measurement reports ${row.legacy}`);
      bad++;
    }
    continue;
  }
  const src = rep.sourceCounts[model];
  if (typeof src !== "number") {
    console.error(`COVERAGE: the migration report gives no source count for ${model}`);
    bad++;
    continue;
  }
  if (row.legacy !== src) {
    console.error(`COVERAGE: ${table} legacy_id IS NOT NULL = ${row.legacy} but the source holds ${src} documents`);
    bad++;
  }
  if (row.rows < src) {
    console.error(`COVERAGE: ${table} holds ${row.rows} rows and the source holds ${src}`);
    bad++;
  }
}

console.log(
  `legacy_id coverage over ${set.models.length} declared model(s), ${Object.keys(derived).length} declared exempt: ` +
    (bad === 0 ? "every table matches its source count" : `${bad} problem(s)`),
);
process.exit(bad === 0 ? 0 : 1);
