#!/usr/bin/env node
/*
 * Ticket 64's sweep: EVERY `orderBy` in apps/api/src whose sort key is a TEXT column - the sites
 * where MongoDB (code point / UTF-8 byte order, measured with the deciding values in
 * docs/docs/findings/M2-text-collation-1203/measure-text-collation.json) and PostgreSQL's database
 * collation (en_US.utf8, read from pg_database in the same measurement) disagree.
 *
 * WHAT IT IS FOR. The fix is a column definition - `COLLATE "C"` on every text column, in
 * prisma/migrations-postgres/0003_text_collation_is_code_unit.sql - because Prisma 6.12 cannot put
 * a collation on an orderBy at all (four shapes, all rejected by the engine, in the same report).
 * So this sweep answers two questions:
 *   1. THE REACH: how many call sites that one migration changes, and which of them are PAGED.
 *   2. THE GUARD: is every text column a site sorts by actually covered by 0003? A String field
 *      added to the schema after 0003 was generated is NOT, and a sort on it would be a silent
 *      regression. An uncovered text sort FAILS this sweep.
 *
 * PAGED IS THE DANGEROUS CLASS (the 2 December amendment to ticket 64). Without a cut, a collation
 * difference reorders the rows. WITH a cut - `take: 500` on listSuppliers, `skip`/`take` on
 * listInvoices - it changes WHICH ROWS come back: a MEMBERSHIP difference. Every site is therefore
 * tagged PAGED when its own query object carries `skip` or `take`, and the report counts them apart.
 *
 * Shaped after ticket 63's sweep-orderby-nullable.mjs (values read to their balanced end, per-file
 * counts, dynamic sites counted apart and never dropped, the exit code is the verdict) and ticket
 * 58's sweep-tied-order.mjs (required sites, an in-memory N+1 plant).
 *
 * The named searches, in order:
 *   1. TEXT FIELDS: every `model.field` in prisma/schema.postgres.prisma declared `String` or
 *      `String?` (not a list, not a relation). Enums are NOT text - they are their own PostgreSQL
 *      type and ticket 57 owns their order - and are collected apart so the two are never confused.
 *   2. ORDERBY SITES: every `orderBy` followed by `:` or `=` in a .ts file under src/ (tests
 *      reported apart), the value read to its balanced end; tagged single-line or multi-line.
 *   3. MODEL: the nearest preceding `.<model>.find*|aggregate|groupBy|count` delegate within 40
 *      lines, exactly as ticket 63's sweep resolves it.
 *   4. PAGED: the delegate call's own argument object, read to its balanced end, carrying `skip:`
 *      or `take:`.
 *   5. KEYS, relation-aware: the value is walked brace by brace; a key whose value opens `{` and is
 *      a relation descends into the relation's model. A leaf key that is a String scalar is TEXT.
 *      A computed key (`[sortBy]: dir`) is RESOLVED when the same file declares
 *      `<name>: z.enum([...])`; each literal is then classified. An unresolved dynamic site is
 *      counted apart, with how many text fields its model has.
 *   6. COVERAGE: each TEXT leaf is mapped to its DATABASE names (@map on the model and the field)
 *      and looked up in 0003. A leaf whose column 0003 does not ALTER is UNCOVERED.
 *
 * REQUIRED SITES - on the list or the sweep is wrong:
 *   - src/services/supplier/supplier.service.ts  listSuppliers       TEXT and PAGED (take: 500)
 *   - src/services/supplier/supplier-bill.service.ts  listSupplierAccounts   TEXT
 *   - src/controller/admin/financial/InvoiceController.ts  listInvoices  TEXT and PAGED
 *     (ticket 72's `invoiceNumber` tiebreak; registered with ticket 64 by the 3 December amendment)
 *
 * --prove: the N+1 plant, IN MEMORY (the tree is never edited, and neither is the schema). One
 * planted site per class in a virtual file, one NEGATIVE per plant (the same syntax on a non-text
 * key) in a second, and - for the coverage guard - a virtual SCHEMA model carrying a String field
 * that 0003 cannot contain, sorted on, which must come back UNCOVERED and redden the sweep.
 *
 * VERDICT (the exit code; the JSON report's `verdict` says the same): 0 = every required site is
 * on the list with its expected tags, no TEXT leaf is UNCOVERED, and (with --prove) every plant is
 * found exactly once and no negative is; 1 = not; 2 = could not answer.
 *
 * Usage: node scripts/m2/sweep-text-orderby.mjs [--json] [--prove]
 */
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const API = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const args = process.argv.slice(2);
const json = args.includes("--json");
const prove = args.includes("--prove");
/*
 * --prove-uncovered-fails: the OTHER arm of the coverage verdict. A gate that only ever says PASS
 * has not been shown to be able to say FAIL, so this flag counts the virtual plant's uncovered
 * column as a REAL site: the sweep must then exit 1. The two runs together are the proof.
 */
