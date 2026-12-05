#!/usr/bin/env node
/*
 * Ticket 64: GENERATE the two PostgreSQL raw-DDL migrations the owner's option C needs.
 *
 *   0003_text_collation_is_code_unit.sql        COLLATE "C" on the columns that are COMPARED, so
 *                                              PostgreSQL orders text the way MongoDB does.
 *   0004_text_search_folded_companions.sql      a GENERATED folded companion column for the 16 that
 *                                              are compared AND searched insensitively, so their
 *                                              search survives `C` - plus the fold function itself.
 *
 * MongoDB compares every string by CODE POINT (UTF-8 byte order) - measured, with the deciding
 * values, in docs/docs/findings/M2-text-collation-1203/measure-text-collation.json. PostgreSQL
 * compares by the COLUMN's collation, which defaults to the database's (en_US.utf8 in the
 * sukaan-pg container, read from pg_database in the same measurement). `COLLATE "C"` on a UTF-8
 * database IS byte order, so it reproduces MongoDB exactly - including above the BMP, where
 * UTF-16 code-unit order does NOT (the same measurement's J1 arm).
 *
 * WHY A MIGRATION AND NOT A QUERY SEAM. Prisma 6.12 has no way to put a collation on an `orderBy`:
 * all four shapes a caller could try are REJECTED by the engine, with its own messages, in the
 * measurement's `prismaExpressibility` arm. So the only seam that can reach this is the column
 * definition, and `prisma migrate diff` (which generates 0001) does not emit collations because
 * the Prisma schema language cannot state one. That is precisely the remit of the raw-DDL step.
 *
 * `COLLATE "C"` DOES ADD A DIFFERENCE, and PR #61's review caught this generator claiming it could
 * not. `ILIKE` and `lower()`/`upper()` fold case through the collation's CTYPE, and `C`'s ctype
 * folds ASCII ONLY:
 *
 *     'A-diaeresis' ILIKE 'a-diaeresis'   true under en_US.utf8   FALSE under COLLATE "C"
 *     lower('A-diaeresis')                folds under en_US.utf8  UNCHANGED under COLLATE "C"
 *
 * MongoDB DOES fold non-ASCII (`$options: "i"`, measured on mongod 8.2.5), which is what Prisma's
 * MongoDB connector compiles `mode: "insensitive"` to. So on a column that is searched
 * insensitively, `C` ALONE turns an agreement into a divergence. Equality, `LIKE`, regex ranges,
 * `DISTINCT` and unique constraints really are unaffected (`en_US.utf8` is deterministic, so
 * equality was already byte equality) and `ALTER TYPE` rebuilds the indexes - only the case-folding
 * half was wrong, and it was wrong because every arm of the original measurement was an ORDERING
 * arm. It is now an arm of `scripts/m2/measure-text-collation.ts`, so the invariant is TESTED on
 * every run instead of asserted in a comment.
 *
 * THE OWNER'S RULING (option C, 5 December 2026) IS THEREFORE TWO FILES, AND THEY ARE ORDERED.
 * The 16 columns that are both compared and searched get `C` for their order AND a folded companion
 * for their search, which no single collation can give. PostgreSQL REFUSES to re-collate a column a
 * generated column depends on:
 *
 *     ERROR: cannot alter type of a column used by a generated column
 *
 * so 0003's `ALTER` must land BEFORE 0004's `ADD COLUMN` - which their numbers give us, and which
 * the read-back in scripts/postgres-boot/apply-raw-ddl.js asserts after the fact by requiring every
 * companion's SOURCE column to collate "C". Measured, not reasoned about:
 * docs/docs/findings/M2-text-collation-1203/option-c/mechanism-proven-end-to-end.txt.
 *
 * WHICH COLUMNS BELONG WHERE IS A MEASUREMENT, NOT AN ARGUMENT, and this generator RUNS it
 * (`scripts/m2/measure-text-column-roles.mjs`, as a child process, so its own verdict and exit code
 * are honoured) rather than carrying a hand-kept list:
 *
 *   comparisonOnly      compared, no insensitive search   -> 0003 alone
 *   intersection        compared AND searched             -> 0003 AND a companion in 0004
 *   by-name-only band   compared, and bearing the field NAME of an insensitive search whose model
 *                       the resolver could not pin        -> NEITHER file, on purpose
 *
 * The by-name-only band is left at the database collation because a column wrongly given `C`
 * breaks accented search, while one wrongly left alone merely keeps an order difference that main
 * has today. Six of those nine are read by COVERED routes and already diverge from MongoDB on main,
 * undeclared; that is NOT introduced here and is ticketed separately (see the ticket 64 plan).
 *
 *   node scripts/m2/gen-text-collation-ddl.mjs            # writes both .sql files, prints JSON
 *   node scripts/m2/gen-text-collation-ddl.mjs --check    # regenerates and FAILS (exit 1) if either
 *                                                         # committed file differs: the generator
 *                                                         # and the files cannot drift apart
 *
 * Requires the PostgreSQL client to be generated (node_modules/.prisma/client-postgres).
 */
