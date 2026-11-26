#!/usr/bin/env node
/*
 * M2 - THE MONEY POINTER MAP, DERIVED FROM RESPONSE BODIES. Never hand-typed.
 *
 * WHY, and it is the unmerged `m2-core-admin` branch's finding rather than a new idea. That lane's
 * money pointer map was written by hand from the field names in MONEY-VERDICTS.md, and ITS OWN
 * PLANT proved the map incomplete: changing ONE `lease.rent_amount` in the database reddened FOUR
 * pointers and only one of them was money-tagged. The other three were the SAME ruled Float reached
 * through an `include`, so a money difference on any of them would have printed as an ordinary
 * value difference. "Money is never read as noise" was not true of that lane until the plant said
 * so - and for a FINANCIAL group an untagged money pointer is a money difference compared loosely.
 *
 * The pointer depends on every handler's `include`, so no list of field names can produce it. This
 * walks the ACTUAL RESPONSE BODIES of a judged run - the ones run.ts wrote with `--dump-bodies` -
 * and reports every JSON pointer whose LEAF KEY is a field carrying a verdict in
 * docs/scripts/money-verdicts/verdicts.json and whose value is a number.
 *
 * IT DERIVES FROM DUMPED BODIES RATHER THAN RE-FETCHING, which is where it differs from
 * m2-core-admin's find-money-pointers.mjs. A manager's scope is a PRINCIPAL resolved per side per
 * request; a re-fetch carrying only a company header reads 403 and would derive a map from
 * refusals. The dump is exactly the bodies the judged run compared.
 *
 *   node scripts/m2/derive-money-pointers.mjs <dump-dir> > money-pointers-<lane>.json
 *
 * A pointer present on ONE SIDE ONLY is printed on stderr as a finding in itself: a ruled money
 * field the port stopped returning, or started.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..", "..", "..");
const VERDICTS_PATH = path.join(REPO, "docs", "scripts", "money-verdicts", "verdicts.json");

const dir = process.argv[2];
if (!dir) {
  process.stderr.write("usage: derive-money-pointers.mjs <dump-dir>\n");
  process.exit(2);
}
if (!fs.existsSync(dir)) {
  process.stderr.write(`CANNOT ANSWER: the dump directory does not exist: ${dir}\n`);
  process.exit(2);
}
if (!fs.existsSync(VERDICTS_PATH)) {
  process.stderr.write(`CANNOT ANSWER: the verdicts artifact is missing: ${VERDICTS_PATH}\n`);
  process.exit(2);
}

/*
 * Field name -> the ruled `Model.field - VERDICT` entries that bear it. A bare field name can be
 * ruled on more than one model (`amount` is ruled on nine of them), so EVERY candidate is printed
 * rather than one being chosen: the tag exists to stop a money difference reading as noise, and a
 * tag naming three candidate models still does that.
 */
const raw = JSON.parse(fs.readFileSync(VERDICTS_PATH, "utf8"));
const verdictByField = new Map();
for (const [key, value] of Object.entries(raw.verdicts ?? {})) {
  const m = /^([A-Z][A-Za-z0-9]*)\.([A-Za-z0-9_]+)$/.exec(key);
  if (!m) continue;
  const verdict = typeof value === "string" ? value : value?.verdict;
  if (typeof verdict !== "string") continue;
  if (!verdictByField.has(m[2])) verdictByField.set(m[2], new Set());
  verdictByField.get(m[2]).add(`${m[1]}.${m[2]} - ${verdict}`);
}
if (!verdictByField.size) {
  process.stderr.write(`CANNOT ANSWER: no verdict could be read out of ${VERDICTS_PATH}\n`);
  process.exit(2);
}

/** A pointer with every array index replaced by `[]`, exactly as normalisePointer does. */
const norm = (p) => p.replace(/\/\d+(?=\/|$)/g, "/[]");

/** pointer -> { sides:Set, routes:Set, fields:Set } */
const found = new Map();

/*
 * EVERY numeric leaf, not only the ones a verdict names, so that the map's completeness is a
 * MEASUREMENT. See `--classify` below: the derived half cannot find money that is in no column.
 */