const proveUncoveredFails = args.includes("--prove-uncovered-fails");
const ROOT = path.join(API, "src");
const lowerFirst = (s) => s[0].toLowerCase() + s.slice(1);

const cannot = (why) => {
  console.log(JSON.stringify({ verdict: "CANNOT-ANSWER", reason: why }, null, 2));
  console.error(`SWEEP-TEXT-ORDERBY-CANNOT-ANSWER: ${why}`);
  process.exit(2);
};

// ---- 1. TEXT FIELDS, and every field, by Prisma name AND by database name --------------------
let schemaText;
try {
  schemaText = fs.readFileSync(path.join(API, "prisma", "schema.postgres.prisma"), "utf8").replace(/\r\n/g, "\n");
} catch (e) {
  cannot(String(e));
}

/*
 * The virtual schema plant (--prove only): a model whose String field cannot be in 0003, because
 * 0003 was generated from the committed schema. Appended to the TEXT of the schema, never to the
 * file - the tree is not edited by a sweep.
 */
const PLANTED_MODEL = "T64PlantedUncovered";
const PLANTED_FIELD = "plantedUncoveredName";
const schemaForSweep = prove
  ? `${schemaText}\nmodel ${PLANTED_MODEL} {\n  id    String  @id\n  ${PLANTED_FIELD} String\n  plantedCount Int\n  @@map("t64_planted_uncovered")\n}\n`
  : schemaText;

const modelNames = new Set([...schemaForSweep.matchAll(/^model (\w+) \{/gm)].map((m) => m[1]));
const enumNames = new Set([...schemaForSweep.matchAll(/^enum (\w+) \{/gm)].map((m) => m[1]));
const fieldsOf = new Map(); // delegate name -> Map(field -> { type, optional, list, relation, isEnum, column })
const tableOf = new Map(); // delegate name -> database table name
let textCount = 0;
let enumFieldCount = 0;
{
  let model = null;
  let delegate = null;
  for (const l of schemaForSweep.split("\n")) {
    const h = /^model (\w+) \{/.exec(l);
    if (h) {
      model = h[1];
      delegate = lowerFirst(model);
      fieldsOf.set(delegate, new Map());
      tableOf.set(delegate, model);
      continue;
    }
    if (/^\}/.test(l)) { model = null; delegate = null; continue; }
    if (!delegate) continue;
    const map = /^\s*@@map\("([^"]+)"\)/.exec(l);
    if (map) { tableOf.set(delegate, map[1]); continue; }
    const f = /^ {2}(\w+)\s+(\w+)(\?|\[\])?/.exec(l);
    if (!f) continue;
    const relation = modelNames.has(f[2]);
    const isEnum = enumNames.has(f[2]);
    const col = /@map\("([^"]+)"\)/.exec(l);
    const entry = { type: f[2], optional: f[3] === "?", list: f[3] === "[]", relation, isEnum, column: col ? col[1] : f[1] };
    fieldsOf.get(delegate).set(f[1], entry);
    if (entry.type === "String" && !entry.list && !relation) textCount++;
    if (isEnum && !entry.list) enumFieldCount++;
  }
}
if (textCount === 0) cannot("the schema holds no String scalar, which cannot be right");

