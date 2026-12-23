#!/usr/bin/env node
/*
 * Ticket 64, PR #61 REVIEW: every `mode: "insensitive"` filter in apps/api/src, and the TEXT COLUMN
 * each one compares — because `COLLATE "C"` changes what case-insensitive matching means.
 *
 * WHY THIS SWEEP EXISTS. PR #61 asserted that `COLLATE "C"` "can only remove a difference between
 * the two arms, never add one". That is FALSE, and the review measured it on this project's own
 * container (PostgreSQL 16.16, libc), re-measured here in
 * `scripts/m2/measure-text-collation.ts`'s ctype arms:
 *
 *     'Ä' ILIKE 'ä'      true under en_US.utf8   FALSE under COLLATE "C"
 *     lower('ÄÉÖ')       'äéö' under en_US.utf8   'ÄÉÖ' under COLLATE "C"
 *
 * `ILIKE` and `lower()`/`upper()` fold case through the collation's CTYPE, and `C`'s ctype folds
 * ASCII only. MongoDB 8.2.5 DOES fold non-ASCII (`$options: "i"`, measured), and `mode:
 * "insensitive"` is exactly what Prisma's MongoDB connector compiles to a case-insensitive regex.
 * So before 0003 the two arms AGREED on insensitive search over accented text, and after it they do
 * not: the migration converts an agreement into a divergence. Equality, `LIKE`, regex ranges,
 * DISTINCT and unique constraints are unaffected (`en_US.utf8` is deterministic, so equality was
 * already byte equality) and ALTER TYPE rebuilds the indexes.
 *
 * So the column set is no longer "every text column" by argument. It is a MEASUREMENT, and this
 * sweep is one half of it: which columns are searched insensitively. `measure-text-column-roles.mjs`
 * joins it to the ordering half and reports the overlap, which is what decides whether the two
 * requirements can be satisfied per column at all.
 *
 * The named searches:
 *   1. Every `mode:` whose value is `"insensitive"` (or a variable/ternary resolving to it, counted
 *      apart and never dropped) in a .ts file under src/, tests reported apart.
 *   2. THE KEY IT BELONGS TO: the enclosing object's own key - `{ name: { contains: s, mode: ... } }`
 *      means `name`. Read by walking backwards from the `mode:` to the brace that opens its object
 *      and taking the key in front of it.
 *   3. THE MODEL, through the shared resolver (lib/prisma-read-sites.mjs): the INNERMOST delegate
 *      call whose arguments contain the site, with the model walked through relations, so
 *      `{ tenant: { displayName: { contains, mode } } }` is judged against Tenant's table.
 *   4. PAGED: `skip` or `take` anywhere in that same call's arguments - the membership risk.
 *
 * REQUIRED SITES - on the list or the sweep is wrong:
 *   - src/controller/admin/financial/InvoiceController.ts  invoiceNumber + tenant.displayName +
 *     unit.unitNumber, PAGED. The review's named case: `?search=ö` against a tenant `Özdemir`
 *     returns the invoice on MongoDB and nothing on PostgreSQL once the column collates "C".
 *   - src/services/supplier/supplier.service.ts  listSuppliers' name/phone search.
 *   - src/business/pm/person-links.ts  email `equals` + insensitive, which is not even an A/B
 *     question: it stops matching an address differing only in non-ASCII case.
 *
 * VERDICT (exit code; the JSON's `verdict` says the same): 0 = every required site is on the list
 * with its expected tags and every `mode:` found resolved to a key; 1 = not; 2 = could not answer.
 *
 * TICKET 87 adds the NESTING each mode sits in (top-level, not-beside-mode, mode-under-not) and the
 * operators at the top of its filter object, so the census sees shapes under nesting; and a
 * mode-under-not site fails the verdict, because no engine accepts that shape.
 *
 * Usage: node scripts/m2/sweep-insensitive-text.mjs [--json]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildResolver, listFiles, stripComments, readValue } from "./lib/prisma-read-sites.mjs";

const API = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const ROOT = path.join(API, "src");
const json = process.argv.includes("--json");

const cannot = (why) => {
  console.log(JSON.stringify({ verdict: "CANNOT-ANSWER", reason: why }, null, 2));
  console.error(`SWEEP-INSENSITIVE-TEXT-CANNOT-ANSWER: ${why}`);
  process.exit(2);
};

let r;
try {
  r = buildResolver(fs.readFileSync(path.join(API, "prisma", "schema.postgres.prisma"), "utf8"));
} catch (e) {
  cannot(String(e));
}
if (r.textCount === 0) cannot("the schema holds no String scalar, which cannot be right");

/**
 * The key whose object contains the offset `at`: scan backwards for the `{` that opens this object
 * (depth-aware), then take the identifier before the `:` in front of it.
 */