import crypto from "node:crypto";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const API_ROOT = path.resolve(HERE, "..", "..");
const MIGRATIONS = path.join(API_ROOT, "prisma", "migrations-postgres");
const OUT = path.join(MIGRATIONS, "0003_text_collation_is_code_unit.sql");
const OUT_FOLDED = path.join(MIGRATIONS, "0004_text_search_folded_companions.sql");
const check = process.argv.includes("--check");

const cannot = (why) => {
  console.log(JSON.stringify({ verdict: "CANNOT ANSWER", reason: why }, null, 2));
  console.error(`GEN-TEXT-COLLATION-DDL-CANNOT-ANSWER: ${why}`);
  process.exit(2);
};

let Prisma;
try {
  ({ Prisma } = require(path.join(API_ROOT, "node_modules", ".prisma", "client-postgres")));
} catch (e) {
  cannot(`the PostgreSQL client is not generated: ${e.message}`);
}

/*
 * Every NON-LIST String SCALAR of the PostgreSQL data model, by its DATABASE names. `dbName` is
 * what @map produced; a field or model without one keeps its Prisma name. Enums are NOT text (they
 * are their own PostgreSQL type and ticket 57 owns their order), lists are not text columns, and
 * a relation is not a column at all.
 */
let columns = [];
/*
 * A NATIVE TYPE ON A STRING SCALAR IS A REFUSAL, NOT A CASE TO HANDLE (PR #61's review, item 6).
 * Every statement below says `TYPE text`, so a `String @db.Uuid`, `@db.VarChar(n)` or `@db.Citext`
 * field would be SILENTLY RETYPED to text by this migration - a schema change nobody asked for -
 * and the post-apply read-back would not notice, because it compares only the collation name. No
 * String scalar carries one today, which is exactly why this must refuse rather than be remembered:
 * the first one added would otherwise be retyped quietly. Exit 2 (cannot answer), not 1, because a
 * schema this generator does not know how to write DDL for is not a failed check - it is a question
 * it cannot answer.
 */
const nativeTyped = [];
for (const model of Prisma.dmmf.datamodel.models) {
  const table = model.dbName || model.name;
  for (const field of model.fields) {
    if (field.kind !== "scalar" || field.type !== "String" || field.isList) continue;
    if (field.nativeType) {
      nativeTyped.push({ model: model.name, field: field.name, table, column: field.dbName || field.name, nativeType: field.nativeType });
      continue;
    }
    columns.push({ model: model.name, field: field.name, table, column: field.dbName || field.name });
  }
}
if (nativeTyped.length) {
  console.log(JSON.stringify({ verdict: "CANNOT ANSWER", reason: "String scalar(s) carry a native type, and every statement this generator writes says TYPE text", nativeTyped }, null, 2));
  console.error(
    `GEN-TEXT-COLLATION-DDL-CANNOT-ANSWER: ${nativeTyped.length} String field(s) carry a native type and would be silently retyped to text: ${nativeTyped
      .map((n) => `${n.table}.${n.column} @db.${n.nativeType}`)
      .join(", ")}`,
  );
  process.exit(2);
}
columns.sort((a, b) => (a.table === b.table ? a.column.localeCompare(b.column) : a.table.localeCompare(b.table)));