const field = (model, name) => fieldsOf.get(model)?.get(name);
const isText = (model, name) => {
  const f = field(model, name);
  return !!f && f.type === "String" && !f.relation && !f.list;
};
const textNames = new Set([...fieldsOf.values()].flatMap((m) => [...m].filter(([, f]) => f.type === "String" && !f.relation && !f.list).map(([k]) => k)));
const textOf = (model) => [...(fieldsOf.get(model) ?? new Map())].filter(([, f]) => f.type === "String" && !f.relation && !f.list).map(([k]) => k);

// ---- 0003's coverage: the (table, column) pairs it ALTERs ------------------------------------
const DDL_PATH = path.join(API, "prisma", "migrations-postgres", "0003_text_collation_is_code_unit.sql");
let covered;
try {
  const ddl = fs.readFileSync(DDL_PATH, "utf8");
  covered = new Set([...ddl.matchAll(/ALTER TABLE "([^"]+)" ALTER COLUMN "([^"]+)" TYPE text COLLATE "C"/g)].map((m) => `${m[1]}.${m[2]}`));
} catch (e) {
  cannot(`0003_text_collation_is_code_unit.sql could not be read, so coverage cannot be judged: ${e.message}`);
}
if (covered.size === 0) cannot("0003 holds no COLLATE \"C\" statement, so coverage cannot be judged");
const dbNameOf = (model, key) => `${tableOf.get(model) ?? model}.${field(model, key)?.column ?? key}`;

/*
 * THE THREE BANDS (the owner's option C, 5 December 2026). 0003 no longer covers every text column
 * and must not: `COLLATE "C"` folds ASCII only, so a column that is SEARCHED insensitively would
 * have its search broken by it. A text sort key is therefore in one of three states, and only the
 * last is a defect:
 *   COVERED            0003 collates it "C" - its order matches MongoDB.
 *   PENDING-FOLD       in the INTERSECTION: compared AND searched. Option C gives it `C` plus a
 *                      folded companion column; until that lands it keeps the database collation,
 *                      so its ORDER still differs and that is DECLARED, not missed.
 *   PENDING-RESOLUTION in the BY-NAME-ONLY band: compared, and bearing the field name of an
 *                      insensitive search whose model the resolver could not pin. Left alone on
 *                      purpose until those sites are resolved.
 *   UNCOVERED          in none of the above: nothing protects its order and nothing explains why.
 * The bands are READ FROM THE ROLES MEASUREMENT, run as a child process, so this sweep and the
 * generator cannot disagree about which column is in which band - the generator narrows 0003 from
 * the same report.
 */
let bands = { intersection: new Set(), byName: new Set() };
/*
 * AND THE CYCLE IS BROKEN EXPLICITLY. measure-text-column-roles.mjs runs THIS sweep to learn which
 * columns are ordered, so this sweep must not run it back: the first version did, and the two
 * spawned each other until the process tree was killed. The roles script sets T64_SWEEP_NO_BANDS
 * when it spawns its children, and with that set this sweep reports the raw covered/uncovered split
 * and leaves the band verdict alone - which is all the roles script reads from it anyway.
 */
const bandsSuppressed = process.env.T64_SWEEP_NO_BANDS === "1";
if (!bandsSuppressed) {
  const rolesScript = path.join(API, "scripts", "m2", "measure-text-column-roles.mjs");
  if (!fs.existsSync(rolesScript)) cannot("measure-text-column-roles.mjs not found: the bands cannot be derived");
  const res = spawnSync(process.execPath, [rolesScript, "--json"], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (res.status !== 0) cannot(`measure-text-column-roles.mjs exited ${res.status}, so the bands cannot be derived`);
  let roles;
  try {
    roles = JSON.parse(res.stdout);
  } catch {
    cannot("measure-text-column-roles.mjs did not produce JSON");
  }
  const inter = new Set((roles.intersection?.resolvedOnly ?? []).map((c) => c.column));
  bands = { intersection: inter, byName: new Set((roles.intersection?.includingByNameOnly ?? []).filter((c) => !inter.has(c))) };
}

// ---- 2. ORDERBY SITES -------------------------------------------------------------------------
function listFiles(dir) {
  const out = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== "node_modules") walk(p); }
      else if (/\.ts$/.test(e.name) && !/\.d\.ts$/.test(e.name)) out.push(p);
    }
  })(dir);
  return out.sort();
}

