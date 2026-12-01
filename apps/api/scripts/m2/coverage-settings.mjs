#!/usr/bin/env node
/*
 * M2 lane `m2-settings (copied from coverage-inventory.mjs on m2-inventory)` - legacy_id COVERAGE equals the source document count, per table (the check
 * run-core-manager.sh inlines, as a file so the runbook carries no nested quoting).
 *
 *   node coverage-settings.mjs <model-set.json> <migrate-run2.json> <measure-run2.txt>
 *   exit 0 = every table holds exactly the source's rows, each with its legacy_id; 1 = one does not.
 */
import fs from "node:fs";

const [setPath, repPath, measurePath] = process.argv.slice(2);
const set = JSON.parse(fs.readFileSync(setPath, "utf8"));
const rep = JSON.parse(fs.readFileSync(repPath, "utf8"));
const lines = fs.readFileSync(measurePath, "utf8").split(/\r?\n/).filter(Boolean);
const byTable = new Map(lines.map((l) => { const p = l.split("|"); return [p[0], { rows: Number(p[1]), legacy: Number(p[2]) }]; }));
const tableOf = new Map(rep.tables.map((t) => [t.model, t.table]));
let bad = 0;
for (const model of set.models) {
  const row = byTable.get(tableOf.get(model));
  const src = rep.sourceCounts[model];
  if (!row) { console.log(`BAD  ${model}: not in the measurement`); bad++; continue; }
  const ok = row.legacy === src && row.rows === src;
  console.log(`${ok ? "ok  " : "BAD "} ${model} source=${src} rows=${row.rows} legacy_id_not_null=${row.legacy}`);
  if (!ok) bad++;
}
process.exit(bad === 0 ? 0 : 1);
