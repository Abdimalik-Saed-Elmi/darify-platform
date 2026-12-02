#!/usr/bin/env node
/*
 * M2 (m2-core-admin) — PUT THE HAND-WRITTEN REASONS INTO THE RECORDED DECLARATION.
 *
 * `run.ts --record` writes every class the run found with `reason: "TO BE WRITTEN BY HAND"` and
 * exits 2, because a recording run is not a verdict. This fills those reasons in from
 * scripts/m2/difference-reasons.json, where they are written BY HAND, ONE PER CAUSE rather than one
 * per class - 108 classes in this lane come from fourteen causes, and fourteen reasons a person
 * actually wrote are worth more than 108 copies of a sentence.
 *
 * IT REFUSES TO LEAVE A REASON UNWRITTEN. A class that matches no rule keeps "TO BE WRITTEN BY
 * HAND", and this exits 1 naming it, so the declaration cannot quietly become a list. A rule that
 * matches NO class is reported and fails too: a reason for a difference that no longer exists is
 * a stale declaration, which is the failure mode the golden master paid for on 16 November.
 *
 * It never touches `membersSha` or `members`: the content pinning is the comparator's, and a script
 * that could rewrite it could hide a moved difference.
 *
 *   node scripts/m2/declare-differences.mjs <expected-differences.json> [--check]
 *
 *   0 = every class has a hand-written reason and every rule was used
 *   1 = one did not, and it is named
 *   2 = the gate cannot answer
 */
import fs from 'node:fs';
import path from 'node:path';

const file = process.argv[2];
const checkOnly = process.argv.includes('--check');
const REASONS = process.env.M2_REASONS || path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), 'difference-reasons.json');

function cannotAnswer(message) {
  console.log(JSON.stringify({ verdict: 'CANNOT ANSWER', reason: message }, null, 2));
  console.error(`DECLARE-DIFFERENCES: ${message}`);
  process.exit(2);
}
if (!file) cannotAnswer('usage: declare-differences.mjs <expected-differences.json> [--check]');
if (!fs.existsSync(file)) cannotAnswer(`the recorded declaration is missing: ${file}`);
if (!fs.existsSync(REASONS)) cannotAnswer(`the reasons file is missing: ${REASONS}`);

const expected = JSON.parse(fs.readFileSync(file, 'utf8'));
const reasons = JSON.parse(fs.readFileSync(REASONS, 'utf8'));
if (!expected.classes || !Object.keys(expected.classes).length) cannotAnswer('the recorded declaration holds no classes');
if (!Array.isArray(reasons.rules) || !reasons.rules.length) cannotAnswer('the reasons file holds no rules');

/** `*` stands for any run of characters; everything else is literal. */
const matches = (pattern, value) => {
  if (pattern === '*') return true;
  const rx = new RegExp(`^${pattern.replace(/[.*+?^${}()|[\]\\]/g, (c) => (c === '*' ? '.*' : `\\${c}`))}$`);
  return rx.test(value);
};

const used = new Map(reasons.rules.map((_, i) => [i, 0]));
const unmatched = [];
for (const [name, klass] of Object.entries(expected.classes)) {
  // A class name is "<METHOD> <route> <normalised pointer>", which is how --record builds it (the
  // route half of a difference key is `${method} ${path}`). The method is dropped before matching,
  // because every route in M2 is a GET by construction and a rule naming the path is clearer.
  /*
   * Split on the FIRST two spaces, never the last: a POINTER CAN CONTAIN A SPACE. The comparator's
   * own name for an HTTP status difference is the pointer `/(http status)`, and splitting on the
   * last space made the route `GET .../(http` and the pointer `status)`, so the five status classes
   * - the loudest differences in this lane - were the five that matched no reason.
   */
  const parts = name.split(' ');
  const route = parts[1];
  const pointer = parts.slice(2).join(' ');
  const i = reasons.rules.findIndex(
    (r) => matches(r.route, route) && (r.pointers ?? [r.pointer]).some((p) => matches(p, pointer)),
  );
  if (i < 0) {
    unmatched.push(name);
    continue;
  }
  used.set(i, used.get(i) + 1);
  const rule = reasons.rules[i];
  klass.reason = rule.reason;
  klass.cause = rule.name;
  klass.needsReviewer = rule.needsReviewer !== false;
}

const stale = [...used.entries()].filter(([, n]) => n === 0).map(([i]) => reasons.rules[i].name);

for (const [i, n] of [...used.entries()].sort()) console.log(`${String(n).padStart(4)} class(es)  ${reasons.rules[i].name}`);
if (unmatched.length) {
  console.log('\n# THESE CLASSES MATCH NO HAND-WRITTEN REASON, so they are a list and not a declaration:');
  for (const n of unmatched) console.log(`#   ${n}`);
}
if (stale.length) {
  console.log('\n# THESE REASONS MATCHED NOTHING, so they are stale declarations:');
  for (const n of stale) console.log(`#   ${n}`);
}

if (unmatched.length || stale.length) {
  console.error(`DECLARE-DIFFERENCES: ${unmatched.length} class(es) with no reason, ${stale.length} stale reason(s)`);
  process.exit(1);
}

const total = Object.values(expected.classes).reduce((a, c) => a + c.members, 0);
// m2-inventory: a lane's own reasons file may carry the note, so another lane's provenance is not stamped on it.
// A cause is a rule NAME (klass.cause = rule.name): one cause may need several rules when it reaches
// several route shapes (m2-maintenance-suppliers' collation cause), so causes are counted by name, not by rule.
const causeCount = new Set(reasons.rules.map((r) => r.name)).size;
// The ' in N reason rule(s)' suffix appears only when a cause needed several rules, so a lane with one rule
// per cause regenerates the exact note it always did.
const rulesSuffix = reasons.rules.length !== causeCount ? ` in ${reasons.rules.length} reason rule(s)` : '';
expected.note = typeof reasons.note === 'string' ? `${reasons.note} ${Object.keys(expected.classes).length} class(es), ${total} difference(s), from ${causeCount} cause(s)${rulesSuffix}.` :
  `THE A/B COMPARATOR'S DECLARED DIFFERENCES — M2 lane m2-core-admin, 25 November 2026. ${Object.keys(expected.classes).length} ` +
  `class(es), ${total} difference(s), from ${reasons.rules.length} CAUSES, each with a reason written by hand and each pinned by ` +
  `membersSha (the sha256 of its members' sorted key|contentSha lines). A class that gains a member, loses one, or whose content ` +
  `changes anywhere fails the run and the report names both hashes. EVERY CLASS HERE NEEDS A REVIEWER: a declared difference is not ` +
  `a PASS - somebody decided the difference was acceptable, and that is a human verdict again. RECORDED AGAINST: MongoDB 8.2.5 ` +
  `database m2_core_admin_mongo (replica set m2core, port 27201), PostgreSQL 16.16 database m2_core_admin_pg, both loaded by ` +
  `scripts/ab-comparator/fixture.ts from 33 collections of m2_core_admin_src (631 rows), the lane's own copy of sukaan_b23_test; ` +
  `monorepo main 0a0ee64d. See scripts/m2/difference-reasons.json for the reasons as a person wrote them.`;

if (checkOnly) {
  console.log('\n# --check: every class has a reason and every reason was used; nothing written.');
  process.exit(0);
}
fs.writeFileSync(file, `${JSON.stringify(expected, null, 2)}\n`);
console.log(`\n# wrote ${Object.keys(expected.classes).length} class(es), ${total} difference(s), ${causeCount} cause(s)${rulesSuffix} to ${file}`);