function readValue(text, start) {
  const open = text[start];
  if (open !== "{" && open !== "[" && open !== "(") {
    const m = /^[^,;)\n}]*/.exec(text.slice(start));
    return { value: m[0], end: start + m[0].length };
  }
  let depth = 0, q = null;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === "\\") i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === "`") q = c;
    else if (c === "{" || c === "[" || c === "(") depth++;
    else if (c === "}" || c === "]" || c === ")") { depth--; if (depth === 0) return { value: text.slice(start, i + 1), end: i + 1 }; }
  }
  return { value: text.slice(start), end: text.length };
}

/*
 * COMMENTS ARE NOT CODE, and in this codebase they are full of example queries. listInvoices'
 * delegate call encloses a 50-line ticket-72 comment that WRITES OUT `orderBy: { invoiceDate:
 * "desc" }` and `{ id: "desc" }` as prose; swept as text those become orderBy "sites", and their
 * braces unbalance the walk that decides which model an orderBy belongs to - which is how the
 * nested `payments: { orderBy: ... }` site came back attributed to Invoice instead of
 * FinancialPayment. So every line comment and block comment is blanked FIRST, replaced by spaces
 * with newlines kept, so every byte offset and every line number is exactly what it was.
 */
function stripComments(text) {
  const out = text.split("");
  let i = 0;
  let q = null;
  const blank = (from, to) => {
    for (let k = from; k < to; k++) if (out[k] !== "\n") out[k] = " ";
  };
  while (i < text.length) {
    const c = text[i];
    if (q) {
      if (c === "\\") i += 2;
      else {
        if (c === q) q = null;
        i++;
      }
      continue;
    }
    if (c === '"' || c === "'" || c === "`") { q = c; i++; continue; }
    if (c === "/" && text[i + 1] === "/") {
      let j = text.indexOf("\n", i);
      if (j === -1) j = text.length;
      blank(i, j);
      i = j;
      continue;
    }
    if (c === "/" && text[i + 1] === "*") {
      let j = text.indexOf("*/", i + 2);
      j = j === -1 ? text.length : j + 2;
      blank(i, j);
      i = j;
      continue;
    }
    i++;
  }
  return out.join("");
}

const AGG = new Set(["_min", "_max", "_sum", "_avg"]);
/** Walk an orderBy value's text; return leaf keys as { key, model, via, agg }. */
function leafKeys(value, model) {
  const leaves = [];
  const stack = [{ model, via: false, agg: false }];
  const re = /([A-Za-z_$][\w$]*)\s*:\s*(\{)?|(\{)|(\})|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)/g;
  let m;
  while ((m = re.exec(value))) {
    const top = stack[stack.length - 1];
    if (m[1]) {
      const key = m[1];
      if (m[2]) {
        const f = top.model ? field(top.model, key) : undefined;
        if (AGG.has(key)) stack.push({ model: top.model, via: top.via, agg: true });
        else if (f && f.relation) stack.push({ model: lowerFirst(f.type), via: top.via || (f.optional && !f.list), agg: false });
        else if (key === "_count") stack.push({ model: null, via: false, agg: false });
        else { leaves.push({ key, model: top.model, via: top.via, agg: top.agg }); stack.push({ model: null, via: false, agg: false }); }
      } else if (key !== "sort" && key !== "nulls") leaves.push({ key, model: top.model, via: top.via, agg: top.agg });
    } else if (m[3]) stack.push({ model: top.model, via: top.via, agg: top.agg });
    else if (m[4]) { if (stack.length > 1) stack.pop(); }
  }
  return leaves;
}

/*
 * A TEXT leaf is a String scalar of the model it belongs to. An AGGREGATE over a text column
 * (`_max: { name: "asc" }`) also compares text, and the column collation reaches it exactly the
 * same way, so it is TEXT too - tagged `agg` so the report can tell them apart. A key crossed
 * through an optional to-one relation is still a text column on the related table (ticket 68 owns
 * where the MISSING relation sorts; this ticket owns how the VALUES compare).
 */
