#!/usr/bin/env node
/*
 * Ticket 64: GENERATE prisma/migrations-postgres/0003_text_collation_is_code_unit.sql.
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
 * THE CLAIM THAT USED TO BE HERE WAS FALSE, and PR #61's review caught it. This header asserted
 * that `C` "can only remove a difference between the two arms, never introduce one". IT INTRODUCES
 * ONE. `ILIKE` and `lower()`/`upper()` fold case through the collation's CTYPE, and `C`'s ctype
 * folds ASCII ONLY:
 *
 *     'Ä' ILIKE 'ä'    true under en_US.utf8   FALSE under COLLATE "C"
 *     lower('ÄÉÖ')     'äéö' under en_US.utf8   'ÄÉÖ' under COLLATE "C"
 *
 * MongoDB DOES fold non-ASCII (`$options: "i"`, measured on mongod 8.2.5), which is what Prisma's
 * MongoDB connector compiles `mode: "insensitive"` to. So on a column that is searched
 * insensitively, this migration turns an AGREEMENT into a DIVERGENCE. Equality, `LIKE`, regex
 * ranges, `DISTINCT` and unique constraints really are unaffected (`en_US.utf8` is deterministic,
 * so equality was already byte equality) and `ALTER TYPE` rebuilds the indexes - only the
 * case-folding half was wrong, and it was wrong because every arm of the original measurement was
 * an ORDERING arm. It is now an arm of `scripts/m2/measure-text-collation.ts`, so the invariant is
 * TESTED on every run instead of asserted in a comment.
 *
 * WHICH COLUMNS BELONG HERE IS THEREFORE A MEASUREMENT, NOT AN ARGUMENT, and
 * `scripts/m2/measure-text-column-roles.mjs` takes it: 73 of the schema's text columns are compared
 * (ordered, cursored or ranged), 98 are searched insensitively, and **13 are BOTH** -
 * `invoice.invoice_number` and `supplier.name` among them. No collation satisfies both on one
 * column, so those 13 are a design fork for the owner, with the options and their costs written out
 * in `docs/docs/findings/M2-text-collation-1203/review-pr61/THE-FORK.md`.
 *
 * UNTIL THAT FORK IS RULED ON, THIS FILE'S COLUMN SET IS THE ONE PR #61 PROPOSED - every text
 * column - AND IS KNOWN TO BE WRONG FOR THE 98 SEARCHED ONES. It must not be applied to a database
 * that serves insensitive search over non-ASCII text.
 *
 * ADR-055 makes P3 schema-only and the data import its own phase (T-IMPORT), so 0003 runs on
 * EMPTY tables: the rewrite ALTER COLUMN TYPE performs costs nothing here, and running it before
 * the import is what keeps it free.
 *
 *   node scripts/m2/gen-text-collation-ddl.mjs            # writes the .sql, prints a JSON summary
 *   node scripts/m2/gen-text-collation-ddl.mjs --check    # regenerates and FAILS (exit 1) if the
 *                                                         # committed file differs: the generator
 *                                                         # and the file cannot drift apart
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
const OUT = path.join(API_ROOT, "prisma", "migrations-postgres", "0003_text_collation_is_code_unit.sql");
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
 * THE COLUMN SET IS NARROWED BY THE MEASUREMENT, AND THE MEASUREMENT IS RUN HERE so the DDL and it
 * cannot drift (the owner's option C, 5 December 2026). measure-text-column-roles.mjs gives every
 * text column its roles; only `comparisonOnly` - compared (ordered, cursored or ranged) and with NO
 * evidence of an insensitive search, not even by field name - gets `COLLATE "C"`. The other two
 * bands are EXCLUDED and named in the file, because an exclusion nobody can see is not a decision:
 *   - the INTERSECTION: compared AND searched insensitively. `C` would fix their order and break
 *     their search, so they take the folded-companion path instead.
 *   - the BY-NAME-ONLY band: compared, and bearing the field NAME of an insensitive search whose
 *     model the resolver could not pin. Left at the database default on purpose - a column wrongly
 *     given `C` breaks accented search, one wrongly left alone merely keeps an order difference -
 *     until those sites are resolved.
 * The run is a child process rather than an import because the roles script has its own verdict and
 * exit code, and a generator must not silently proceed on a measurement that could not answer.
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
const keep = new Set(roles.comparisonOnly ?? []);
if (keep.size === 0) cannot("the roles measurement lists no comparison-only column, which cannot be right");
const intersectionCols = new Set(roles.intersection.resolvedOnly.map((c) => c.column));
const byNameBand = (roles.intersection.includingByNameOnly ?? []).filter((c) => !intersectionCols.has(c));
const excluded = { intersection: [...intersectionCols].sort(), byNameOnlyBand: [...byNameBand].sort(), searchedOnly: (roles.insensitiveOnly ?? []).length, neitherRole: roles.neitherRoleCount };
const all = columns;
columns = columns.filter((c) => keep.has(`${c.table}.${c.column}`));
const missing = [...keep].filter((k) => !columns.some((c) => `${c.table}.${c.column}` === k));
if (missing.length) cannot(`the roles measurement names ${missing.length} comparison-only column(s) the schema does not have: ${missing.slice(0, 5).join(", ")}`);
if (columns.length === 0) cannot("the data model holds no String scalar: the generator cannot be right");

const lines = [];
const W = (s = "") => lines.push(s);
W("-- =====================================================================================");
W("-- 0003_text_collation_is_code_unit.sql");
W("--");
W("-- GENERATED by apps/api/scripts/m2/gen-text-collation-ddl.mjs (ticket 64). Do not edit by");
W("-- hand: `node scripts/m2/gen-text-collation-ddl.mjs --check` fails if this file and the");
W("-- generator disagree. It runs AFTER 0001_prisma_baseline.sql and 0002_raw_ddl_prisma_cannot");
W("-- _express.sql, applied by scripts/postgres-boot/apply-raw-ddl.js with them.");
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
W(`--   ${columns.length} of those are compared and show NO insensitive search: THESE, and only these`);
W("--");
W(`-- EXCLUDED ON PURPOSE, because COLLATE "C" folds ASCII only and would break their search:`);
W(`--   ${excluded.intersection.length} INTERSECTION column(s) - compared AND searched insensitively. They need both`);
W("--   properties, so they take the folded-companion path instead of this file:");
for (const c of excluded.intersection) W(`--     ${c}`);
W(`--   ${excluded.byNameOnlyBand.length} BY-NAME-ONLY column(s) - compared, and bearing the field name of an insensitive`);
W("--   search whose model the resolver could not pin. Left at the database collation until those");
W("--   sites are resolved: a column wrongly given \"C\" breaks accented search, one wrongly left");
W("--   alone merely keeps an order difference.");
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
W("-- failure is reported by name instead of rolling back all 1332 behind a single error message.");
W("-- A failure part-way therefore leaves a HALF-COLLATED database. That is caught, not hidden: the");
W("-- same runner reads every text column back out of pg_attribute afterwards and FAILS unless all");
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

const sha = crypto.createHash("sha256").update(lf(sql), "utf8").digest("hex");
const existing = fs.existsSync(OUT) ? lf(fs.readFileSync(OUT, "utf8")) : null;
const summary = {
  verdict: "PASS",
  ticket: "64",
  file: path.relative(API_ROOT, OUT).replace(/\\/g, "/"),
  columns: columns.length,
  tables: new Set(columns.map((c) => c.table)).size,
  sha256: sha,
  mode: check ? "check" : "write",
};

if (check) {
  if (existing === null) {
    summary.verdict = "FAIL";
    summary.reason = "the committed file does not exist";
  } else if (existing !== sql) {
    summary.verdict = "FAIL";
    summary.reason = "the committed file differs from what the generator produces";
    summary.committedSha256 = crypto.createHash("sha256").update(existing, "utf8").digest("hex"); // already normalised
  }
  console.log(JSON.stringify(summary, null, 2));
  if (summary.verdict !== "PASS") {
    console.error(`GEN-TEXT-COLLATION-DDL-FAIL: ${summary.reason}`);
    process.exit(1);
  }
  console.error("GEN-TEXT-COLLATION-DDL-PASS: the committed file is what the generator produces");
  process.exit(0);
}

fs.writeFileSync(OUT, sql, "utf8");
console.log(JSON.stringify(summary, null, 2));
console.error(`GEN-TEXT-COLLATION-DDL-WROTE: ${OUT}`);
process.exit(0);