/*
 * THE COLUMN SETS ARE NARROWED BY THE MEASUREMENT, AND THE MEASUREMENT IS RUN HERE so the DDL and
 * it cannot drift (the owner's option C, 5 December 2026). measure-text-column-roles.mjs gives
 * every text column its roles. The run is a child process rather than an import because the roles
 * script has its own verdict and exit code, and a generator must not silently proceed on a
 * measurement that could not answer.
 */
const ROLES = path.join(API_ROOT, "scripts", "m2", "measure-text-column-roles.mjs");
let roles;
{
  if (!fs.existsSync(ROLES)) cannot(`measure-text-column-roles.mjs not found: the column set cannot be derived`);
  const res = spawnSync(process.execPath, [ROLES, "--json"], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (res.status !== 0) cannot(`measure-text-column-roles.mjs exited ${res.status}, so the column set cannot be derived`);
  try {
    roles = JSON.parse(res.stdout);
  } catch {
    cannot("measure-text-column-roles.mjs did not produce JSON");
  }
  if (roles.verdict !== "PASS") cannot(`the roles measurement says ${roles.verdict}`);
}
const comparisonOnly = new Set(roles.comparisonOnly ?? []);
if (comparisonOnly.size === 0) cannot("the roles measurement lists no comparison-only column, which cannot be right");
const intersection = new Set(roles.intersection.resolvedOnly.map((c) => c.column));
if (intersection.size === 0) cannot("the roles measurement lists no intersection column, so 0004 would add nothing and the measurement cannot be right");
const byNameBand = (roles.intersection.includingByNameOnly ?? []).filter((c) => !intersection.has(c));
const excluded = { byNameOnlyBand: [...byNameBand].sort(), searchedOnly: (roles.insensitiveOnly ?? []).length, neitherRole: roles.neitherRoleCount };

/*
 * 0003 TAKES BOTH BANDS NOW THAT 0004 EXISTS, and that is the whole ordering consequence of the
 * mechanism. While there was no companion column, the 16 intersection columns had to stay at the
 * database collation: `C` would have broken their search and nothing protected it. 0004 protects
 * it, so they take `C` too - and they MUST be altered here, BEFORE their companion is added, since
 * PostgreSQL will not re-collate a column a generated column depends on.
 */
const all = columns;
const wanted = new Set([...comparisonOnly, ...intersection]);
columns = columns.filter((c) => wanted.has(`${c.table}.${c.column}`));
const missing = [...wanted].filter((k) => !columns.some((c) => `${c.table}.${c.column}` === k));
if (missing.length) cannot(`the roles measurement names ${missing.length} compared column(s) the schema does not have: ${missing.slice(0, 5).join(", ")}`);
if (columns.length === 0) cannot("the data model holds no String scalar: the generator cannot be right");

/*
 * THE COMPANION FIELD MUST ALREADY BE IN THE PRISMA SCHEMA, and this is where that is enforced.
 * The column is maintained by PostgreSQL, but the SEARCH REWRITE is driven off the generated
 * client's DMMF (src/lib/postgres-translated-fields.ts finds `<field>Folded` next to `<field>`), and
 * the ADR-018 omit that hides it is derived from the same DMMF. So a companion in the DDL with no
 * field in the schema would be a column nothing could read and nothing would hide, and a field in
 * the schema with no column would be a column every read would ask for and PostgreSQL would reject.
 * Neither is a case to handle: exit 2 and name it.
 */
const companions = [];
const noField = [];
for (const key of [...intersection].sort()) {
  const src = columns.find((c) => `${c.table}.${c.column}` === key);
  const model = Prisma.dmmf.datamodel.models.find((m) => (m.dbName || m.name) === src.table);
  const fieldName = `${src.field}Folded`;
  const field = model.fields.find((f) => f.name === fieldName);
  const column = `${src.column}_folded`;
  if (!field || field.kind !== "scalar" || field.type !== "String" || field.isList || (field.dbName || field.name) !== column) {
    noField.push(`${model.name}.${fieldName} (expected String? @map("${column}"))`);
    continue;
  }
  if (field.isRequired) {
    noField.push(`${model.name}.${fieldName} is REQUIRED, which would force every create to name a column PostgreSQL refuses to be given a value`);
    continue;
  }
  companions.push({ model: model.name, table: src.table, source: src.column, column, field: fieldName, sourceField: src.field });
}
if (noField.length) cannot(`the PostgreSQL schema is missing ${noField.length} folded companion field(s) that 0004 adds a column for: ${noField.join("; ")}`);

/*
 * sukaan_case_fold - MONGODB'S `$options: "i"`, COMPUTED IN POSTGRESQL. Candidate G of
 * scripts/m2/measure-case-fold.mjs: ICU's full upper then full lower, with the four characters whose
 * FULL conversion differs from SIMPLE case folding (U+0130, U+0131, U+00DF, U+1E9E) protected by
 * private-use sentinels across the conversion and restored after. Measured against a real mongod
 * over 397 BMP pairs at 0 divergences, and byte-identical to the application's own fold
 * (src/lib/case-fold.ts) on all 397 - which is the property the mechanism needs, since the column
 * holds the database's fold and the needle carries the application's.
 *
 * IMMUTABLE is not a wish: a STORED generated column requires it, and PostgreSQL accepts it here
 * even though the body names an ICU collation (proven on the container, in
 * docs/docs/findings/M2-text-collation-1203/option-c/mechanism-proven-end-to-end.txt).
 *
 * ON ONE LINE, DELIBERATELY. scripts/postgres-boot/apply-raw-ddl.js splits this file into statements
 * at a line whose last non-comment character is `;`, so a multi-line body containing a `;` would be
 * cut in half and applied as two broken statements. The body therefore carries no `;` of its own and
 * the whole definition is one line. The code points are written `U&'\XXXX'` rather than as literal
 * characters so the file says what it means in ASCII and no editor or copy can silently change them.
 */
const FOLD_PROTECT = [
  ["0130", "E000", "0130"],
  ["0131", "E001", "0131"],
  ["00DF", "E002", "00DF"],
  ["1E9E", "E003", "00DF"],
];
const u = (cp) => `U&'\\${cp}'`;
let foldBody = "$1";
for (const [ch, sent] of FOLD_PROTECT) foldBody = `replace(${foldBody}, ${u(ch)}, ${u(sent)})`;
foldBody = `lower(upper(${foldBody} COLLATE "und-x-icu") COLLATE "und-x-icu")`;
for (const [, sent, back] of FOLD_PROTECT) foldBody = `replace(${foldBody}, ${u(sent)}, ${u(back)})`;
const FOLD_FUNCTION = `CREATE OR REPLACE FUNCTION sukaan_case_fold(t text) RETURNS text LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $fold$ SELECT ${foldBody} $fold$;`;

const lines = [];
const W = (s = "") => lines.push(s);
W("-- =====================================================================================");
W("-- 0003_text_collation_is_code_unit.sql");
W("--");
W("-- GENERATED by apps/api/scripts/m2/gen-text-collation-ddl.mjs (ticket 64). Do not edit by");
W("-- hand: `node scripts/m2/gen-text-collation-ddl.mjs --check` fails if this file and the");
W("-- generator disagree. It runs AFTER 0001_prisma_baseline.sql and 0002_raw_ddl_prisma_cannot");
W("-- _express.sql and BEFORE 0004_text_search_folded_companions.sql, applied by");
W("-- scripts/postgres-boot/apply-raw-ddl.js with them.");
W("--");
W("-- WHAT AND WHY. MongoDB compares strings by CODE POINT (UTF-8 byte order); PostgreSQL compares");
W("-- by the column's collation, which defaults to the database's (en_US.utf8). The two disagree");
W("-- wherever punctuation, case or a diacritic decides the comparison - glibc ignores punctuation");
W("-- at the primary level and folds case, byte order does neither. With a PAGE CUT (listSuppliers");
W("-- carries take: 500, listInvoices skip/take) that is a MEMBERSHIP difference, not merely an");
W("-- order one: a different sort order returns a DIFFERENT ROW SET on the page. `COLLATE \"C\"` on");
W("-- a UTF-8 database IS byte order, so it reproduces the reference engine exactly.");
W("--");
W("-- Measured, with the deciding values and the page cuts, in");
W("-- docs/docs/findings/M2-text-collation-1203/measure-text-collation.json. Prisma 6.12 cannot");
W("-- express a collation on an orderBy (four shapes, all rejected, in the same report), which is");
W("-- why the seam is the column and not the query.");
W("--");
W(`-- ${columns.length} column(s) across ${new Set(columns.map((c) => c.table)).size} table(s), NARROWED BY MEASUREMENT and not "every text column":`);
W(`--   ${all.length} non-list String scalars exist in prisma/schema.postgres.prisma`);
W(`--   ${roles.counts.comparisonUnion} of them are COMPARED (ordered, cursored or ranged) - scripts/m2/measure-text-column-roles.mjs`);
W(`--   ${comparisonOnly.size} of those show NO insensitive search, so "C" is all they need`);
W(`--   ${intersection.size} are compared AND searched insensitively: they take "C" HERE for their order and a`);
W("--   GENERATED folded companion in 0004 for their search, which is the only way to have both.");
W("--");
W("-- THE 16 ARE IN THIS FILE ONLY BECAUSE 0004 LANDS WITH IT, and the order is forced by");
W("-- PostgreSQL, not chosen: `cannot alter type of a column used by a generated column`. 0003's");
W("-- ALTER must come BEFORE 0004's ADD COLUMN, and any later re-collation of one of the 16 must");
W("-- DROP its companion first. Before 0004 existed, these 16 were excluded from this file on");
W("-- purpose - with nothing to protect their search, \"C\" alone would have broken it.");
W("--");
W(`-- EXCLUDED, STILL, and named because an exclusion nobody can see is not a decision:`);
W(`--   ${excluded.byNameOnlyBand.length} BY-NAME-ONLY column(s) - compared, and bearing the field name of an insensitive`);
W("--   search whose model the resolver could not pin. Left at the database collation until those");
W("--   sites are resolved: a column wrongly given \"C\" breaks accented search, one wrongly left");
W("--   alone merely keeps an order difference main has today, undeclared.");
for (const c of excluded.byNameOnlyBand) W(`--     ${c}`);
W(`--   ${excluded.searchedOnly} searched-only and ${excluded.neitherRole} with neither role are not compared at all, so`);
W("--   nothing here would fix anything for them.");
W("--");
W("-- Enums are their own PostgreSQL type (ticket 57 owns their order) and are not touched.");
W("-- =====================================================================================");
W();
W("-- NOT ATOMIC AS APPLIED. This file is written with BEGIN/COMMIT so `psql -f` would run it as one");
W("-- transaction, but scripts/postgres-boot/apply-raw-ddl.js - the only thing that applies it -");
W("-- STRIPS the wrapper and runs each statement on its own connection, deliberately, so that one");
W("-- failure is reported by name instead of rolling back all of them behind a single error message.");
W("-- A failure part-way therefore leaves a HALF-COLLATED database. That is caught, not hidden: the");
W("-- same runner reads every altered column back out of pg_attribute afterwards and FAILS unless all");
W("-- of them are text AND collate C, so a half-applied run cannot be mistaken for a good one.");
W("BEGIN;");
W();
let lastTable = null;
for (const c of columns) {
  if (c.table !== lastTable) {
    W(`-- ${c.model} -> "${c.table}"`);
    lastTable = c.table;
  }
  W(`ALTER TABLE "${c.table}" ALTER COLUMN "${c.column}" TYPE text COLLATE "C";`);
}
W();
W("COMMIT;");
W();
const sql = lines.join("\n");

const f = [];
const F = (s = "") => f.push(s);
F("-- =====================================================================================");
F("-- 0004_text_search_folded_companions.sql");
F("--");
F("-- GENERATED by apps/api/scripts/m2/gen-text-collation-ddl.mjs (ticket 64). Do not edit by");
F("-- hand: `node scripts/m2/gen-text-collation-ddl.mjs --check` fails if this file and the");
F("-- generator disagree. It runs AFTER 0003_text_collation_is_code_unit.sql, and that order is");
F("-- NOT a convention - PostgreSQL enforces it: once a generated column depends on a column, that");
F("-- column can no longer be re-collated (`cannot alter type of a column used by a generated");
F("-- column`). So 0003 gives these columns byte order first, and only then does this file add the");
F("-- companion that gives them back their search.");
F("--");
F("-- WHAT AND WHY. `COLLATE \"C\"` is byte order, which is MongoDB's order - and `C`'s ctype folds");
F("-- ASCII ONLY, so on a `C` column `ILIKE` stops matching accented case, which MongoDB DOES match");
F("-- (`$options: \"i\"`, measured on mongod 8.2.5). The owner's option C keeps the order and makes");
F("-- the SEARCH collation-independent instead: a folded companion column, and the needle folded the");
F("-- same way, compared with a plain `contains`. No collation and no ctype is left in the search");
F("-- path at all.");
F("--");
F("-- MongoDB's `i` is Unicode SIMPLE CASE FOLDING, not lowercase mapping, and that is the finding");
F("-- the fold rests on: `lower()` under en_US.utf8 (what the arms do TODAY) diverges from MongoDB");
F("-- on 4 of 397 measured BMP pairs, ICU `lower()` on 5, `unaccent(lower())` on 6, JavaScript");
F("-- `toLowerCase()` on 5 - because U+017F and U+03C2 are ALREADY lower case and no lowercase");
F("-- mapping reaches them. sukaan_case_fold below diverges on 0, and produces a string");
F("-- BYTE-IDENTICAL to src/lib/case-fold.ts on all 397. So this file is not only a repair of what");
F("-- 0003 takes away: the searches it rewrites end up CLOSER to MongoDB than main is today.");
F("--   measurement: docs/docs/findings/M2-text-collation-1203/option-c/measure-case-fold.json");
F("--   on the container: option-c/mechanism-proven-end-to-end.txt");
F("--");
F("-- ZERO WRITE PATHS. The column is GENERATED ALWAYS ... STORED, so PostgreSQL maintains it; no");
F("-- backfill, no loader change, no create/update call site, and MongoDB's documents gain nothing.");
F("-- The cost is that Prisma may SELECT it but must never INSERT or UPDATE it, which is a HARD");
F("-- DATABASE ERROR and not a convention (both statements demonstrated, with their errors, in");
F("-- option-c/write-refusal-both-statements.txt). The field is declared OPTIONAL in");
F("-- schema.postgres.prisma so nothing is forced to mention it, and it is hidden from every");
F("-- response by the ADR-018 translation-added omit, because a response that carries it is a");
F("-- response MongoDB cannot produce.");
F("--");
F("-- THE SEARCH REWRITE IS ONE SEAM: src/lib/postgres-translated-fields.ts turns");
F("-- `{ <field>: { contains: s, mode: \"insensitive\" } }` into `{ <field>Folded: { contains:");
F("-- caseFold(s) } }` on the PostgreSQL arm only, finding the companion in the DMMF rather than in");
F("-- a list, so a companion added here is used the day the client is regenerated.");
F("--");
F(`-- ${companions.length} companion column(s) on ${new Set(companions.map((c) => c.table)).size} table(s) - the INTERSECTION band of`);
F("-- scripts/m2/measure-text-column-roles.mjs, which this generator runs, so the DDL cannot drift");
F("-- from the measurement:");
for (const c of companions) F(`--     ${c.table}.${c.column}  GENERATED ALWAYS AS sukaan_case_fold(${c.source})`);
F("-- =====================================================================================");
F();
F("-- NOT ATOMIC AS APPLIED, for the same reason 0003 is not: see its header. The read-back in");
F("-- scripts/postgres-boot/apply-raw-ddl.js checks every companion is STORED-generated, is text,");
F("-- and that its SOURCE column collates \"C\" - which is how a run proves the ordering above held.");
F("BEGIN;");
F();
F("-- The fold itself. One line on purpose (the applier splits on `;`); see the generator.");
F(FOLD_FUNCTION);
F();
let lastFoldTable = null;
for (const c of companions) {
  if (c.table !== lastFoldTable) {
    F(`-- ${c.model}.${c.sourceField} -> "${c.table}"."${c.column}"`);
    lastFoldTable = c.table;
  }
  F(`ALTER TABLE "${c.table}" ADD COLUMN "${c.column}" text COLLATE "C" GENERATED ALWAYS AS (sukaan_case_fold("${c.source}")) STORED;`);
}
F();
F("COMMIT;");
F();
const foldedSql = f.join("\n");

/*
 * LINE ENDINGS ARE NOT CONTENT. This repository is worked on Windows and git checks the file out
 * with CRLF, so a byte-for-byte comparison against what the generator writes (LF) FAILS on a
 * fresh checkout even when the committed blob is identical - measured: after a rebase this file's
 * blob matched HEAD exactly and `--check` still said FAIL, on 1459 CRLFs and nothing else. Both
 * sides are therefore normalised before they are compared, and the sha256 reported is the sha of
 * the NORMALISED text, so it is the same number on either platform.
 */
const CR = String.fromCharCode(13);
const LF = String.fromCharCode(10);
const lf = (t) => t.split(CR + LF).join(LF);
const shaOf = (t) => crypto.createHash("sha256").update(lf(t), "utf8").digest("hex");

const emitted = [
  { out: OUT, text: sql, columns: columns.length, tables: new Set(columns.map((c) => c.table)).size },
  { out: OUT_FOLDED, text: foldedSql, columns: companions.length, tables: new Set(companions.map((c) => c.table)).size },
];

const summary = {
  verdict: "PASS",
  ticket: "64",
  mode: check ? "check" : "write",
  bands: { comparisonOnly: comparisonOnly.size, intersection: intersection.size, byNameOnlyBand: excluded.byNameOnlyBand.length },
  files: emitted.map((e) => ({
    file: path.relative(API_ROOT, e.out).replace(/\\/g, "/"),
    columns: e.columns,
    tables: e.tables,
    sha256: shaOf(e.text),
  })),
  companions: companions.map((c) => `${c.table}.${c.column} <- sukaan_case_fold(${c.table}.${c.source})`),
};

if (check) {
  const bad = [];
  for (const e of emitted) {
    const existing = fs.existsSync(e.out) ? lf(fs.readFileSync(e.out, "utf8")) : null;
    const rel = path.relative(API_ROOT, e.out).replace(/\\/g, "/");
    if (existing === null) bad.push({ file: rel, reason: "the committed file does not exist" });
    else if (existing !== e.text) bad.push({ file: rel, reason: "the committed file differs from what the generator produces", committedSha256: crypto.createHash("sha256").update(existing, "utf8").digest("hex") });
  }
  if (bad.length) {
    summary.verdict = "FAIL";
    summary.reason = bad.map((b) => `${b.file}: ${b.reason}`).join("; ");
    summary.differing = bad;
  }
  console.log(JSON.stringify(summary, null, 2));
  if (summary.verdict !== "PASS") {
    console.error(`GEN-TEXT-COLLATION-DDL-FAIL: ${summary.reason}`);
    process.exit(1);
  }
  console.error(`GEN-TEXT-COLLATION-DDL-PASS: both committed files are what the generator produces (${columns.length} collated, ${companions.length} companions)`);
  process.exit(0);
}

for (const e of emitted) fs.writeFileSync(e.out, e.text, "utf8");
console.log(JSON.stringify(summary, null, 2));
console.error(`GEN-TEXT-COLLATION-DDL-WROTE: ${OUT} and ${OUT_FOLDED}`);
process.exit(0);
