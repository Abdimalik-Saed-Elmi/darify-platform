#!/usr/bin/env node
/*
 * TICKET 78 - RESPONSE NEUTRALITY, PROVEN BY BYTES RATHER THAN ASSERTED.
 *
 * The ticket's claim is that Prisma already returns `null` for a field a document never held, so
 * normalising the DATA cannot change a RESPONSE unless a `: null` filter or an `isSet` clause is
 * involved. That is a claim about bodies, so it is judged on bodies: two from-nothing runs of the
 * SAME lane, one with the backfill and one without, each dumping every compared body with
 * `--dump-bodies`, and this script asking whether the two dumps are byte-identical.
 *
 * It compares the files, not a summary of them: same file names, same byte length, same sha256.
 * A body that moved is NAMED with the first byte offset at which the two differ, so a difference
 * is never reported as "something changed".
 *
 *   node scripts/m2/compare-dumped-bodies.mjs <dirA> <dirB> [out.json]
 *
 * Verdict is the exit code: 0 byte-identical, 1 a body moved, 2 it could not answer.
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const [dirA, dirB, outJson] = process.argv.slice(2);
if (!dirA || !dirB) { console.error("usage: <dirA> <dirB> [out.json]"); process.exit(2); }
for (const d of [dirA, dirB]) if (!existsSync(d)) { console.error(`CANNOT ANSWER: no directory ${d}`); process.exit(2); }

const list = (d) => readdirSync(d).filter((n) => n.endsWith(".json")).sort();
const a = list(dirA), b = list(dirB);
if (!a.length) { console.error(`CANNOT ANSWER: ${dirA} holds no dumped body, so "identical" would be vacuous`); process.exit(2); }

const onlyInA = a.filter((n) => !b.includes(n));
const onlyInB = b.filter((n) => !a.includes(n));
const moved = [];
let identical = 0;
for (const name of a.filter((n) => b.includes(n))) {
  const ba = readFileSync(join(dirA, name)), bb = readFileSync(join(dirB, name));
  const sa = createHash("sha256").update(ba).digest("hex"), sb = createHash("sha256").update(bb).digest("hex");
  if (sa === sb) { identical += 1; continue; }
  let at = 0;
  while (at < ba.length && at < bb.length && ba[at] === bb[at]) at += 1;
  const route = (() => { try { return JSON.parse(ba.toString("utf8")).route; } catch { return null; } })();
  moved.push({
    body: name, route,
    bytes: [ba.length, bb.length], sha256: [sa, sb], firstDifferingByteOffset: at,
    around: [ba.toString("utf8").slice(Math.max(0, at - 90), at + 90), bb.toString("utf8").slice(Math.max(0, at - 90), at + 90)],
  });
}
const bad = moved.length || onlyInA.length || onlyInB.length;
const report = {
  verdict: bad ? "A BODY MOVED" : "EVERY BODY BYTE-IDENTICAL",
  dirA, dirB,
  bodiesCompared: identical + moved.length,
  byteIdentical: identical,
  bodiesThatMoved: moved.length,
  onlyInA, onlyInB, moved,
};
const text = JSON.stringify(report, null, 1);
if (outJson) writeFileSync(outJson, text); else console.log(text);
console.error(`${report.verdict}: ${identical} of ${identical + moved.length} dumped bodies byte-identical${onlyInA.length + onlyInB.length ? `, ${onlyInA.length + onlyInB.length} present in only one run` : ""}`);
for (const m of moved.slice(0, 10)) console.error(`  MOVED ${m.body} ${m.route ?? ""} at byte ${m.firstDifferingByteOffset}`);
process.exit(bad ? 1 : 0);