const allNumeric = new Map();
/*
 * AND MONEY THAT IS NOT A NUMBER AT ALL - the second blind spot, found by THIS lane's plant on a
 * computed total. `invoice.balance` 0 -> 0.01 reddened `/data/mergeVars/amount` as `"$0.00"` vs
 * `"$0.01"`, and `/data/preview/sms`, `/data/preview/whatsapp` and `/data/preview/emailBody` as the
 * money RENDERED INSIDE A MESSAGE a tenant receives. No numeric sweep can ever see those: they are
 * strings. A money difference that reaches a tenant's SMS is the most consequential form there is,
 * so a string leaf carrying a currency-formatted figure must be classified too.
 */
const CURRENCY_IN_TEXT = /[$€£]\s?\d/;
const allRendered = new Map();

function walk(node, pointer, route, side) {
  if (node === null || typeof node !== "object") return;
  if (Array.isArray(node)) {
    node.forEach((el, i) => walk(el, `${pointer}/${i}`, route, side));
    return;
  }
  for (const [key, value] of Object.entries(node)) {
    const child = `${pointer}/${key}`;
    if (typeof value === "string" && CURRENCY_IN_TEXT.test(value)) {
      const k = norm(child);
      if (!allRendered.has(k)) allRendered.set(k, { routes: new Set(), sample: value.slice(0, 60) });
      allRendered.get(k).routes.add(route);
    }
    if (typeof value === "number") {
      const k = norm(child);
      if (!allNumeric.has(k)) allNumeric.set(k, { routes: new Set(), sample: value });
      allNumeric.get(k).routes.add(route);
      if (verdictByField.has(key)) {
        const e = found.get(k) ?? { sides: new Set(), routes: new Set(), fields: verdictByField.get(key) };
        e.sides.add(side);
        e.routes.add(route);
        found.set(k, e);
      }
    }
    walk(value, child, route, side);
  }
}

const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
for (const f of files) {
  const d = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
  walk(d.left?.body, "", d.route, "mongo");
  walk(d.right?.body, "", d.route, "postgres");
}

const pointers = {};
const derived = new Set();
for (const [pointer, e] of [...found.entries()].sort()) {
  const sides = [...e.sides].sort().join("+");
  pointers[pointer] = `${[...e.fields].join(" / ")} (derived from ${sides} response bodies)`;
  derived.add(pointer);
}

/*
 * ---- `--classify=<file>`: THE HALF THE DERIVATION CANNOT FIND, AND THE GATE THAT SIZES IT -------
 *
 * The derivation matches a LEAF KEY against the field names in verdicts.json, so it can only find
 * money that IS A COLUMN SOMEWHERE. The `m2-accounting` lane's plant proved what that misses -
 * `/data/closingBalance` reddened and was NOT money-tagged, because no model has a Float called
 * `closingBalance`: it is a SUM. Its sentence generalises and this lane confirmed it: THE DERIVED
 * MAP ONLY FINDS MONEY THAT IS A COLUMN, AND A BALANCE SHEET IS MADE OF MONEY THAT IS IN NO COLUMN.
 *
 * So the classification file names, BY HAND and with a reason each, the computed pointers that ARE
 * money and the numeric pointers that are NOT. And this is a GATE, not a list: every numeric leaf in
 * the bodies must be derived, or declared computed money, or declared not money. One unclassified
 * pointer and nothing is written - because an unclassified number on a money group is a money
 * difference that would print as noise. A declaration that matches nothing fails too, in both
 * directions, for the same reason a stale normalisation rule fails a run.
 */
