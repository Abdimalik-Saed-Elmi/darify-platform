#!/usr/bin/env node
/*
 * M2 (worker `m2-admin-reports`) - THE MONEY MAP OF A REPORT GROUP, KEYED BY ROUTE AND POINTER, and
 * the gate that makes its completeness a measurement.
 *
 * derive-money-pointers.mjs (m2-financial-manager) is the tool this is built on: the same
 * derivation - a numeric leaf whose KEY is a field carrying a verdict in
 * docs/scripts/money-verdicts/verdicts.json - and the same `--classify` gate - every other numeric
 * leaf must be declared computed money or declared not money, by hand, with a reason, and one
 * unclassified leaf or one stale declaration refuses the whole map.
 *
 * WHY IT IS NOT THAT TOOL WITH A FLAG. That tool keys by POINTER ALONE, and this group is where
 * that stops being true. MEASURED on this lane's first pass: `/data/total` is a COUNT of
 * maintenance requests on /maintenance-summary and a SUM OF MONEY on /monthly-income. Keyed by
 * pointer, the classification has to call both money or both not, and either answer is wrong on one
 * report. So every entry here is `<route> <pointer>`, the classification is written per route, and
 * run.ts looks a route-keyed entry up before the bare pointer.
 *
 * THREE HALVES, because two lanes each found one the derivation cannot see:
 *   derived        the leaf key is a ruled field. Money that IS A COLUMN.
 *   computedMoney  a sum, a balance, a KPI. Money that is in NO column, so no verdict names it.
 *                  Declared by hand in money-classification-admin-reports.json.
 *   renderedMoney  money as TEXT - a string leaf carrying a currency figure. No numeric sweep sees
 *                  it. Every such string must be declared rendered money or declared not.
 *
 *   node scripts/m2/classify-admin-reports.mjs <dump-dir> [--out money-pointers-admin-reports.json]
 *   node scripts/m2/classify-admin-reports.mjs <dump-dir> --list      every leaf, classified or not
 *
 * Exit 0 written - 1 refused (each problem named) - 2 cannot answer.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..", "..", "..");
const VERDICTS_PATH = path.join(REPO, "docs", "scripts", "money-verdicts", "verdicts.json");
// M2_CLASSIFICATION names another file, for the prove arms only: the gate is shown to refuse on a copy.
const CLASSIFICATION = process.env.M2_CLASSIFICATION || path.join(HERE, "money-classification-admin-reports.json");

const argv = process.argv.slice(2);
const dir = argv.find((a) => !a.startsWith("--"));
const LIST = argv.includes("--list");
const outFlag = argv.indexOf("--out");
const OUT = outFlag >= 0 ? argv[outFlag + 1] : path.join(HERE, "money-pointers-admin-reports.json");
const cannot = (m) => {
  process.stderr.write(`CLASSIFY CANNOT ANSWER: ${m}\n`);
  process.exit(2);
};
if (!dir || !fs.existsSync(dir)) cannot(`the dump directory does not exist: ${dir}`);
if (!fs.existsSync(VERDICTS_PATH)) cannot(`the verdicts artifact is missing: ${VERDICTS_PATH}`);
if (!fs.existsSync(CLASSIFICATION)) cannot(`the classification is missing: ${CLASSIFICATION}`);

// ---- the verdicts, by bare field name: every candidate `Model.field - VERDICT` is kept ---------
const rawVerdicts = JSON.parse(fs.readFileSync(VERDICTS_PATH, "utf8"));
const verdictByField = new Map();
for (const [key, value] of Object.entries(rawVerdicts.verdicts ?? {})) {
  const m = /^([A-Z][A-Za-z0-9]*)\.([A-Za-z0-9_]+)$/.exec(key);
  if (!m) continue;
  const verdict = typeof value === "string" ? value : value?.verdict;
  if (typeof verdict !== "string") continue;
  if (!verdictByField.has(m[2])) verdictByField.set(m[2], new Set());
  verdictByField.get(m[2]).add(`${m[1]}.${m[2]} - ${verdict}`);
}
if (!verdictByField.size) cannot(`no verdict could be read out of ${VERDICTS_PATH}`);

// ---- every numeric leaf and every money-looking string leaf, by route and pointer ---------------
const norm = (p) => p.replace(/\/\d+(?=\/|$)/g, "/[]");
/*
 * A string that carries a currency figure: a currency sign or an ISO code beside a digit, or a
 * number written to exactly two decimals. An ISO timestamp is not one. Deliberately wide: a false
 * hit costs one `notRenderedMoney` line with its reason; a miss is money compared as prose.
 */