function classifyLeaf(leaf) {
  if (!leaf.model) return null;
  const f = field(leaf.model, leaf.key);
  if (!f || f.relation) return null;
  if (f.type === "String" && !f.list) return "TEXT";
  return null;
}

/*
 * THE ENCLOSING DELEGATE CALL, not a lookback window. Ticket 63's sweep took "the nearest
 * preceding delegate within 40 LINES", and that silently DROPS a site: listInvoices'
 * `prisma.invoice.findMany({` sits 62 lines above its own `orderBy`, because ticket 72 wrote a
 * 50-line comment between them. The site would then be reported with model `null` and its text key
 * never classified - which is exactly the named site this ticket must cover. So every delegate
 * call in the file is read to its BALANCED end once, and an orderBy is attributed to the INNERMOST
 * call whose arguments contain it. No window, no distance, nothing to tune.
 */
function delegateCalls(text) {
  const calls = [];
  for (const d of text.matchAll(/\.(\w+)\s*\.\s*(?:find\w*|aggregate|groupBy|count)\s*\(/g)) {
    if (!fieldsOf.has(d[1])) continue;
    const paren = d.index + d[0].length - 1;
    if (text[paren] !== "(") continue;
    const { value, end } = readValue(text, paren);
    calls.push({ model: d[1], start: paren, end, args: value });
  }
  return calls;
}

/*
 * The model an orderBy at `abs` actually belongs to. Starting from the enclosing call's model, the
 * call's argument text is walked brace by brace up to `abs`; a key that is a RELATION of the
 * current model and opens a brace descends into that relation's model, so an orderBy nested under
 * `include: { payments: { orderBy: ... } }` is classified against Payment, not Invoice. `include`,
 * `select` and `where` keep the current model.
 */
const KEEPS_MODEL = new Set(["include", "select", "where", "data", "_count", "orderBy"]);
function modelAt(call, abs) {
  const rel = abs - call.start;
  const stack = [call.model];
  const re = /([A-Za-z_$][\w$]*)\s*:\s*(\{|\[)|(\{|\[)|(\}|\])|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)/g;
  let m;
  while ((m = re.exec(call.args)) && m.index < rel) {
    const top = stack[stack.length - 1];
    if (m[1]) {
      const f = top ? field(top, m[1]) : undefined;
      if (f && f.relation && !KEEPS_MODEL.has(m[1])) stack.push(lowerFirst(f.type));
      else stack.push(top);
    } else if (m[3]) stack.push(top);
    else if (m[4]) { if (stack.length > 1) stack.pop(); }
  }
  return stack[stack.length - 1] ?? null;
}

function sweepText(rel, text) {
  const sites = [];
  const lineOf = (i) => text.slice(0, i).split("\n").length;
  const calls = delegateCalls(text);
  for (const m of text.matchAll(/\borderBy\s*(?::|=(?!=))\s*/g)) {
    const start = m.index + m[0].length;
    const { value, end } = readValue(text, start);
    // The innermost enclosing call: the smallest argument range that contains this orderBy.
    const enclosing = calls
      .filter((c) => c.start < m.index && c.end > m.index)
      .sort((a, b) => a.end - a.start - (b.end - b.start))[0] ?? null;
    const model = enclosing ? modelAt(enclosing, m.index) : null;

    /*
     * PAGED: `skip` or `take` in the enclosing call's OWN arguments, at any depth - a nested
     * `include: { payments: { take: 3 } }` pages that relation's rows, which is the same
     * membership question one level down. A site with no enclosing call is paged "unknown",
     * never silently false.
     */
    const paged = enclosing ? /\b(skip|take)\s*:/.test(enclosing.args) : "unknown";

    const computed = [...value.matchAll(/\[\s*([A-Za-z_$][\w$]*)\s*\]\s*:/g)].map((c) => c[1]);
    const bare = !/^[{[]/.test(value.trim());
    const keys = new Set();
    const aggKeys = new Set();
    const viaKeys = new Set();
    const uncovered = new Set();
    const pendingFold = new Set();
    const pendingResolution = new Set();
    const addLeaf = (leaf) => {
      if (classifyLeaf(leaf) !== "TEXT") return;
      keys.add(leaf.key);
      if (leaf.agg) aggKeys.add(leaf.key);
      if (leaf.via) viaKeys.add(leaf.key);
      const db = dbNameOf(leaf.model, leaf.key);
      if (covered.has(db)) return;
      if (bands.intersection.has(db)) pendingFold.add(db);
      else if (bands.byName.has(db)) pendingResolution.add(db);
      else uncovered.add(db);
    };
    for (const leaf of leafKeys(value, model)) addLeaf(leaf);

    const resolved = {};
    for (const name of computed) {
      const e = new RegExp(`\\b${name}\\s*:\\s*z\\s*\\.\\s*enum\\(\\s*\\[([^\\]]*)\\]`).exec(text);
      if (!e) continue;
      const lits = [...e[1].matchAll(/["'`]([\w$]+)["'`]/g)].map((x) => x[1]);
      resolved[name] = lits;
      for (const k of lits) addLeaf({ key: k, model, via: false, agg: false });
    }
    const unresolved = computed.filter((c) => !resolved[c]);
    // No model named: a leaf key that is text on ANY model is a NAME hit, counted apart, never dropped.
    const nameOnly = model ? [] : [...new Set(leafKeys(value, null).map((l) => l.key).filter((k) => textNames.has(k)))].sort();

    sites.push({
      file: rel, line: lineOf(m.index), endLine: lineOf(end),
      shape: value.includes("\n") ? "multi-line" : "single-line",
      test: /\.test\.ts$/.test(rel), model, paged,
      dynamic: bare || computed.length > 0,
      dynamicResolved: computed.length > 0 && unresolved.length === 0 ? resolved : undefined,
      dynamicUnresolved: bare || unresolved.length > 0,
      modelTextFields: (bare || unresolved.length > 0) && model ? textOf(model).length : undefined,
      textKeys: [...keys].sort(),
      aggregateTextKeys: aggKeys.size ? [...aggKeys].sort() : undefined,
      viaOptionalTextKeys: viaKeys.size ? [...viaKeys].sort() : undefined,
      uncoveredColumns: uncovered.size ? [...uncovered].sort() : undefined,
      pendingFoldColumns: pendingFold.size ? [...pendingFold].sort() : undefined,
      pendingResolutionColumns: pendingResolution.size ? [...pendingResolution].sort() : undefined,
      nameOnly: nameOnly.length ? nameOnly : undefined,
    });
  }
  return sites;
}

function sweep(extra = []) {
  const all = [];
  for (const file of listFiles(ROOT)) {
    const rel = path.relative(API, file).split(path.sep).join("/");
    all.push(...sweepText(rel, stripComments(fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n"))));
  }
  for (const [rel, text] of extra) all.push(...sweepText(rel, stripComments(text)));
  return all;
}

const tally = (xs) => ({
  total: xs.length,
  singleLine: xs.filter((s) => s.shape === "single-line").length,
  multiLine: xs.filter((s) => s.shape === "multi-line").length,
  nonTest: xs.filter((s) => !s.test).length,
  paged: xs.filter((s) => s.paged === true).length,
  unpaged: xs.filter((s) => s.paged === false).length,
  pagedUnknown: xs.filter((s) => s.paged === "unknown").length,
});

const sites = sweep();
const textSites = sites.filter((s) => s.textKeys.length);
const pagedTextSites = textSites.filter((s) => s.paged === true);
const uncoveredSites = textSites.filter((s) => s.uncoveredColumns);

// ---- the required sites -----------------------------------------------------------------------
const requires = [
  { what: "listSuppliers (TEXT, PAGED take: 500)", file: "src/services/supplier/supplier.service.ts", key: "name", paged: true },
  { what: "listSupplierAccounts (TEXT)", file: "src/services/supplier/supplier-bill.service.ts", key: "name", paged: null },
  { what: "listInvoices invoiceNumber (TEXT, PAGED; ticket 72's tiebreak, registered with 64 on 3 Dec)", file: "src/controller/admin/financial/InvoiceController.ts", key: "invoiceNumber", paged: true },
];
const required = requires.map((r) => {
  const hits = textSites.filter((s) => s.file === r.file && s.textKeys.includes(r.key));
  const ok = hits.length > 0 && (r.paged === null || hits.some((h) => h.paged === r.paged));
  return { ...r, ok, hits: hits.map((h) => ({ line: h.line, model: h.model, textKeys: h.textKeys, paged: h.paged })) };
});

// ---- --prove: the N+1 plant, in memory --------------------------------------------------------
let plant = null;
if (prove) {
  // A real model with real text and real non-text fields, so the plants and negatives are honest.
  const vm = "supplier";
  const vtext = "name";
  const vnontext = "createdAt"; // DateTime: the negative
  const plantFile = "VIRTUAL/t64-plant.ts";
  const negFile = "VIRTUAL/t64-negative.ts";
  const plantText = `
const a = await prisma.${vm}.findMany({ orderBy: { ${vtext}: "asc" } });
const b = await prisma.${vm}.findMany({
  where: { isActive: true },
  orderBy: {
    ${vtext}: "desc",
  },
});
const c = await prisma.${vm}.findMany({ where: {}, orderBy: { ${vtext}: "asc" }, skip: 10, take: 20 });
const Q = z.object({ plantKey: z.enum(["${vtext}", "${vnontext}"]) });
const d = await prisma.${vm}.findMany({ orderBy: { [plantKey]: dir } });
const e = await prisma.stockBatch.findMany({ orderBy: { supplier: { ${vtext}: "asc" } } });
const f = await prisma.${vm}.groupBy({ by: ["companyId"], orderBy: { _max: { ${vtext}: "asc" } } });
const g = await prisma.t64PlantedUncovered.findMany({ orderBy: { ${PLANTED_FIELD}: "asc" } });
`;
  const negText = `
const a = await prisma.${vm}.findMany({ orderBy: { ${vnontext}: "asc" } });
const b = await prisma.${vm}.findMany({
  where: { isActive: true },
  orderBy: {
    ${vnontext}: "desc",
  },
});
const c = await prisma.${vm}.findMany({ where: {}, orderBy: { ${vnontext}: "asc" }, skip: 10, take: 20 });
const Q = z.object({ negKey: z.enum(["${vnontext}", "isActive"]) });
const d = await prisma.${vm}.findMany({ orderBy: { [negKey]: dir } });
const e = await prisma.stockBatch.findMany({ orderBy: { supplier: { ${vnontext}: "asc" } } });
const f = await prisma.${vm}.groupBy({ by: ["companyId"], orderBy: { _max: { ${vnontext}: "asc" } } });
const g = await prisma.t64PlantedUncovered.findMany({ orderBy: { plantedCount: "asc" } });
`;
  const withPlant = sweep([[plantFile, plantText], [negFile, negText]]);
  const p = withPlant.filter((s) => s.file === plantFile && s.textKeys.length);
  const n = withPlant.filter((s) => s.file === negFile && s.textKeys.length);
  const expectations = [
    { name: "TEXT single-line", pass: p.some((s) => s.shape === "single-line" && s.textKeys.includes(vtext) && s.paged === false) },
    { name: "TEXT multi-line", pass: p.some((s) => s.shape === "multi-line" && s.textKeys.includes(vtext)) },
    { name: "TEXT and PAGED (skip/take in the same call)", pass: p.some((s) => s.paged === true && s.textKeys.includes(vtext)) },
    { name: "TEXT via a RESOLVED dynamic key (z.enum)", pass: p.some((s) => s.dynamicResolved && s.textKeys.includes(vtext)) },
    { name: "TEXT through a relation", pass: p.some((s) => s.model === "stockBatch" && s.textKeys.includes(vtext)) },
    { name: "TEXT under a groupBy aggregate", pass: p.some((s) => s.aggregateTextKeys && s.aggregateTextKeys.includes(vtext)) },
    { name: "UNCOVERED: a text column 0003 does not ALTER reddens the sweep", pass: p.some((s) => s.uncoveredColumns && s.uncoveredColumns.includes(`t64_planted_uncovered.${PLANTED_FIELD}`)) },
  ];
  plant = {
    plantedSites: p.length,
    negativeTextSites: n.length,
    negativesClean: n.length === 0,
    expectations,
    ok: expectations.every((e) => e.pass) && n.length === 0,
  };
}

/*
 * THE COVERAGE VERDICT. With --prove the virtual schema model is deliberately uncovered, so the
 * real tree's uncovered sites are the ones judged - a planted site is never allowed to excuse a
 * real one, and a real one is never hidden by the plant.
 */
/*
 * A TEST FILE'S sort key is not a route's, so it is reported apart rather than failing the sweep:
 * two of them order by columns no route ever sorts on, and holding the migration hostage to a
 * .mongo.test.ts fixture would be a gate about the test suite, not about the port.
 */
const realUncovered = (proveUncoveredFails
  ? sweep([["VIRTUAL/t64-uncovered-control.ts", `const g = await prisma.t64PlantedUncovered.findMany({ orderBy: { ${PLANTED_FIELD}: "asc" } });
`]]).filter((s) => s.uncoveredColumns)
  : uncoveredSites
).filter((s) => (proveUncoveredFails || !s.file.startsWith("VIRTUAL/")) && !s.test);
const verdict =
  required.every((r) => r.ok) && realUncovered.length === 0 && (!plant || plant.ok) ? "PASS" : "FAIL";

const perFile = {};
for (const s of textSites) (perFile[s.file] ??= { sites: 0, paged: 0, keys: new Set() }), perFile[s.file].sites++, s.paged === true && perFile[s.file].paged++, s.textKeys.forEach((k) => perFile[s.file].keys.add(k));

const report = {
  verdict,
  ticket: "64",
  sweptAt: new Date().toISOString(),
  schema: { textColumns: textCount, enumFields: enumFieldCount, models: modelNames.size },
  ddl: { file: "prisma/migrations-postgres/0003_text_collation_is_code_unit.sql", coveredColumns: covered.size },
  bands: bandsSuppressed
    ? { derived: false, why: "T64_SWEEP_NO_BANDS=1: this run is a child of measure-text-column-roles.mjs, so the band verdict is suppressed to break the cycle" }
    : { derived: true, intersection: bands.intersection.size, byNameOnly: bands.byName.size },
  counts: {
    orderBySites: sites.length,
    textSites: tally(textSites),
    pagedTextSites: pagedTextSites.length,
    uncoveredTextSites: realUncovered.length,
    dynamicUnresolvedTextSites: textSites.filter((s) => s.dynamicUnresolved).length,
    noModelSitesWithTextNameHits: sites.filter((s) => !s.model && s.nameOnly).length,
  },
  required,
  /* THE MEMBERSHIP RISKS: a text sort with a cut returns a different ROW SET, not a different order. */
  pagedTextSites: pagedTextSites.map((s) => ({ file: s.file, line: s.line, model: s.model, textKeys: s.textKeys })),
  uncoveredTextSites: realUncovered,
  perFile: Object.fromEntries(Object.entries(perFile).map(([f, v]) => [f, { sites: v.sites, paged: v.paged, keys: [...v.keys].sort() }])),
  textSites,
  plant,
};

if (json) console.log(JSON.stringify(report, null, 2));
else {
  console.log(JSON.stringify({ verdict, counts: report.counts, required: required.map((r) => ({ what: r.what, ok: r.ok })), plant: plant && { ok: plant.ok, expectations: plant.expectations } }, null, 2));
}
console.error(
  verdict === "PASS"
    ? `SWEEP-TEXT-ORDERBY-PASS: ${textSites.length} text orderBy site(s), ${pagedTextSites.length} PAGED, 0 uncovered`
    : `SWEEP-TEXT-ORDERBY-FAIL: ${[...required.filter((r) => !r.ok).map((r) => `required site missing: ${r.what}`), ...realUncovered.map((s) => `uncovered: ${s.file}:${s.line} ${s.uncoveredColumns.join(",")}`), ...(plant && !plant.ok ? ["the plant was not caught"] : [])].join("; ")}`,
);
process.exit(verdict === "PASS" ? 0 : 1);
