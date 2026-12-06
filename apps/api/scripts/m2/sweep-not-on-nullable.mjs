#!/usr/bin/env node
/*
 * Ticket 93: every NEGATED filter in apps/api/src - a field-level `not:` or `notIn:` and a where-level
 * `NOT:` - resolved to the model and field it negates, and classified by whether that field can hold
 * NULL on PostgreSQL.
 *
 * WHY. Ticket 87's probe measured that a plain `{ f: { not: "x" } }` on an OPTIONAL field answers
 * differently on the two engines once ticket 78's backfill has written explicit nulls: MongoDB returns
 * the row whose field is an explicit null, PostgreSQL does not (SQL's `NULL <> 'x'` is NULL, not true).
 * A negation over a REQUIRED field cannot hold NULL and is not at risk. One over an OPTIONAL field is,
 * and this census says how many there are and where.
 *
 * The named searches, in .ts files under src/ (tests and comments excluded):
 *   1. `not:`   - its FIELD is the key of the object it sits in (`{ status: { not: X } }` -> status),
 *                 walked out through a nested `not`. `not: null` is the "is set" shape and is
 *                 recorded as `is-set`: it means IS NOT NULL on both engines and is not at risk.
 *   2. `notIn:` - the same key rule.
 *   3. `NOT:`   - a where-level negation: every scalar LEAF inside its value is a negated field.
 *                 A value that is an identifier is recorded `variable` with the identifier named.
 * The model is resolved through the shared resolver (lib/prisma-read-sites.mjs), so a filter built on
 * an annotated variable or handed to a delegate call is placed too. A site that cannot be placed is
 * recorded `unresolved` with its reason, never dropped.
 *
 * Classification: `optional` (PostgreSQL column nullable: AT RISK), `required` (no risk), `is-set`
 * (`not: null`, no risk), `relation` (the key is a relation, not a scalar), `unresolved`.
 * Optionality is read from schema.postgres.prisma (the arm that has NULL semantics) and the MongoDB
 * schema's own flag is recorded beside it.
 *
 * DETERMINISTIC: no timestamp, sites in file/line order, so two runs on one tree are byte-identical.
 * Exit 0 always when it could answer (a census, not a gate); 2 = could not answer.
 *
 * Usage: node scripts/m2/sweep-not-on-nullable.mjs [--json]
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
  process.exit(2);
};

let pg, mg;
try {
  pg = buildResolver(fs.readFileSync(path.join(API, "prisma", "schema.postgres.prisma"), "utf8"));
  mg = buildResolver(fs.readFileSync(path.join(API, "prisma", "schema.prisma"), "utf8"));
} catch (e) {
  cannot(String(e));
}

/** The key whose object literal contains offset `at` (depth-aware), or null. */
function owningKey(text, at) {
  let depth = 0;
  for (let i = at; i >= 0; i--) {
    const c = text[i];
    if (c === "}") depth++;
    else if (c === "{") {
      if (depth === 0) {
        const before = text.slice(Math.max(0, i - 160), i);
        const asKey = /([A-Za-z_$][\w$]*)\s*:\s*$/.exec(before);
        if (asKey) return { key: asKey[1], brace: i };
        const asAssign = /\.([A-Za-z_$][\w$]*)\s*=\s*$/.exec(before);
        if (asAssign) return { key: asAssign[1], brace: i };
        if (/[A-Za-z_$][\w$]*\?\s*:\s*$/.test(before)) return { key: "?:", brace: i };
        const computed = /\[([^\]]+)\]\s*:\s*$/.exec(before);
        if (computed) return { key: `[${computed[1].trim()}]`, brace: i };
        return { key: null, brace: i };
      }
      depth--;
    }
  }
  return { key: null, brace: -1 };
}

const PRISMA_OPS = new Set(["equals", "in", "notIn", "lt", "lte", "gt", "gte", "contains", "startsWith", "endsWith", "mode", "not", "has", "hasSome", "hasEvery", "isEmpty", "isSet", "search"]);

/** Every PostgreSQL model carrying a scalar `key`, and whether it is optional on any of them. */
function carriers(key) {
  const out = [];
  for (const [model, fields] of pg.fieldsOf) {
    const f = fields.get(key);
    if (f && !f.relation) out.push({ model, optional: f.optional });
  }
  return out;
}

/*
 * When no root places the site, two facts still classify it without guessing:
 *   - the call it sits in names a delegate the schema does not have (`prisma.ticket`, dead code
 *     typed `any`): it reaches no database, recorded `no-such-model`;
 *   - the key is REQUIRED ON EVERY MODEL that carries it (`id`): whatever the model, it cannot be
 *     NULL, recorded `required` with `placedBy: "every-carrier-required"`.
 * Anything else stays `unresolved`.
 */
