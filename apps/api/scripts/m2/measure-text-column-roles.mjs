#!/usr/bin/env node
/*
 * Ticket 64, PR #61 REVIEW, ITEM 1: THE ROLE OF EVERY TEXT COLUMN, because it decides the fix.
 *
 * PR #61 converted all 1280 text columns to `COLLATE "C"` on the argument that `C` "can only
 * remove a difference between the two arms, never add one". THAT IS FALSE. Measured on this
 * project's own container (PostgreSQL 16.16, libc), and now an arm of
 * `scripts/m2/measure-text-collation.ts`:
 *
 *     'Ä' ILIKE 'ä'    true under en_US.utf8   FALSE under COLLATE "C"
 *     lower('ÄÉÖ')     'äéö' under en_US.utf8   'ÄÉÖ' under COLLATE "C"
 *
 * MongoDB 8.2.5 DOES fold non-ASCII with `$options: "i"` (measured), which is what Prisma's
 * MongoDB connector compiles `mode: "insensitive"` to. So `C` makes ORDERING agree and makes
 * INSENSITIVE SEARCH disagree, and a single column cannot be both byte-ordered and locale-folded.
 *
 * The column set is therefore a MEASUREMENT, not an argument, and this is it. Every non-list
 * String scalar of schema.postgres.prisma gets its roles:
 *
 *   ORDERED       a text `orderBy` key             (sweep-text-orderby.mjs)
 *   CURSORED      named in a `cursor:`             (swept here)
 *   RANGED        compared with gt/gte/lt/lte      (swept here)
 *   INSENSITIVE   searched with mode:"insensitive" (sweep-insensitive-text.mjs)
 *
 * THE ONLY QUESTION THAT DECIDES THE FIX:
 *   - EMPTY intersection: the two requirements never meet on one column, so `C` goes on the
 *     compared columns, the database default stays on the search-only ones, and no owner is needed.
 *   - NON-EMPTY: those columns are a genuine design fork - no collation satisfies both - and the
 *     list is what an owner rules on. THIS SCRIPT DOES NOT CHOOSE.
 *
 * RECALL IS DELIBERATELY OVER-GENEROUS ON THE INSENSITIVE SIDE. A column wrongly left OUT of
 * INSENSITIVE would be given `C` and would silently break accented search; one wrongly left IN is
 * merely denied an ordering fix. So every insensitive site whose model could not be resolved
 * contributes EVERY schema column bearing its key's name, counted apart as `byNameOnly`, and the
 * intersection is reported BOTH ways so the two can be told apart.
 *
 *   node scripts/m2/measure-text-column-roles.mjs [--json]
 *
 * VERDICT (exit code): 0 = the measurement completed; 2 = could not answer. A NON-EMPTY
 * intersection is a FINDING, not a failure - punishing it with exit 1 would hide it behind a red
 * gate instead of putting it in front of an owner.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildResolver, listFiles, stripComments, readValue } from "./lib/prisma-read-sites.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API = path.resolve(HERE, "..", "..");
const ROOT = path.join(API, "src");
const json = process.argv.includes("--json");

const cannot = (why) => {
  console.log(JSON.stringify({ verdict: "CANNOT ANSWER", reason: why }, null, 2));
  console.error(`MEASURE-TEXT-COLUMN-ROLES-CANNOT-ANSWER: ${why}`);
  process.exit(2);
};

const r = buildResolver(fs.readFileSync(path.join(API, "prisma", "schema.postgres.prisma"), "utf8"));

const allColumns = new Map(); // table.column -> { model, field, nativeType }
for (const [delegate, fields] of r.fieldsOf) {
  for (const [name, f] of fields) {
    if (f.type !== "String" || f.relation || f.list) continue;
    allColumns.set(r.dbNameOf(delegate, name), { model: delegate, field: name, nativeType: f.nativeType });
  }
}
if (allColumns.size === 0) cannot("no text columns derived from the schema");

/** Run a sweep and take its JSON. Its own exit code is reported, never swallowed. */
function sweep(script) {
  const file = path.join(HERE, script);
  if (!fs.existsSync(file)) cannot(`${script} not found`);
  let out = "";
  let code = 0;
  try {
    // T64_SWEEP_NO_BANDS: the orderBy sweep derives its band verdict by running THIS script, so a
    // child of this script must not do that. Without it the two spawn each other without end.
    out = execFileSync(process.execPath, [file, "--json"], {
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, T64_SWEEP_NO_BANDS: "1" },
    });
  } catch (e) {
    out = e.stdout ? String(e.stdout) : "";
    code = typeof e.status === "number" ? e.status : 1;
  }
  try {
    return { report: JSON.parse(out), exit: code };
  } catch {
    return cannot(`${script} did not produce JSON (exit ${code})`);
  }
}

