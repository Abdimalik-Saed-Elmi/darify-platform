#!/usr/bin/env node
/*
 * TICKET 78 - THE GATE THAT MAKES F16 UN-REINTRODUCIBLE: find every filter arm that enumerates
 * ABSENCE without also enumerating NULL.
 *
 * F16, measured in this ticket: `notTrue` offered MongoDB the arms `{ f: false }` and
 * `{ f: { isSet: false } }`. Both are correct while a field is either false or NEVER WRITTEN.
 * Ticket 78's backfill writes an explicit null into every absent optional scalar, and an explicit
 * null matches NEITHER arm - so all 90 `FinancialPayment` rows dropped out of four money paths on
 * MongoDB while PostgreSQL kept them. The defect has nothing to grep for in the broken form: the
 * code did not change, the DATA did.
 *
 * So this sweeps the shape instead. For every `{ isSet: false }` in an `OR` array, it asks whether
 * a SIBLING arm of the same OR selects the same field being null. If none does, the filter cannot
 * match a normalised document and the site is reported.
 *
 * It is a SYNTACTIC gate on purpose: it reads the TypeScript AST and knows nothing about which
 * database is live or which collection is ragged today, because "ragged today" is exactly the
 * property that changes under the backfill and cannot be a gate's premise.
 *
 *   node scripts/m2/sweep-isset-without-null-arm.mjs [--report=<out.json>]
 *
 * Verdict is the exit code: 0 every absence arm has a null sibling, 1 one does not, 2 it could not
 * answer. Test files are swept too - a test that encodes the old shape is how it comes back.
 */
import { writeFileSync } from "node:fs";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

const ROOT = new URL("../../src/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const reportArg = process.argv.slice(2).find((a) => a.startsWith("--report="));

function walkFiles(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walkFiles(p, out);
    else if (/\.ts$/.test(name)) out.push(p);
  }
  return out;
}

/** The field a property name refers to: `foo: ...` or `[field]: ...` (a computed name, reported as its text). */
const nameOf = (p) =>
  ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)
    ? p.name.text
    : ts.isComputedPropertyName(p.name)
      ? p.name.expression.getText()
      : null;

/** Does this object literal say `<field>: null`? */
function selectsNull(obj, field) {
  if (!ts.isObjectLiteralExpression(obj)) return false;
  for (const p of obj.properties) {
    if (!ts.isPropertyAssignment(p)) continue;
    if (nameOf(p) !== field) continue;
    if (p.initializer.kind === ts.SyntaxKind.NullKeyword) return true;
  }
  return false;
}

/** Does this object literal say `<field>: { isSet: false }`? */
function selectsAbsent(obj, field) {
  if (!ts.isObjectLiteralExpression(obj)) return false;
  for (const p of obj.properties) {
    if (!ts.isPropertyAssignment(p)) continue;
    if (nameOf(p) !== field) continue;
    const v = p.initializer;
    if (!ts.isObjectLiteralExpression(v)) continue;
    for (const q of v.properties) {
      if (ts.isPropertyAssignment(q) && nameOf(q) === "isSet" && q.initializer.kind === ts.SyntaxKind.FalseKeyword) return true;
    }
  }
  return false;
}

let bad = 0;
const sites = [];
let isSetArms = 0;
try {
  for (const file of walkFiles(ROOT)) {
    const text = readFileSync(file, "utf8");
    if (!text.includes("isSet")) continue;
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const visit = (node) => {
      /* An arm list: an array literal (the OR's value, or the array a helper returns). */
      if (ts.isArrayLiteralExpression(node)) {
        const arms = node.elements.filter(ts.isObjectLiteralExpression);
        /* Which fields does this arm list select as ABSENT? */
        const fields = new Set();
        for (const arm of arms) {
          for (const p of arm.properties) {
            if (ts.isPropertyAssignment(p) && selectsAbsent(arm, nameOf(p))) fields.add(nameOf(p));
          }
        }
        for (const field of fields) {
          isSetArms += 1;
          const hasNullSibling = arms.some((arm) => selectsNull(arm, field));
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          const site = { file: relative(ROOT, file).split(String.fromCharCode(92)).join("/"), line: line + 1, field, hasNullSibling, arms: node.getText(sf).replace(/\s+/g, " ").slice(0, 200) };
          sites.push(site);
          if (!hasNullSibling) bad += 1;
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
} catch (e) {
  console.error("SWEEP CANNOT ANSWER: " + String(e.message || e).split(String.fromCharCode(10))[0]);
  process.exit(2);
}

const offenders = sites.filter((s) => !s.hasNullSibling);
const report = {
  verdict: bad ? "AN ABSENCE ARM HAS NO NULL SIBLING" : "EVERY ABSENCE ARM HAS A NULL SIBLING",
  absenceArmsFound: isSetArms,
  withoutANullSibling: offenders.length,
  offenders,
  sites,
};
const text = JSON.stringify(report, null, 1);
if (reportArg) writeFileSync(reportArg.slice("--report=".length), text); else console.log(text);
console.error(`${report.verdict}: ${isSetArms} absence arm(s), ${offenders.length} with no null sibling`);
for (const o of offenders) console.error(`  ${o.file}:${o.line} ${o.field}`);
process.exit(bad ? 1 : 0);
