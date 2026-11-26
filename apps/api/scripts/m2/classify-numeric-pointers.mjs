#!/usr/bin/env node
/*
 * M2 (m2-hrm-branches) - EVERY NUMERIC POINTER IS CLASSIFIED, OR THIS EXITS 1.
 *
 * WHY. The derived money map finds only money that IS A COLUMN: find-money-pointers.mjs tags a
 * pointer when its leaf key is a field with a verdict in money-verdicts/verdicts.json. Two lanes
 * measured that at 47% and 51% of their numeric pointers. The rest is a number nobody has looked
 * at - and a computed total (a report's "collected this month") is money in no column at all.
 *
 * So this takes the two surveys of the SAME committed comparator report -
 *
 *     find-money-pointers.mjs            -> the pointers whose leaf is a ruled money column
 *     find-untagged-numeric-pointers.mjs -> EVERY numeric pointer in every response body
 *
 * - and a hand-written rules file, and refuses to pass until every numeric pointer is one of:
 *
 *     derived-money   its leaf is a ruled MONEY/RATE/QUANTITY column (taken from the first survey)
 *     computed-money  money that exists in NO column; a person wrote the reason
 *     not-money       a count, a year, a byte size; a person wrote the reason
 *
 * A numeric pointer no rule matches is exit 1 and is named. A hand rule that matches nothing is
 * exit 1 too: a classification of a pointer that no longer exists is a stale declaration.
 *
 *   node scripts/m2/classify-numeric-pointers.mjs <money-pointers.txt> <untagged.txt> <rules.json> [--out=<classified.json>] [--ts]
 *
 * --ts prints the TypeScript entries for the lane's money-pointer map (derived + computed).
 * Exit 0 = every pointer classified; 1 = one is not, or a rule is stale; 2 = cannot answer.
 */
import fs from "node:fs";

const args = process.argv.slice(2);
const files = args.filter((a) => !a.startsWith("--"));
const out = (args.find((a) => a.startsWith("--out=")) || "").slice(6);
if (files.length !== 3) {
  process.stderr.write("CLASSIFY-CANNOT-ANSWER: usage: classify-numeric-pointers.mjs <money-pointers.txt> <untagged.txt> <rules.json>\n");
  process.exit(2);
}
let moneyTxt, numericTxt, rules;
try {
  moneyTxt = fs.readFileSync(files[0], "utf8");
  numericTxt = fs.readFileSync(files[1], "utf8");
  rules = JSON.parse(fs.readFileSync(files[2], "utf8"));
} catch (e) {
  process.stderr.write(`CLASSIFY-CANNOT-ANSWER: ${String(e.message)}\n`);
  process.exit(2);
}

const rows = (txt) =>
  txt
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith("#") && l.includes("|"))
    .map((l) => l.split("|"));

// first survey: pointer|sides|verdict(s)|route(s)
const derived = new Map();
for (const [pointer, sides, verdicts, routes] of rows(moneyTxt)) {
  if (pointer === "pointer") continue;
  derived.set(pointer, { sides, verdicts, routes });
}
// second survey: state|pointer|sample|route(s)
const numeric = new Map();
for (const [state, pointer, sample, routes] of rows(numericTxt)) {
  if (state === "state") continue;
  numeric.set(pointer, { state, sample, routes });
}
if (!numeric.size) {
  process.stderr.write("CLASSIFY-CANNOT-ANSWER: the numeric survey holds no pointers\n");
  process.exit(2);
}

const matches = (pattern, value) =>
  new RegExp(`^${pattern.replace(/[.*+?^${}()|[\]\\]/g, (c) => (c === "*" ? ".*" : `\\${c}`))}$`).test(value);

const used = new Map(rules.rules.map((_, i) => [i, 0]));
const classified = [];
const unclassified = [];
for (const [pointer, n] of [...numeric.entries()].sort()) {
  const d = derived.get(pointer);
  if (d) {
    classified.push({ pointer, class: "derived-money", sample: n.sample, why: d.verdicts, routes: n.routes });
    continue;
  }
  const i = rules.rules.findIndex((r) => r.pointers.some((p) => matches(p, pointer)));
  if (i < 0) {
    unclassified.push(pointer);
    continue;
  }
  used.set(i, used.get(i) + 1);
  classified.push({ pointer, class: rules.rules[i].class, sample: n.sample, why: rules.rules[i].reason, routes: n.routes });
}
// A derived pointer the numeric survey never saw is still money (it may be null on every row).
const derivedOnly = [...derived.keys()].filter((p) => !numeric.has(p)).sort();

const stale = [...used.entries()].filter(([, c]) => c === 0).map(([i]) => rules.rules[i].name);
const count = (c) => classified.filter((x) => x.class === c).length;
const summary = {
  numericPointers: numeric.size,
  derivedMoney: count("derived-money"),
  computedMoney: count("computed-money"),
  notMoney: count("not-money"),
  unclassified: unclassified.length,
  derivedMoneyPointersNotNumericOnAnyRow: derivedOnly.length,
  derivedShareOfNumeric: `${count("derived-money")} of ${numeric.size} (${((100 * count("derived-money")) / numeric.size).toFixed(1)}%)`,
  moneyShareOfNumeric: `${count("derived-money") + count("computed-money")} of ${numeric.size}`,
  staleRules: stale,
};
const verdict = unclassified.length === 0 && stale.length === 0 ? "PASS" : "FAIL";
const report = { gate: "m2-classify-numeric-pointers", verdict, summary, unclassified, derivedOnly, classified };
if (out) fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);

if (args.includes("--ts")) {
  const esc = (s) => JSON.stringify(s);
  for (const p of [...derived.keys()].sort()) {
    const d = derived.get(p);
    process.stdout.write(`  ${esc(p)}: ${esc(`${d.verdicts}. DERIVED from the response bodies by scripts/m2/find-money-pointers.mjs (leaf key carries a verdict in money-verdicts/verdicts.json), not typed by hand. Seen on: ${d.sides}.`)},\n`);
  }
  for (const c of classified.filter((x) => x.class === "computed-money")) {
    process.stdout.write(`  ${esc(c.pointer)}: ${esc(`COMPUTED MONEY, in no column, so it has no verdict of its own. ${c.why}`)},\n`);
  }
} else {
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  for (const p of unclassified) process.stdout.write(`UNCLASSIFIED: ${p}\n`);
}
process.stderr.write(`CLASSIFY-${verdict}: ${numeric.size} numeric pointer(s), ${unclassified.length} unclassified, ${stale.length} stale rule(s)\n`);
process.exit(verdict === "PASS" ? 0 : 1);
