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

function walk(node, pointer, route, side) {
  if (node === null || typeof node !== "object") return;
  if (Array.isArray(node)) {
    node.forEach((el, i) => walk(el, `${pointer}/${i}`, route, side));
    return;
  }
  for (const [key, value] of Object.entries(node)) {
    const child = `${pointer}/${key}`;
    if (typeof value === "number" && verdictByField.has(key)) {
      const k = norm(child);
      const e = found.get(k) ?? { sides: new Set(), routes: new Set(), fields: verdictByField.get(key) };
      e.sides.add(side);
      e.routes.add(route);
      found.set(k, e);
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
for (const [pointer, e] of [...found.entries()].sort()) {
  const sides = [...e.sides].sort().join("+");
  pointers[pointer] = `${[...e.fields].join(" / ")} (derived from ${sides} response bodies)`;
}

process.stdout.write(
  `${JSON.stringify(
    {
      note:
        "DERIVED, not hand-typed, by scripts/m2/derive-money-pointers.mjs from the response bodies of a judged run " +
        "(run.ts --dump-bodies). A pointer here is TAGGED money by the comparator so that a difference on it can " +
        "never be read as noise. Money is still compared with `===`; there is no epsilon anywhere.",
      derivedFrom: { dumpDir: dir, comparisons: files.length, verdictsSha256: raw.measured_sha ?? null, verdictsRef: raw.measured_ref ?? null },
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