const classifyFlag = (process.argv.slice(2).find((a) => a.startsWith("--classify=")) || "").slice("--classify=".length);
let computedMoney = {};
let notMoney = {};
if (classifyFlag) {
  if (!fs.existsSync(classifyFlag)) {
    process.stderr.write(`CANNOT ANSWER: the classification file does not exist: ${classifyFlag}\n`);
    process.exit(2);
  }
  const c = JSON.parse(fs.readFileSync(classifyFlag, "utf8"));
  const strip = (o) => Object.fromEntries(Object.entries(o ?? {}).filter(([k]) => !k.startsWith("$")));
  computedMoney = strip(c.computedMoney);
  notMoney = strip(c.notMoney);
  const renderedMoney = strip(c.renderedMoney);
  const notRenderedMoney = strip(c.notRenderedMoney);

  const problems = [];
  for (const p of allRendered.keys()) {
    if (p in renderedMoney) continue;
    if (p in notRenderedMoney) continue;
    problems.push(`UNCLASSIFIED RENDERED-MONEY pointer (a string carrying a currency figure, in neither renderedMoney nor notRenderedMoney): ${p} (sample ${JSON.stringify(allRendered.get(p).sample)}, routes ${[...allRendered.get(p).routes].sort().join(" ")})`);
  }
  for (const p of Object.keys(renderedMoney)) if (!allRendered.has(p)) problems.push(`STALE renderedMoney declaration (no body in this run carries a currency figure there): ${p}`);
  for (const p of Object.keys(notRenderedMoney)) if (!allRendered.has(p)) problems.push(`STALE notRenderedMoney declaration: ${p}`);
  for (const [p, reason] of Object.entries(renderedMoney)) pointers[p] = `RENDERED MONEY, money as text: ${reason}`;
  for (const p of allNumeric.keys()) {
    if (derived.has(p)) continue;
    if (p in computedMoney) continue;
    if (p in notMoney) continue;
    problems.push(`UNCLASSIFIED numeric pointer (neither derived, nor declared computed money, nor declared not money): ${p} (sample ${allNumeric.get(p).sample}, routes ${[...allNumeric.get(p).routes].sort().join(" ")})`);
  }
  for (const p of Object.keys(computedMoney)) {
    if (!allNumeric.has(p)) problems.push(`STALE computedMoney declaration (no body in this run carries it): ${p}`);
    else if (derived.has(p)) problems.push(`REDUNDANT computedMoney declaration (the derivation already found it, so it IS a column): ${p}`);
  }
  for (const p of Object.keys(notMoney)) {
    if (!allNumeric.has(p)) problems.push(`STALE notMoney declaration (no body in this run carries it): ${p}`);
    else if (derived.has(p)) problems.push(`CONTRADICTED notMoney declaration (a verdict names this field, so it IS money): ${p}`);
  }
  if (problems.length) {
    for (const line of problems) process.stderr.write(`${line}\n`);
    process.stderr.write(`REFUSING to write the money map: ${problems.length} problem(s) in the classification of ${allNumeric.size} numeric pointer(s)\n`);
    process.exit(1);
  }
  for (const [p, reason] of Object.entries(computedMoney)) pointers[p] = `COMPUTED MONEY, in no column: ${reason}`;
}

process.stdout.write(
  `${JSON.stringify(
    {
      note:
        "DERIVED, not hand-typed, by scripts/m2/derive-money-pointers.mjs from the response bodies of a judged run " +
        "(run.ts --dump-bodies), PLUS the computed money the derivation cannot find because it is in no column. A " +
        "pointer here is TAGGED money by the comparator so that a difference on it can never be read as noise. Money " +
        "is still compared with `===`; there is no epsilon anywhere.",
      derivedFrom: { dumpDir: dir, comparisons: files.length, verdictsSha256: raw.measured_sha ?? null, verdictsRef: raw.measured_ref ?? null },
      completeness: {
        numericPointersInBodies: allNumeric.size,
        derivedFromAColumn: derived.size,
        declaredComputedMoney: Object.keys(computedMoney).length,
        declaredNotMoney: Object.keys(notMoney).length,
        stringPointersCarryingACurrencyFigure: allRendered.size,
        unclassified: 0,
      },
      count: Object.keys(pointers).length,
      pointers,
    },
    null,
    2,
  )}\n`,
);

let oneSided = 0;
for (const [pointer, e] of found) {
  if (e.sides.size === 1) {
    process.stderr.write(`ONE-SIDED MONEY POINTER (a finding in itself): ${pointer} on ${[...e.sides][0]} only\n`);
    oneSided += 1;
  }
}
process.stderr.write(`${Object.keys(pointers).length} money pointer(s) derived from ${files.length} comparison(s); ${oneSided} one-sided\n`);