const MONEY_IN_TEXT = /[$€£]\s?\d|\b(?:USD|EUR|GBP|SOS|KES)\s?\d|\d\s?(?:USD|EUR|GBP|SOS|KES)\b|\d[\d,]*\.\d{2}\b/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;
const numeric = new Map(); // `${route} ${pointer}` -> { sides:Set, samples:Set, leaf }
const rendered = new Map();
function walk(node, pointer, route, side) {
  if (typeof node === "number") {
    const k = `${route} ${norm(pointer)}`;
    const e = numeric.get(k) ?? { sides: new Set(), samples: new Set(), leaf: pointer.split("/").pop() };
    e.sides.add(side);
    if (e.samples.size < 4) e.samples.add(node);
    numeric.set(k, e);
    return;
  }
  if (typeof node === "string") {
    if (MONEY_IN_TEXT.test(node) && !ISO_TIME.test(node)) {
      const k = `${route} ${norm(pointer)}`;
      const e = rendered.get(k) ?? { sides: new Set(), sample: node.slice(0, 80) };
      e.sides.add(side);
      rendered.set(k, e);
    }
    return;
  }
  if (node === null || typeof node !== "object") return;
  if (Array.isArray(node)) {
    node.forEach((el, i) => walk(el, `${pointer}/${i}`, route, side));
    return;
  }
  for (const [key, value] of Object.entries(node)) walk(value, `${pointer}/${key}`, route, side);
}
const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
if (!files.length) cannot(`the dump directory holds no bodies: ${dir}`);
for (const f of files) {
  const d = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
  walk(d.left?.body, "", d.route, "mongo");
  walk(d.right?.body, "", d.route, "postgres");
}

// ---- the hand-written classification, expanded from its groups -----------------------------------
const c = JSON.parse(fs.readFileSync(CLASSIFICATION, "utf8"));
const PREFIX = c.routePrefix ?? "";
const declared = new Map(); // key -> { class, reason }
const problems = [];
for (const g of c.groups ?? []) {
  if (!["computedMoney", "notMoney", "renderedMoney", "notRenderedMoney"].includes(g.class)) {
    problems.push(`a group with an unknown class ${JSON.stringify(g.class)}`);
    continue;
  }
  for (const p of g.pointers) {
    const k = `${PREFIX}${g.route} ${p}`;
    if (declared.has(k)) problems.push(`DECLARED TWICE: ${k}`);
    declared.set(k, { class: g.class, reason: g.reason });
  }
}

