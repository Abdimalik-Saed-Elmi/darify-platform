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

/*
 * TWO ROOTS, not one. The first version swept `src/` only, and the review's own sweep of
 * `apps/api/scripts` found EIGHT more absence arms there - the comparator's lane and rules files
 * and two backfills - every one of them already carrying a null sibling, so no live defect, but
 * ungated. A gate that stops at `src/` would let the next one in through a lane definition, and a
 * lane definition is exactly where a filter shape is written these days.
 */
const API = new URL("../../", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const argv = process.argv.slice(2);
const reportArg = argv.find((a) => a.startsWith("--report="));
/* `--root=<dir>` (repeatable) replaces the two defaults. It exists so the GATE CAN BE REDDENED ON
 * DEMAND: src/utils/isset-null-arm-sweep.test.ts points it at a temp directory holding a planted
 * offender in BOTH arm forms - the plain literal and the `as`-cast - and asserts exit 1 with both
 * named. A gate nobody has seen fail is a gate nobody has tested. */
const rootArgs = argv.filter((a) => a.startsWith("--root=")).map((a) => a.slice("--root=".length));
const ROOTS = rootArgs.length ? rootArgs : [join(API, "src"), join(API, "scripts")];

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

/*
 * UNWRAP THE CASTS BEFORE LOOKING AT ANYTHING, and this is the whole reason the first version of
 * this gate was not a gate. `node.elements.filter(ts.isObjectLiteralExpression)` DISCARDS an array
 * element that is an `as`-cast - and `nullOrUnsetArms` (utils/mongo-filters.ts:141) returns
 * exactly that form:
 *
 *   return [{ [field]: null } as Record<F, null>, { [field]: { isSet: false } } as Record<F, ...>];
 *
 * which is the file's own house style, ten lines above the site this gate was built to protect,
 * and it was ABSENT from the first census of 21 arms. The review planted both forms: the plain
 * literal was flagged and the `as`-cast was invisible. So F16's own shape, written the way this
 * file writes it, would have re-entered silently past a green gate.
 *
 * `satisfies` and a parenthesised expression hide a literal the same way, and so does the legacy
 * `<T>x` assertion, so all four are unwrapped - here, and inside both predicates below, because an
 * arm can be cast at the element AND the value can be cast inside it.
 */
const unwrap = (n) => {
  let x = n;
  while (x && (ts.isAsExpression(x) || ts.isSatisfiesExpression?.(x) || ts.isParenthesizedExpression(x) || ts.isTypeAssertionExpression?.(x))) x = x.expression;
  return x;
};
const asObject = (n) => { const u = unwrap(n); return u && ts.isObjectLiteralExpression(u) ? u : null; };

/** Does this object literal say `<field>: null`? */
function selectsNull(node, field) {
  const obj = asObject(node);
  if (!obj) return false;
  for (const p of obj.properties) {
    if (!ts.isPropertyAssignment(p)) continue;
    if (nameOf(p) !== field) continue;
    if (unwrap(p.initializer)?.kind === ts.SyntaxKind.NullKeyword) return true;
  }
  return false;
}

/** Does this object literal say `<field>: { isSet: false }`? */
function selectsAbsent(node, field) {
  const obj = asObject(node);
  if (!obj) return false;
  for (const p of obj.properties) {
    if (!ts.isPropertyAssignment(p)) continue;
    if (nameOf(p) !== field) continue;
    const v = asObject(p.initializer);
    if (!v) continue;
    for (const q of v.properties) {
      if (ts.isPropertyAssignment(q) && nameOf(q) === "isSet" && unwrap(q.initializer)?.kind === ts.SyntaxKind.FalseKeyword) return true;
    }
  }
  return false;
}

let bad = 0;
const sites = [];
let isSetArms = 0;
let filesSwept = 0;
try {
  const files = ROOTS.flatMap((r) => walkFiles(r));
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    filesSwept += 1;
    if (!text.includes("isSet")) continue;
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const visit = (node) => {
      /* An arm list: an array literal (the OR's value, or the array a helper returns). */
      if (ts.isArrayLiteralExpression(node)) {
        const arms = node.elements.map(asObject).filter(Boolean);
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
          /* `join` normalises to backslashes on Windows while a `--root=` argument arrives with
           * forward ones, so a raw startsWith never matches: compare resolved paths. */
          const base = ROOTS.find((r) => !relative(r, file).startsWith("..")) ?? API;
          const site = { file: relative(rootArgs.length ? base : API, file).split(String.fromCharCode(92)).join("/"), line: line + 1, field, hasNullSibling, arms: node.getText(sf).replace(/\s+/g, " ").slice(0, 200) };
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
  roots: ROOTS.map((r) => (rootArgs.length ? r : relative(API, r)).split(String.fromCharCode(92)).join("/")),
  filesSwept,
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