function owningKey(text, at) {
  let depth = 0;
  for (let i = at; i >= 0; i--) {
    const c = text[i];
    if (c === "}") depth++;
    else if (c === "{") {
      if (depth === 0) {
        const before = text.slice(Math.max(0, i - 160), i);
        // `{ name: { contains, mode } }` - the key in front of the brace
        const asKey = /([A-Za-z_$][\w$]*)\s*:\s*$/.exec(before);
        if (asKey) return asKey[1];
        // `where.name = { contains, mode }` - the key is in the ASSIGNMENT PATH, not the object
        const asAssign = /\.([A-Za-z_$][\w$]*)\s*=\s*$/.exec(before);
        if (asAssign) return asAssign[1];
        return null;
      }
      depth--;
    }
  }
  return null;
}

/**
 * Ticket 87: the keys at the TOP of an object literal's text (depth 1 only), so a site can say
 * whether `not` sits beside its `mode` or the `mode` sits inside a `not`. Quote- and depth-aware.
 */
function topLevelKeys(objText) {
  const keys = [];
  let depth = 0;
  let q = null;
  for (let i = 0; i < objText.length; i++) {
    const c = objText[i];
    if (q) {
      if (c === "\\") i++;
      else if (c === q) q = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") q = c;
    else if (c === "{" || c === "[" || c === "(") depth++;
    else if (c === "}" || c === "]" || c === ")") depth--;
    else if (depth === 1 && /[A-Za-z_$]/.test(c) && !/[\w$]/.test(objText[i - 1] ?? "")) {
      const m = /^([A-Za-z_$][\w$]*)\s*:/.exec(objText.slice(i));
      if (m) keys.push(m[1]);
      while (i + 1 < objText.length && /[\w$]/.test(objText[i + 1])) i++;
    }
  }
  return keys;
}

const sites = [];
const dropped = []; // `mode:` keys that are not Prisma's, with the reason each was dropped
for (const file of listFiles(ROOT)) {
  const rel = path.relative(API, file).split(path.sep).join("/");
  const text = stripComments(fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n"));
  const roots = r.roots(text);
  const lineOf = (i) => text.slice(0, i).split("\n").length;
  for (const m of text.matchAll(/\bmode\s*:\s*([^,}\n]+)/g)) {
    const raw = m[1].trim();
    // `"insensitive" as const` is a literal too: the codebase writes both.
    const literal = /^["'`]insensitive["'`](\s+as\s+const)?$/.test(raw);
    const isDefault = /^["'`]default["'`](\s+as\s+const)?$/.test(raw);
    if (isDefault) continue;
    const dynamic = !literal;
    // a dynamic mode is counted apart and NEVER dropped: it may be "insensitive" at runtime
    const ownKey = owningKey(text, m.index);
    const { model, root } = r.resolveModelAt(roots, m.index);
    const paged = r.pagedAt(roots, m.index, text);
    // the operator the insensitive mode qualifies, for the report
    const objStart = (() => {
      let depth = 0;
      for (let i = m.index; i >= 0; i--) {
        if (text[i] === "}") depth++;
        else if (text[i] === "{") { if (depth === 0) return i; depth--; }
      }
      return -1;
    })();
    const obj = objStart >= 0 ? readValue(text, objStart).value : "";
    /*
     * Ticket 87: the NESTING the mode sits in. `{ name: { not: { contains, mode } } }` puts the
     * mode's own object under `not`, so its owning key is `not` and the FIELD is one object further
     * out; `{ name: { mode, not: {...} } }` puts `not` beside it. Both are recorded, because the
     * seam's top-level-only test is exactly what a nested shape slips past.
     */
    const modeUnderNot = ownKey === "not";
    const key = modeUnderNot && objStart > 0 ? owningKey(text, objStart - 1) : ownKey;
    const topKeys = topLevelKeys(obj);
    const nesting = modeUnderNot ? "mode-under-not" : topKeys.includes("not") ? "not-beside-mode" : "top-level";
    const ops = [...obj.matchAll(/\b(contains|startsWith|endsWith|equals|in|notIn|not|search)\s*:/g)].map((x) => x[1]);
    /*
     * IS THIS A PRISMA `mode` AT ALL? `mode:` is an ordinary key name in this codebase - a
     * PeriodApportionmentMode annotation, a `mode: input` argument, a period mode on a request -
     * and 32 of the first run's 58 "unresolved" sites were exactly that. Prisma's `mode` only ever
     * appears INSIDE a string filter, beside one of its operators, so the presence of an operator
     * in the same object is the test. A site that fails it is NOT A SITE and is dropped with its
     * reason, rather than carried as an unresolved one and inflating the number that matters.
     */
    const f = key && model ? r.field(model, key) : undefined;
    const column = key && model && f && f.type === "String" && !f.relation && !f.list ? r.dbNameOf(model, key) : null;
    if (ops.length === 0) {
      dropped.push({ file: rel, line: lineOf(m.index), key, value: raw, why: "no Prisma string-filter operator in the same object: this is not a Prisma `mode`" });
      continue;
    }
    sites.push({
      file: rel,
      line: lineOf(m.index),
      test: /\.test\.ts$/.test(rel),
      literalInsensitive: literal,
      dynamicMode: dynamic ? raw : undefined,
      key,
      model,
      rootedBy: root ? root.from : null,
      column,
      operators: [...new Set(ops)].sort(),
      topLevelOperators: [...new Set(topKeys.filter((k) => k !== "mode"))].sort(),
      nesting,
      paged,
    });
  }
}

const real = sites.filter((s) => !s.test);
const resolved = real.filter((s) => s.column);
const unresolved = real.filter((s) => !s.column);
const columns = [...new Set(resolved.map((s) => s.column))].sort();
const pagedColumns = [...new Set(resolved.filter((s) => s.paged === true).map((s) => s.column))].sort();

const requires = [
  { what: "listInvoices search (invoiceNumber + tenant.displayName + unit.unitNumber), PAGED", file: "src/controller/admin/financial/InvoiceController.ts", paged: true },
  { what: "listSuppliers search (name, phone)", file: "src/services/supplier/supplier.service.ts", paged: null },
  { what: "person-links email equals+insensitive (not an A/B question: it stops matching)", file: "src/business/pm/person-links.ts", paged: null },
];
const required = requires.map((q) => {
  const hits = resolved.filter((s) => s.file === q.file);
  return { ...q, ok: hits.length > 0 && (q.paged === null || hits.some((h) => h.paged === q.paged)), columns: [...new Set(hits.map((h) => h.column))].sort() };
});

// Ticket 87: a mode under `not` is not valid Prisma on either engine (NestedStringFilter has no
// `mode`; measured by scripts/m2/probe-nested-not-mode.ts) and the seam now refuses it - so a source
// site written that way is a request that fails, and the sweep fails with it.
const modeUnderNot = real.filter((s) => s.nesting === "mode-under-not");
const byNesting = {};
for (const s of real) byNesting[s.nesting] = (byNesting[s.nesting] ?? 0) + 1;
const operatorShapes = {};
for (const s of real) {
  const shape = `${s.nesting}:${s.topLevelOperators.join("+") || "-"}`;
  operatorShapes[shape] = (operatorShapes[shape] ?? 0) + 1;
}
const verdict = required.every((q) => q.ok) && unresolved.length === 0 && modeUnderNot.length === 0 ? "PASS" : "FAIL";
const perFile = {};
for (const s of real) (perFile[s.file] ??= []).push(s.column ?? `UNRESOLVED(${s.key}@${s.line})`);

const report = {
  verdict,
  ticket: "64",
  why: "COLLATE \"C\" folds ASCII only, so an insensitive search over accented text stops agreeing with MongoDB - measured, not assumed",
  sweptAt: new Date().toISOString(),
  counts: {
    modeSites: sites.length,
    nonTest: real.length,
    resolvedToAColumn: resolved.length,
    unresolved: unresolved.length,
    dynamicMode: real.filter((s) => s.dynamicMode).length,
    droppedNotPrismaMode: dropped.length,
    distinctColumns: columns.length,
    distinctFiles: Object.keys(perFile).length,
    pagedSites: real.filter((s) => s.paged === true).length,
    distinctPagedColumns: pagedColumns.length,
    byNesting,
    modeUnderNot: modeUnderNot.length,
  },
  operatorShapes,
  modeUnderNotSites: modeUnderNot,
  required,
  insensitiveColumns: columns,
  insensitiveColumnsOnPagedReads: pagedColumns,
  unresolvedSites: unresolved,
  droppedNonPrismaModeKeys: dropped,
  perFile: Object.fromEntries(Object.entries(perFile).map(([f, cs]) => [f, [...new Set(cs)].sort()])),
  sites: real,
};

console.log(JSON.stringify(json ? report : { verdict, counts: report.counts, required: required.map((q) => ({ what: q.what, ok: q.ok, columns: q.columns })) }, null, 2));
console.error(
  verdict === "PASS"
    ? `SWEEP-INSENSITIVE-TEXT-PASS: ${real.length} non-test site(s) over ${columns.length} distinct text column(s), ${report.counts.pagedSites} of them PAGED`
    : `SWEEP-INSENSITIVE-TEXT-FAIL: ${[...required.filter((q) => !q.ok).map((q) => `required site missing: ${q.what}`), ...(unresolved.length ? [`${unresolved.length} site(s) whose column could not be resolved`] : []), ...(modeUnderNot.length ? [`${modeUnderNot.length} site(s) with mode nested under not (ticket 87): ${modeUnderNot.map((x) => `${x.file}:${x.line}`).join(", ")}`] : [])].join("; ")}`,
);
process.exit(verdict === "PASS" ? 0 : 1);