const pointers = {};
const counts = { derivedFromAColumn: 0, declaredComputedMoney: 0, declaredNotMoney: 0, renderedMoney: 0, notRenderedMoney: 0 };
const listing = [];
for (const [k, e] of [...numeric.entries()].sort()) {
  const fields = verdictByField.get(e.leaf);
  const d = declared.get(k);
  if (fields) {
    if (d) problems.push(`${d.class === "notMoney" ? "CONTRADICTED" : "REDUNDANT"} declaration (the leaf key \`${e.leaf}\` is a ruled field, so the derivation already tags it): ${k}`);
    counts.derivedFromAColumn += 1;
    pointers[k] = `${[...fields].join(" / ")} (DERIVED: the leaf key is a ruled field; seen on ${[...e.sides].sort().join("+")})`;
    listing.push(`derived        ${k}  sample ${[...e.samples].join(" ")}`);
  } else if (d?.class === "computedMoney") {
    counts.declaredComputedMoney += 1;
    pointers[k] = `COMPUTED MONEY, in no column: ${d.reason}`;
    listing.push(`computedMoney  ${k}  sample ${[...e.samples].join(" ")}`);
  } else if (d?.class === "notMoney") {
    counts.declaredNotMoney += 1;
    listing.push(`notMoney       ${k}  sample ${[...e.samples].join(" ")}`);
  } else if (d) {
    problems.push(`a NUMERIC pointer declared as ${d.class}, which is a class for strings: ${k}`);
  } else {
    problems.push(`UNCLASSIFIED numeric pointer (not a ruled field, not declared computed money, not declared not money): ${k} (sample ${[...e.samples].join(" ")})`);
    listing.push(`UNCLASSIFIED   ${k}  sample ${[...e.samples].join(" ")}`);
  }
}
for (const [k, e] of [...rendered.entries()].sort()) {
  const d = declared.get(k);
  if (d?.class === "renderedMoney") {
    counts.renderedMoney += 1;
    pointers[k] = `RENDERED MONEY, money as text: ${d.reason}`;
  } else if (d?.class === "notRenderedMoney") counts.notRenderedMoney += 1;
  else problems.push(`UNCLASSIFIED string carrying a currency figure (neither renderedMoney nor notRenderedMoney): ${k} (sample ${JSON.stringify(e.sample)})`);
  listing.push(`${d?.class ?? "UNCLASSIFIED-TEXT"}  ${k}  sample ${JSON.stringify(e.sample)}`);
}
for (const [k, d] of declared) {
  const isText = d.class === "renderedMoney" || d.class === "notRenderedMoney";
  if (isText ? !rendered.has(k) : !numeric.has(k)) problems.push(`STALE ${d.class} declaration (no body in this run carries it): ${k}`);
}

if (LIST) {
  for (const l of listing) process.stdout.write(`${l}\n`);
}
if (problems.length) {
  for (const p of problems) process.stderr.write(`${p}\n`);
  process.stderr.write(`REFUSING to write the money map: ${problems.length} problem(s) over ${numeric.size} numeric and ${rendered.size} money-looking string pointer(s)\n`);
  process.exit(1);
}

const oneSided = [...numeric.entries()].filter(([k, e]) => e.sides.size === 1 && k in pointers).map(([k, e]) => `${k} (${[...e.sides][0]} only)`);
const money = Object.keys(pointers).length;
const out = {
  note:
    "GENERATED by scripts/m2/classify-admin-reports.mjs from the response bodies of a run (run.ts --dump-bodies) and money-classification-admin-reports.json. Keyed `<route> <pointer>`, because in a report group one pointer is money on one route and a count on another. A pointer here is TAGGED money by the comparator so that a difference on it can never be read as noise. Money is compared with `===`; there is no epsilon anywhere. Do not edit: edit the classification and rebuild.",
  derivedFrom: { dumpDir: dir, comparisons: files.length, verdictsSha256: rawVerdicts.measured_sha ?? null, verdictsRef: rawVerdicts.measured_ref ?? null },
  completeness: {
    numericRoutePointersInBodies: numeric.size,
    ...counts,
    stringLeavesCarryingACurrencyFigure: rendered.size,
    unclassified: 0,
    taggedMoney: money,
    derivedShareOfTaggedNumericMoney: `${counts.derivedFromAColumn} of ${counts.derivedFromAColumn + counts.declaredComputedMoney}`,
  },
  taggedOnOneSideOnly: {
    why: "A money pointer only one side returned. On this lane every one is on a route the PostgreSQL side answers 500 to, so its money was never compared at all: it is tagged for the day the route answers.",
    count: oneSided.length,
    pointers: oneSided,
  },
  count: money,
  pointers,
};
fs.writeFileSync(OUT, `${JSON.stringify(out, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(out.completeness)}\n${money} money pointer(s) -> ${OUT}; ${oneSided.length} seen on one side only\n`);