const orderBy = sweep("sweep-text-orderby.mjs");
const insensitive = sweep("sweep-insensitive-text.mjs");

// ---- ORDERED ----------------------------------------------------------------------------------
const ordered = new Set();
const orderedPaged = new Set();
for (const s of orderBy.report.textSites ?? []) {
  if (s.test || !s.model) continue;
  for (const k of s.textKeys ?? []) {
    const f = r.field(s.model, k);
    if (!f || f.type !== "String" || f.relation || f.list) continue;
    const col = r.dbNameOf(s.model, k);
    ordered.add(col);
    if (s.paged === true) orderedPaged.add(col);
  }
}

// ---- CURSORED and RANGED ----------------------------------------------------------------------
const cursored = new Set();
const ranged = new Set();
const cursorSites = [];
const rangeSites = [];
const keyOwning = (text, at) => {
  let depth = 0;
  for (let i = at; i >= 0; i--) {
    if (text[i] === "}") depth++;
    else if (text[i] === "{") {
      if (depth === 0) {
        const before = text.slice(Math.max(0, i - 160), i);
        const kb = /([A-Za-z_$][\w$]*)\s*:\s*$/.exec(before);
        const ka = /\.([A-Za-z_$][\w$]*)\s*=\s*$/.exec(before);
        return kb ? kb[1] : ka ? ka[1] : null;
      }
      depth--;
    }
  }
  return null;
};
for (const file of listFiles(ROOT)) {
  const rel = path.relative(API, file).split(path.sep).join("/");
  if (/\.test\.ts$/.test(rel)) continue;
  const text = stripComments(fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n"));
  const roots = r.roots(text);
  const lineOf = (i) => text.slice(0, i).split("\n").length;
  for (const m of text.matchAll(/\bcursor\s*:\s*\{/g)) {
    const at = m.index + m[0].length - 1;
    const { value } = readValue(text, at);
    const { model } = r.resolveModelAt(roots, m.index);
    for (const leaf of r.leafKeys(value, model)) {
      const f = leaf.model ? r.field(leaf.model, leaf.key) : undefined;
      if (!f || f.type !== "String" || f.relation || f.list) continue;
      const col = r.dbNameOf(leaf.model, leaf.key);
      cursored.add(col);
      cursorSites.push({ file: rel, line: lineOf(m.index), column: col });
    }
  }
  for (const m of text.matchAll(/\b(gt|gte|lt|lte)\s*:\s*([^,}\n]+)/g)) {
    const { model } = r.resolveModelAt(roots, m.index);
    const key = keyOwning(text, m.index);
    if (!key || !model) continue;
    const f = r.field(model, key);
    if (!f || f.type !== "String" || f.relation || f.list) continue;
    const col = r.dbNameOf(model, key);
    ranged.add(col);
    rangeSites.push({ file: rel, line: lineOf(m.index), column: col, operator: m[1] });
  }
}

// ---- INSENSITIVE ------------------------------------------------------------------------------
const insensitiveResolved = new Set(insensitive.report.insensitiveColumns ?? []);
const insensitivePaged = new Set(insensitive.report.insensitiveColumnsOnPagedReads ?? []);
const byNameOnly = new Set();
const unresolvedNoKey = [];
for (const s of insensitive.report.unresolvedSites ?? []) {
  if (!s.key) { unresolvedNoKey.push({ file: s.file, line: s.line }); continue; }
  for (const [col, meta] of allColumns) if (meta.field === s.key) byNameOnly.add(col);
}
const insensitiveAll = new Set([...insensitiveResolved, ...byNameOnly]);

// ---- THE OVERLAP ------------------------------------------------------------------------------
const comparison = new Set([...ordered, ...cursored, ...ranged]);
const inter = (a, b) => [...a].filter((x) => b.has(x)).sort();
const intersectionResolved = inter(comparison, insensitiveResolved);
const intersectionWithByName = inter(comparison, insensitiveAll);

const roleOf = (col) => {
  const roles = [];
  if (ordered.has(col)) roles.push("ORDERED");
  if (cursored.has(col)) roles.push("CURSORED");
  if (ranged.has(col)) roles.push("RANGED");
  if (insensitiveResolved.has(col)) roles.push("INSENSITIVE");
  else if (byNameOnly.has(col)) roles.push("INSENSITIVE-BY-NAME-ONLY");
  return roles;
};

const report = {
  verdict: "PASS",
  ticket: "64",
  question: "for each text column: is it compared (ordered/cursored/ranged), searched insensitively, or BOTH?",
  measuredAt: new Date().toISOString(),
  sweeps: {
    "sweep-text-orderby.mjs": { exit: orderBy.exit, verdict: orderBy.report.verdict },
    "sweep-insensitive-text.mjs": { exit: insensitive.exit, verdict: insensitive.report.verdict },
  },
  counts: {
    textColumnsInSchema: allColumns.size,
    ORDERED: ordered.size,
    ORDERED_on_a_paged_read: orderedPaged.size,
    CURSORED: cursored.size,
    RANGED: ranged.size,
    comparisonUnion: comparison.size,
    INSENSITIVE_resolved: insensitiveResolved.size,
    INSENSITIVE_byNameOnly_extra: [...byNameOnly].filter((c) => !insensitiveResolved.has(c)).length,
    INSENSITIVE_union: insensitiveAll.size,
    INTERSECTION_resolved: intersectionResolved.length,
    INTERSECTION_withByNameOnly: intersectionWithByName.length,
    insensitiveSitesWithNoKeyResolved: unresolvedNoKey.length,
  },
  THE_ANSWER:
    intersectionResolved.length === 0 && intersectionWithByName.length === 0
      ? "EMPTY: the two requirements never meet on one column. The column set can be split by measurement and no owner decision is needed."
      : "NON-EMPTY: these columns are compared AND searched insensitively. No single collation satisfies both, so this is a design fork for the owner and not a preference to resolve here.",
  intersection: {
    resolvedOnly: intersectionResolved.map((c) => ({
      column: c,
      roles: roleOf(c),
      orderedOnAPagedRead: orderedPaged.has(c),
      searchedOnAPagedRead: insensitivePaged.has(c),
    })),
    includingByNameOnly: intersectionWithByName,
  },
  comparisonOnly: [...comparison].filter((c) => !insensitiveAll.has(c)).sort(),
  insensitiveOnly: [...insensitiveAll].filter((c) => !comparison.has(c)).sort(),
  neitherRoleCount: [...allColumns.keys()].filter((c) => !comparison.has(c) && !insensitiveAll.has(c)).length,
  detail: {
    ordered: [...ordered].sort(),
    cursored: [...cursored].sort(),
    ranged: [...ranged].sort(),
    insensitiveResolved: [...insensitiveResolved].sort(),
    insensitiveByNameOnly: [...byNameOnly].filter((c) => !insensitiveResolved.has(c)).sort(),
    cursorSites,
    rangeSites,
    insensitiveSitesWithNoKeyResolved: unresolvedNoKey,
  },
};

console.log(
  JSON.stringify(json ? report : { verdict: report.verdict, counts: report.counts, THE_ANSWER: report.THE_ANSWER, intersection: report.intersection.resolvedOnly }, null, 2),
);
console.error(
  `MEASURE-TEXT-COLUMN-ROLES: ${comparison.size} compared, ${insensitiveAll.size} searched insensitively, INTERSECTION ${intersectionResolved.length} resolved / ${intersectionWithByName.length} with by-name-only`,
);
process.exit(0);
