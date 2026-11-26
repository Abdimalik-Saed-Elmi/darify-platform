#!/usr/bin/env node
/*
 * M2 - EVERY NUMERIC POINTER IN THIS LANE'S BODIES THAT IS *NOT* TAGGED MONEY, so that the money
 * map's completeness is a MEASUREMENT instead of a claim.
 *
 * TAKEN FROM THE `m2-accounting` LANE, and its plant is what wrote it. `derive-money-pointers.mjs`
 * derives the map from the response bodies, which is a large improvement on a hand-written list -
 * and it matches on the LEAF KEY against the field names in
 * docs/scripts/money-verdicts/verdicts.json. So it can only ever find MONEY THAT IS A COLUMN
 * SOMEWHERE. That lane's plant proved what that misses: changing ONE `journal_line.debit` by 0.01
 * reddened four pointers and `/data/closingBalance` was NOT money-tagged, because no model has a
 * Float field called `closingBalance` - it is a SUM, computed in the handler, money that exists in
 * no column and therefore in no verdict. Its sentence, which this lane found to be exactly right:
 * THE DERIVED MAP ONLY FINDS MONEY THAT IS A COLUMN, AND A BALANCE SHEET IS MADE OF MONEY THAT IS
 * IN NO COLUMN.
 *
 * This lane's own plant measured the same gap before this script existed: `invoice.total_amount`
 * 700 -> 700.01 reddened four pointers, all four money-tagged - but the SAME RUN carried 133
 * numeric differences with NO money tag, among them `/data/[]/charges/RENT`,
 * `/data/[]/collected/RENT`, `/data/[]/collectedRent` and `/data/[]/collectedDeposit`. Those are
 * money. `charges` and `collected` are maps BUILT IN THE HANDLER, and `collectedRent` is a sum over
 * a payment's allocations: no column, no verdict, no tag.
 *
 * An untagged money pointer is not compared loosely - there is no epsilon anywhere in this
 * comparator - but it is PRINTED as an ordinary value difference, and on a money group that is the
 * difference between "a money figure moved" and "a number moved".
 *
 * WHERE THIS DIFFERS FROM m2-accounting's: it reads the bodies run.ts DUMPED, not a re-fetch. A
 * manager's scope is a PRINCIPAL resolved per side per request; a re-fetch carrying only a company
 * header reads 403 and would survey refusals. Same reason derive-money-pointers.mjs reads the dump.
 *
 *   node scripts/m2/find-untagged-numeric-pointers.mjs <comparator-report.json> <dump-dir>
 *
 * A survey, not a gate: exit 0 having printed what it found, 2 if it cannot read its inputs. Only a
 * reader can say which untagged number is money - a count, a page, a day count and a version are
 * numbers too - so each one that IS money goes into the lane's money map BY HAND with the reason it
 * has no verdict of its own, which for a computed total is that it exists in no column.
 */
import fs from "node:fs";
import path from "node:path";

const [reportPath, dumpDir] = process.argv.slice(2);
if (!reportPath || !dumpDir) {
  process.stderr.write("usage: find-untagged-numeric-pointers.mjs <comparator-report.json> <dump-dir>\n");
  process.exit(2);
}
for (const p of [reportPath, dumpDir]) {
  if (!fs.existsSync(p)) {
    process.stderr.write(`CANNOT ANSWER: ${p} does not exist\n`);
    process.exit(2);
  }
}

const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
const tagged = new Set(Object.keys(report.money.pointers ?? {}));

const norm = (p) => p.replace(/\/\d+(?=\/|$)/g, "/[]");
/** pointer -> { routes:Set, sides:Set, sample:number } */
const found = new Map();

function walk(node, pointer, route, side) {
  if (node === null || typeof node !== "object") return;
  if (Array.isArray(node)) {
    node.forEach((el, i) => walk(el, `${pointer}/${i}`, route, side));
    return;
  }
  for (const [key, value] of Object.entries(node)) {
    const child = `${pointer}/${key}`;
    if (typeof value === "number") {
      const k = norm(child);
      const e = found.get(k) ?? { routes: new Set(), sides: new Set(), sample: value };
      e.routes.add(route);
      e.sides.add(side);
      found.set(k, e);
    }
    walk(value, child, route, side);
  }
}

const files = fs.readdirSync(dumpDir).filter((f) => f.endsWith(".json")).sort();
for (const f of files) {
  const d = JSON.parse(fs.readFileSync(path.join(dumpDir, f), "utf8"));
  walk(d.left?.body, "", d.route, "mongo");
  walk(d.right?.body, "", d.route, "postgres");
}

const rows = [...found.entries()].sort();
const untagged = rows.filter(([p]) => !tagged.has(p));
process.stdout.write(
  `# ${rows.length} numeric pointer(s) across ${files.length} comparison(s) of ${report.routeTable.readRoutes.length} route(s); ` +
    `${rows.length - untagged.length} TAGGED money (${Math.round(((rows.length - untagged.length) / Math.max(rows.length, 1)) * 100)}%), ${untagged.length} untagged\n`,
);
process.stdout.write("state|pointer|sample|side(s)|route(s)\n");
for (const [p, e] of rows) {
  process.stdout.write(`${tagged.has(p) ? "MONEY" : "untagged"}|${p}|${e.sample}|${[...e.sides].sort().join("+")}|${[...e.routes].sort().join(" ")}\n`);
}
/*
 * A TAG THAT MATCHES NOTHING is the converse fault and is reported too: a money pointer declared
 * for a body shape this run never produced is the same stale-rule problem the comparator already
 * fails a run for, and it would make the percentage above flatter than the truth.
 */
const present = new Set(rows.map(([p]) => p));
const staleTags = [...tagged].filter((p) => !present.has(p)).sort();
process.stdout.write("#\n");
for (const p of staleTags) process.stdout.write(`# TAGGED BUT ABSENT from this run's bodies: ${p}\n`);
process.stdout.write(`# ${staleTags.length} money pointer(s) tagged but absent\n`);
process.stdout.write("#\n");
process.stdout.write("# An untagged pointer is a NUMBER. Only a reader can say whether it is MONEY.\n");
process.stdout.write("# Each one that IS money goes into money-pointers-financial-manager.json's\n");
process.stdout.write("# `computed` block BY HAND, with the reason it has no verdict of its own.\n");