function unplaced(text, at, key) {
  const before = text.slice(0, at);
  const calls = [...before.matchAll(/\.([A-Za-z_$][\w$]*)\s*\.\s*(?:find\w*|aggregate|groupBy|count|update\w*|delete\w*|upsert)\s*\(/g)];
  const last = calls[calls.length - 1];
  if (last && !pg.fieldsOf.has(last[1]) && readValue(text, last.index + last[0].length - 1).end > at) {
    return { klass: "no-such-model", reason: `the enclosing call names delegate "${last[1]}", which neither schema has` };
  }
  if (key && !key.startsWith("[") && key !== "?:") {
    const cs = carriers(key);
    if (cs.length && cs.every((c) => !c.optional)) return { klass: "required", placedBy: "every-carrier-required", carriers: cs.length };
    if (cs.length) return { klass: "unresolved", reason: `no model encloses the site, and "${key}" is optional on ${cs.filter((c) => c.optional).map((c) => c.model).join(", ")}` };
  }
  return { klass: "unresolved", reason: "no model encloses the site" };
}

const LOGICAL = new Set(["AND", "OR", "NOT"]);
/** The three MongoDB scalar lists the PostgreSQL schema turned into join tables (postgres-translated-fields.ts LINK_LISTS). */
const LINK_LISTS = new Set(["user.utilityCompanyIds", "utilityCompany.assignedBuildingIds", "promoCode.companyIds"]);

function classify(model, key) {
  if (key === "?:") return { klass: "type-annotation" };
  if (model && LINK_LISTS.has(`${model}.${key}`)) return { klass: "link-list", reason: "a join table on PostgreSQL: the seam rewrites it to a relation filter, which has no NULL" };
  if (!model) return { klass: "unresolved", reason: "no model encloses the site" };
  if (!key) return { klass: "unresolved", reason: "no owning key" };
  if (key.startsWith("[")) return { klass: "unresolved", reason: `computed key ${key}` };
  const f = pg.field(model, key);
  if (!f) return { klass: "unresolved", reason: `${model}.${key} is not a PostgreSQL field` };
  if (f.relation) return { klass: "relation" };
  const m = mg.field(model, key);
  return {
    klass: f.optional ? "optional" : "required",
    type: f.type,
    column: pg.dbNameOf(model, key),
    mongoOptional: m ? m.optional : null,
  };
}


/*
 * The scalar leaves of a where-object's text, walked through AND/OR/NOT and the relation operators
 * (some/every/none/is/isNot) into the related model. The shared resolver's leafKeys stops at the
 * first non-relation key, which loses `{ leaseTenants: { some: { isDeleted } } }`'s leaf.
 */
const REL_OPS = new Set(["some", "every", "none", "is", "isNot"]);
function whereLeaves(value, model) {
  const leaves = [];
  const stack = [model];
  const re = /([A-Za-z_$][\w$]*)\s*:\s*([{[])?|([{[])|([}\]])|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)/g;
  let m;
  while ((m = re.exec(value))) {
    const top = stack[stack.length - 1];
    if (m[1]) {
      const key = m[1];
      const f = top ? pg.field(top, key) : undefined;
      if (m[2]) {
        if (LOGICAL.has(key) || REL_OPS.has(key)) stack.push(top);
        else if (f && f.relation) stack.push(f.type[0].toLowerCase() + f.type.slice(1));
        else {
          if (top && !PRISMA_OPS.has(key)) leaves.push({ key, model: top });
          stack.push(null);
        }
      } else if (top && !PRISMA_OPS.has(key) && !LOGICAL.has(key) && !REL_OPS.has(key) && !(f && f.relation)) leaves.push({ key, model: top });
    } else if (m[3]) stack.push(top);
    else if (m[4]) { if (stack.length > 1) stack.pop(); }
  }
  return leaves;
}

/** The keys of a negation no root places, each classified by the every-carrier rule (`unplaced`). */
function pushUnplacedLeaves(file, line, op, v, via) {
  const keys = [...v.matchAll(/([A-Za-z_$][\w$]*)\s*:/g)].map((k) => k[1]).filter((k) => !PRISMA_OPS.has(k) && !LOGICAL.has(k) && !REL_OPS.has(k));
  if (!keys.length) {
    sites.push({ file, line, op, model: null, field: null, klass: v.replace(/\s/g, "") === "{}" ? "empty" : "unresolved", reason: "no key inside the negation", value: v.slice(0, 120) });
    return;
  }
  for (const key of [...new Set(keys)]) {
    const cs = carriers(key);
    // a key that is a RELATION on some model is a path, not a leaf
    if (!cs.length) continue;
    const c = cs.every((x) => !x.optional)
      ? { klass: "required", placedBy: "every-carrier-required", carriers: cs.length }
      : { klass: "unresolved", reason: `no model encloses the site, and "${key}" is optional on ${cs.filter((x) => x.optional).map((x) => x.model).join(", ")}` };
    sites.push({ file, line, op, model: null, field: key, ...c, ...(via ? { via } : {}), value: v.replace(/\s+/g, " ").slice(0, 120) });
  }
}

const sites = [];
const orderSites = [];
for (const file of listFiles(ROOT)) {
  const rel = path.relative(API, file).split(path.sep).join("/");
  if (/\.(test|spec)\.ts$/.test(rel)) continue;
  const text = stripComments(fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n"));
  const roots = pg.roots(text);
  const lineOf = (i) => text.slice(0, i).split("\n").length;
  // strings blanked so a `not:` inside a message is not a site
  const code = text.replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g, (s) => s[0] + " ".repeat(Math.max(0, s.length - 2)) + s[s.length - 1]);
  // the relation negations (none/every/isNot) are read like NOT: every scalar leaf inside is negated
  for (const m of code.matchAll(/(?<![\w$.])(not|notIn|NOT|none|every|isNot)\s*:/g)) {
    const op = m[1];
    const valueStart = m.index + m[0].length + (/^\s*/.exec(text.slice(m.index + m[0].length))[0].length);
    const { value } = readValue(text, valueStart);
    const { model } = pg.resolveModelAt(roots, m.index);
    if (op === "NOT" || op === "none" || op === "every" || op === "isNot") {
      const v = value.trim();
      if (/^[A-Za-z_$][\w$.]*$/.test(v)) {
        // a NOT handed a variable: read the variable's own annotated initialiser in this file
        const name = v.replace(/[$.]/g, (ch) => `[${ch}]`);
        const decl = new RegExp(String.raw`(?:const|let)\s+${name}\s*:\s*Prisma\.(\w+?)WhereInput\s*=\s*`).exec(text);
        if (!decl) {
          // an unannotated `const X = { ... }`: its keys are placed by the every-carrier rule
          const plain = new RegExp(String.raw`(?:const|let)\s+${name}\s*=\s*(?=\{)`).exec(text);
          if (plain) {
            const init = readValue(text, plain.index + plain[0].length).value;
            pushUnplacedLeaves(rel, lineOf(m.index), op, init, `variable ${v}`);
            continue;
          }
          sites.push({ file: rel, line: lineOf(m.index), op, model, field: null, klass: "variable", reason: "a negation handed an identifier with no initialiser in this file", value: v });
          continue;
        }
        const vModel = decl[1][0].toLowerCase() + decl[1].slice(1);
        const init = readValue(text, decl.index + decl[0].length).value;
        const vLeaves = whereLeaves(init, vModel);
        for (const l of vLeaves) {
          const c = classify(l.model, l.key);
          if (c.klass === "relation") continue;
          sites.push({ file: rel, line: lineOf(m.index), op, model: l.model, field: l.key, ...c, via: `variable ${v}`, value: init.replace(/\s+/g, " ").slice(0, 120) });
        }
        continue;
      }
      const shorthand = /^\{\s*([A-Za-z_$][\w$]*)\s*\}$/.exec(v);
      const leaves = !model
        ? []
        : shorthand
          ? [{ key: shorthand[1], model }]
          : whereLeaves(v, model);
      if (!model && v.startsWith("{")) {
        pushUnplacedLeaves(rel, lineOf(m.index), op, v, null);
        continue;
      }
      if (!leaves.length) {
        sites.push({ file: rel, line: lineOf(m.index), op, model, field: null, klass: "unresolved", reason: "no scalar leaf resolved inside NOT", value: v.slice(0, 120) });
        continue;
      }
      for (const l of leaves) {
        const c = classify(l.model, l.key);
        if (c.klass === "relation") continue;
        sites.push({ file: rel, line: lineOf(m.index), op, model: l.model, field: l.key, ...c, value: v.slice(0, 120) });
      }
      continue;
    }
    // field-level: walk out through a nested `not` to the field
    let own = owningKey(text, m.index);
    while (own.key === "not" && own.brace > 0) own = owningKey(text, own.brace - 1);
    const at = own.brace >= 0 ? own.brace : m.index;
    const placed = pg.resolveModelAt(roots, at).model ?? model;
    const v = value.trim();
    if (op === "not" && v === "null") {
      sites.push({ file: rel, line: lineOf(m.index), op, model: placed, field: own.key === "?:" ? null : own.key, klass: own.key === "?:" ? "type-annotation" : "is-set", value: v });
      continue;
    }
    // `{ OR: [...nullOrUnsetArms(field, model), { [field]: { notIn } }] }` names its null rows itself
    const explicitNull = /nullOrUnsetArms\(/.test(text.slice(Math.max(0, m.index - 200), m.index));
    const c = explicitNull ? { klass: "explicit-null-arm", reason: "the filter carries its own null/unset arm beside the negation" } : classify(placed, own.key);
    const c2 = c.klass === "unresolved" && !placed ? unplaced(text, m.index, own.key) : c;
    sites.push({ file: rel, line: lineOf(m.index), op, model: placed, field: own.key, ...c2, value: v.slice(0, 120) });
  }
  /*
   * THE SIBLING CLASS THE PROBE FOUND, censused and NOT fixed: a positive `lt`/`lte`. MongoDB's BSON
   * order puts null below every value, so `{ f: { lt: x } }` MATCHES an explicit-null row there and
   * not on PostgreSQL (probe shapes plainLt, plainLte, dateLt). Listed for the owner.
   */
  for (const m of code.matchAll(/(?<![\w$.])(lt|lte)\s*:/g)) {
    const own = owningKey(text, m.index);
    const at = own.brace >= 0 ? own.brace : m.index;
    const placed = pg.resolveModelAt(roots, at).model;
    const c = classify(placed, own.key);
    let c2 = c.klass === "unresolved" && !placed ? unplaced(text, m.index, own.key) : c;
    // `{ f: { not: null, lt: x } }` excludes null on both engines: the IS NOT NULL arm decides it
    if (c2.klass === "optional" && own.brace >= 0 && /\bnot\s*:\s*null\b/.test(readValue(text, own.brace).value)) c2 = { ...c2, klass: "optional-guarded-by-not-null" };
    const valueStart = m.index + m[0].length + (/^\s*/.exec(text.slice(m.index + m[0].length))[0].length);
    orderSites.push({ file: rel, line: lineOf(m.index), op: m[1], model: placed, field: own.key, ...c2, value: readValue(text, valueStart).value.trim().slice(0, 120) });
  }
}

const count = (pred) => sites.filter(pred).length;
const byKlass = {};
for (const s of sites) byKlass[s.klass] = (byKlass[s.klass] ?? 0) + 1;
const byOp = {};
for (const s of sites) byOp[s.op] = (byOp[s.op] ?? 0) + 1;
const atRisk = sites.filter((s) => s.klass === "optional");
const atRiskFields = [...new Set(atRisk.map((s) => `${s.model}.${s.field}`))].sort();
const report = {
  ticket: "93",
  why: "a negation over a NULLABLE PostgreSQL column drops the NULL rows that MongoDB returns as explicit nulls (ticket 87's controls)",
  counts: {
    sites: sites.length,
    byOp,
    byKlass,
    optionalAtRisk: atRisk.length,
    distinctOptionalFields: atRiskFields.length,
    unresolved: count((s) => s.klass === "unresolved" || s.klass === "variable"),
  },
  optionalFields: atRiskFields,
  atRisk,
  positiveLtLte: {
    note: "NOT fixed by ticket 93: MongoDB matches null under lt/lte (BSON order), PostgreSQL does not; owner question",
    sites: orderSites.length,
    byKlass: orderSites.reduce((a, x) => ((a[x.klass] = (a[x.klass] ?? 0) + 1), a), {}),
    optionalFields: [...new Set(orderSites.filter((x) => x.klass === "optional").map((x) => `${x.model}.${x.field}`))].sort(),
    optional: orderSites.filter((x) => x.klass === "optional"),
    unresolved: orderSites.filter((x) => x.klass === "unresolved"),
  },
  unresolved: sites.filter((s) => s.klass === "unresolved" || s.klass === "variable"),
  sites,
};
console.log(
  JSON.stringify(
    json ? report : { counts: report.counts, optionalFields: atRiskFields, positiveLtLte: { sites: orderSites.length, byKlass: report.positiveLtLte.byKlass, optionalFields: report.positiveLtLte.optionalFields } },
    null,
    2,
  ),
);
process.exit(0);
