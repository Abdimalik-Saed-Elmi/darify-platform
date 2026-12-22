/*
 * M1a step 2 — APPLY THE RAW-DDL MIGRATIONS, STATEMENT BY STATEMENT.
 *
 * TICKET 64 added two more files to this step (it was 0002 alone):
 *   0002_raw_ddl_prisma_cannot_express.sql   the constraints Prisma's schema language cannot state
 *   0003_text_collation_is_code_unit.sql     COLLATE "C" on the COMPARED text columns, so PostgreSQL
 *                                            compares text the way MongoDB does (code point /
 *                                            UTF-8 byte order). Prisma 6.12 cannot put a collation
 *                                            on an orderBy at all - four shapes, all rejected by
 *                                            the engine, measured in
 *                                            docs/docs/findings/M2-text-collation-1203 - so the
 *                                            column definition is the only seam that can reach it,
 *                                            and a column definition is this step's remit.
 *   0004_text_search_folded_companions.sql   the fold function and a GENERATED folded companion
 *                                            column for the 16 columns that are compared AND
 *                                            searched insensitively, whose search `C` alone would
 *                                            break. THE ORDER IS NOT A CONVENTION: PostgreSQL will
 *                                            not re-collate a column a generated column depends on
 *                                            (`cannot alter type of a column used by a generated
 *                                            column`), so 0003 must land before 0004 - and the
 *                                            read-back below proves it did, by requiring every
 *                                            companion's SOURCE column to collate "C".
 * All three files are applied here, in order, by every caller that already runs this step: one edit
 * and every lane's `ddl` step carries the collation AND the companions. Statements are reported with
 * the file they came from, and ONE failure anywhere is the step's failure.
 *
 * Why this exists rather than `prisma db execute --file`. 0002 is wrapped in BEGIN/COMMIT, so one
 * failing statement rolls back all 54 and the only thing anybody learns is the first error message.
 * This runner applies each statement on its own connection, reports every statement by name
 * (its leading clause) and content (its sha256), and decides the run's verdict against a declared
 * exceptions file. The verdict is the exit code AND a JSON report; neither is read from prose.
 *
 * A failure here is a FINDING ABOUT THE GENERATED SQL, with the failing statement quoted — not
 * something to drop quietly. An exception is only honest while it is written down with its reason,
 * so an exception that no longer fails (or that is not reached at all) fails this run as loudly as
 * an undeclared failure: see `stale` and `unreached` below.
 *
 *   node scripts/postgres-boot/apply-raw-ddl.js [--dry-run] [--report=<path>]
 *
 * Requires DATABASE_URL_POSTGRES.
 */
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const API_ROOT = path.resolve(__dirname, "..", "..");
const MIGRATIONS_DIR = path.join(API_ROOT, "prisma", "migrations-postgres");
const DDL_FILES = [
  path.join(MIGRATIONS_DIR, "0002_raw_ddl_prisma_cannot_express.sql"),
  path.join(MIGRATIONS_DIR, "0003_text_collation_is_code_unit.sql"),
  path.join(MIGRATIONS_DIR, "0004_text_search_folded_companions.sql"),
  // P3 F1: the six money guards MongoDB carries as raw partial unique indexes (Finding A of
  // docs/plans/phase-3/02-remaining-money.md). After 0004 only because it was written after it;
  // it touches no column 0003 or 0004 does.
  path.join(MIGRATIONS_DIR, "0005_money_guards_partial_unique.sql"),
  // One live Invoice per lease and rent period: an exclusion constraint on the days each Invoice bills rent for.
  path.join(MIGRATIONS_DIR, "0006_one_invoice_per_rent_period.sql"),
  // A lease with no discount type holds no discount amount: the case the constraint of 0002 lets through.
  path.join(MIGRATIONS_DIR, "0007_lease_discount_needs_a_type.sql"),
  // One WaafiPay attempt in flight per Invoice, and the claim of the one refund.
  path.join(MIGRATIONS_DIR, "0008_waafipay_once.sql"),
  // Every session of a login ends when its password is set or changed.
  path.join(MIGRATIONS_DIR, "0009_login_session_version.sql"),
  // Five wrong passwords lock a login for fifteen minutes.
  path.join(MIGRATIONS_DIR, "0010_sign_in_lock.sql"),
  // At most one platform e-mail template of a type is in use.
  path.join(MIGRATIONS_DIR, "0011_one_active_platform_email_template.sql"),
  // A login's authenticator app; administrators' sessions end so they set it up.
  path.join(MIGRATIONS_DIR, "0012_authenticator_app.sql"),
];
const DDL = DDL_FILES[0]; // kept for the report field of the same name
const EXCEPTIONS = path.join(__dirname, "raw-ddl-exceptions.json");
const CLIENT_DIR = path.join(API_ROOT, "node_modules", ".prisma", "client-postgres");

const argv = process.argv.slice(2);
const dryRun = argv.includes("--dry-run");
const reportPath = (argv.find((a) => a.startsWith("--report=")) || "").slice("--report=".length) || null;

function cannotAnswer(message) {
  const out = { verdict: "CANNOT ANSWER", reason: message };
  console.log(JSON.stringify(out, null, 2));
  console.error(`APPLY-RAW-DDL: ${message}`);
  process.exit(2);
}

const url = process.env.DATABASE_URL_POSTGRES;
if (!url) cannotAnswer("DATABASE_URL_POSTGRES is not set");
for (const f of DDL_FILES) if (!fs.existsSync(f)) cannotAnswer(`raw DDL not found: ${f}`);
if (!fs.existsSync(EXCEPTIONS)) cannotAnswer(`exceptions file not found: ${EXCEPTIONS}`);

/**
 * Split the file into statements. Comment lines and the BEGIN/COMMIT wrapper come out; everything
 * else accumulates until a line whose last non-comment character is `;`. The file has no string
 * literals containing a semicolon (asserted below), which is what makes this safe.
 */
function splitStatements(text) {
  const lines = text.split(/\r?\n/);
  const out = [];
  let buf = [];
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    const bare = line.trim();
    if (!buf.length && (bare === "" || bare.startsWith("--"))) continue;
    if (!buf.length && /^(BEGIN|COMMIT)\s*;?$/i.test(bare)) continue;
    buf.push(line);
    if (/;\s*$/.test(line.replace(/--.*$/, ""))) {
      out.push(buf.join("\n").trim().replace(/;\s*$/, ""));
      buf = [];
    }
  }
  if (buf.length) out.push(buf.join("\n").trim().replace(/;\s*$/, ""));
  return out;
}

const statements = [];
const files = [];
for (const file of DDL_FILES) {
  const text = fs.readFileSync(file, "utf8");
  if (/'[^'\n]*;[^'\n]*'/.test(text))
    cannotAnswer(`${path.basename(file)} contains a semicolon inside a string literal, which this splitter cannot be trusted with`);
  const own = splitStatements(text).map((sql) => ({
    file: path.basename(file),
    sql,
    sha256: crypto.createHash("sha256").update(sql).digest("hex"),
    // The name: the leading clause up to the constraint, index or column name, which is what a person reads.
    name: (sql.match(
      /^(?:ALTER TABLE\s+\S+\s+ADD CONSTRAINT\s+\S+|ALTER TABLE\s+\S+\s+ALTER COLUMN\s+\S+|ALTER TABLE\s+\S+\s+ADD COLUMN\s+\S+|DROP INDEX\s+\S+|CREATE UNIQUE INDEX\s+\S+|CREATE INDEX\s+\S+|CREATE OR REPLACE FUNCTION\s+\S+?\(|\S+\s+\S+)/,
    ) || [sql.slice(0, 60)])[0],
  }));
  // A file that splits into nothing would be applied as a silent no-op: refuse instead.
  if (own.length === 0) cannotAnswer(`${path.basename(file)} split into NO statements, which cannot be right`);
  files.push({ file: path.basename(file), sha256: crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex"), statements: own.length });
  statements.push(...own);
}

const exceptionsFile = JSON.parse(fs.readFileSync(EXCEPTIONS, "utf8"));
const declared = exceptionsFile.statements || {};

/*
 * TICKET 64 - THE STEP PROVES WHAT IT APPLIED. 0003 sets COLLATE "C" on every text column, and a
 * statement that applied is not the same claim as a column that collates C: a String field added
 * to the Prisma schema after 0003 was last generated gets no ALTER at all, and nothing above would
 * notice. So after applying, every non-list String scalar of the data model is looked up in
 * pg_attribute and must collate "C". A missing column, or one left on the database collation, is
 * this step's FAILURE - which is how a planted locale-order regression reddens the lane that runs
 * this step, from nothing.
 *
 * `--collation-only` runs this check WITHOUT applying anything, so the check can be reddened on
 * purpose (plant a column back to the database collation) and shown to say FAIL as well as PASS.
 */
async function checkCollation(db) {
  /*
   * WHAT IT EXPECTS IS WHAT 0003 ACTUALLY SAYS, not "every text column of the data model" (the
   * owner's option C, 5 December 2026). 0003 is now narrowed by measurement to the compared-only
   * columns - 48 of the schema's 1280 - because `COLLATE "C"` folds ASCII only and would break the
   * search on any column that is searched insensitively. A check that still demanded all 1280
   * would therefore FAIL on a correctly applied database, which is the worst kind of gate: red when
   * the thing it guards is right. So the expectation is READ OUT OF THE FILE, which also means the
   * file and the check cannot disagree about which columns were meant.
   */
  const expected = [];
  for (const file of DDL_FILES) {
    const text = fs.readFileSync(file, "utf8");
    for (const m of text.matchAll(/ALTER TABLE "([^"]+)" ALTER COLUMN "([^"]+)" TYPE text COLLATE "C"/g)) {
      expected.push({ model: null, table: m[1], column: m[2], from: path.basename(file) });
    }
  }
  if (expected.length === 0) return { verdict: "FAIL", reason: 'no ALTER ... COLLATE "C" statement found in the raw DDL, so there is nothing to verify and the step cannot claim it applied one', expectedTextColumns: 0, collatesCAndIsText: 0, missingColumns: [], notCollatedC: [], notText: [] };
  /*
   * THE TYPE IS READ TOO, not only the collation (PR #61's review, item 6). 0003 writes
   * `TYPE text COLLATE "C"` for every column, so a column that is NOT text - a future
   * `String @db.Uuid` or `@db.VarChar(n)` - would be retyped by the migration, and a check that
   * compares `pg_collation.collname` alone would report PASS over that silent schema change.
   * `atttypid = 'text'::regtype` closes it: the claim becomes "this column is text AND collates C".
   */
  const live = await db.$queryRawUnsafe(
    `select t.relname as table, a.attname as column, c.collname as collation, a.atttypid = 'text'::regtype as is_text, format_type(a.atttypid, a.atttypmod) as type
       from pg_attribute a
       join pg_class t on t.oid = a.attrelid
       join pg_namespace n on n.oid = t.relnamespace
       left join pg_collation c on c.oid = a.attcollation
      where n.nspname = current_schema() and t.relkind = 'r' and a.attnum > 0 and not a.attisdropped`,
  );
  const byKey = new Map(live.map((r) => [`${r.table}.${r.column}`, r]));
  const missing = [];
  const wrong = [];
  const notText = [];
  for (const e of expected) {
    const key = `${e.table}.${e.column}`;
    const row = byKey.get(key);
    if (!row) missing.push({ ...e, reason: "no such column in the live database" });
    else if (row.collation !== "C") wrong.push({ ...e, collation: row.collation, type: row.type });
    else if (row.is_text !== true) notText.push({ ...e, type: row.type, reason: "collates C but is not text: 0003 writes TYPE text and would have retyped it" });
  }
  return {
    verdict: missing.length === 0 && wrong.length === 0 && notText.length === 0 ? "PASS" : "FAIL",
    expectedTextColumns: expected.length,
    collatesCAndIsText: expected.length - missing.length - wrong.length - notText.length,
    missingColumns: missing,
    notCollatedC: wrong,
    notText,
  };
}


/*
 * TICKET 64, 0004 - THE COMPANIONS ARE READ BACK TOO, AND SO IS THE ORDER THAT MADE THEM POSSIBLE.
 * An `ADD COLUMN ... GENERATED ALWAYS AS (sukaan_case_fold(src)) STORED` that applied is not the
 * same claim as a column the database maintains: the statement could have been declared-skipped, the
 * file could have been edited by hand into a plain column, or a future hand could drop the GENERATED
 * clause and leave a column that silently never updates - and every search rewritten onto it would
 * then read a stale fold with nothing failing. So each companion named by 0004 is looked up in
 * pg_attribute and must be
 *   - STORED-generated (`attgenerated = 's'`), which is the whole mechanism: zero write paths;
 *   - text; and
 *   - its SOURCE column must collate "C".
 * The last one is how a run PROVES the ordering constraint held. PostgreSQL refuses to re-collate a
 * column a generated column depends on, so a source column still on the database collation means
 * 0003's ALTER did not land before 0004's ADD COLUMN, and no later run can repair it without
 * dropping the companion. That is a FAILURE here rather than a surprise in Phase 3.
 */
async function checkGeneratedCompanions(db) {
  const expected = [];
  for (const file of DDL_FILES) {
    const text = fs.readFileSync(file, "utf8");
    for (const m of text.matchAll(/ALTER TABLE "([^"]+)" ADD COLUMN "([^"]+)" text COLLATE "C" GENERATED ALWAYS AS \(sukaan_case_fold\("([^"]+)"\)\) STORED/g)) {
      expected.push({ table: m[1], column: m[2], source: m[3], from: path.basename(file) });
    }
  }
  if (expected.length === 0) {
    return { verdict: "FAIL", reason: "no GENERATED folded companion statement found in the raw DDL, so the search rewrite has no column to read and this step cannot claim it added one", expectedCompanions: 0, generatedAndText: 0, missingColumns: [], notGenerated: [], notText: [], sourceNotCollatedC: [] };
  }
  const live = await db.$queryRawUnsafe(
    `select t.relname as table, a.attname as column, c.collname as collation, a.atttypid = 'text'::regtype as is_text, a.attgenerated as generated
       from pg_attribute a
       join pg_class t on t.oid = a.attrelid
       join pg_namespace n on n.oid = t.relnamespace
       left join pg_collation c on c.oid = a.attcollation
      where n.nspname = current_schema() and t.relkind = 'r' and a.attnum > 0 and not a.attisdropped`,
  );
  const byKey = new Map(live.map((r) => [`${r.table}.${r.column}`, r]));
  const missing = [];
  const notGenerated = [];
  const notText = [];
  const sourceNotC = [];
  for (const e of expected) {
    const row = byKey.get(`${e.table}.${e.column}`);
    if (!row) {
      missing.push({ ...e, reason: "no such column in the live database" });
      continue;
    }
    if (row.generated !== "s") notGenerated.push({ ...e, attgenerated: row.generated || "(none)", reason: "not a STORED generated column: nothing would maintain it" });
    else if (row.is_text !== true) notText.push({ ...e, reason: "generated but not text" });
    const src = byKey.get(`${e.table}.${e.source}`);
    if (!src) sourceNotC.push({ ...e, reason: "the SOURCE column does not exist" });
    else if (src.collation !== "C") sourceNotC.push({ ...e, collation: src.collation, reason: 'the SOURCE column does not collate "C", so 0003 did not land before 0004 and the order PostgreSQL enforces was not kept' });
  }
  const bad = missing.length + notGenerated.length + notText.length + sourceNotC.length;
  return {
    verdict: bad === 0 ? "PASS" : "FAIL",
    expectedCompanions: expected.length,
    generatedAndText: expected.length - missing.length - notGenerated.length - notText.length,
    missingColumns: missing,
    notGenerated,
    notText,
    sourceNotCollatedC: sourceNotC,
  };
}

/*
 * P3 F1 - THE UNIQUE INDEXES OF THE RAW DDL ARE READ BACK TOO. A `CREATE UNIQUE INDEX` that
 * "applied" is not the claim; the claim is a UNIQUE index of that name, on that table, in the live
 * schema, partial exactly when the statement has a WHERE. Each one the raw DDL creates (0002's
 * soft-delete partials, 0005's money guards - one of which, the receipt number, is full like
 * MongoDB's) is looked up in pg_index. A missing one, one that is not unique, one that lost its
 * WHERE (it would refuse rows the rule allows) or one that gained a WHERE (it would let through rows
 * the rule refuses) is this step's FAILURE.
 */
async function checkPartialUniqueIndexes(db) {
  const expected = [];
  for (const file of DDL_FILES) {
    const text = fs.readFileSync(file, "utf8");
    for (const m of text.matchAll(/^CREATE UNIQUE INDEX "([^"]+)" ON "([^"]+)" \([^)]*\)( WHERE )?/gm)) {
      expected.push({ index: m[1], table: m[2], partial: !!m[3], from: path.basename(file) });
    }
  }
  if (expected.length === 0) return { verdict: "FAIL", reason: "no CREATE UNIQUE INDEX found in the raw DDL", expectedIndexes: 0, missing: [], notAsDeclared: [] };
  const live = await db.$queryRawUnsafe(
    `select ic.relname as index, tc.relname as table, i.indisunique as is_unique, i.indpred is not null as is_partial
       from pg_index i
       join pg_class ic on ic.oid = i.indexrelid
       join pg_class tc on tc.oid = i.indrelid
       join pg_namespace n on n.oid = ic.relnamespace
      where n.nspname = current_schema()`,
  );
  const byName = new Map(live.map((r) => [r.index, r]));
  const missing = [];
  const wrong = [];
  for (const e of expected) {
    const row = byName.get(e.index);
    if (!row) missing.push({ ...e, reason: "no such index in the live database" });
    else if (row.table !== e.table || row.is_unique !== true || row.is_partial !== e.partial)
      wrong.push({ ...e, liveTable: row.table, unique: row.is_unique, livePartial: row.is_partial, reason: `not a unique ${e.partial ? "partial" : "full"} index on that table` });
  }
  return {
    verdict: missing.length + wrong.length === 0 ? "PASS" : "FAIL",
    expectedIndexes: expected.length,
    expectedPartial: expected.filter((e) => e.partial).length,
    asDeclared: expected.length - missing.length - wrong.length,
    missing,
    notAsDeclared: wrong,
  };
}

async function main() {
  const { PrismaClient } = require(CLIENT_DIR);
  const db = new PrismaClient({ datasources: { db: { url } } });

  if (argv.includes("--collation-only")) {
    const collation = await checkCollation(db);
    const companions = await checkGeneratedCompanions(db);
    const verdict = collation.verdict === "PASS" && companions.verdict === "PASS" ? "PASS" : "FAIL";
    const report = { verdict, mode: "collation-only", collation, generatedCompanions: companions };
    console.log(JSON.stringify(report, null, 2));
    if (reportPath) fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
    await db.$disconnect();
    console.error(
      verdict === "PASS"
        ? `APPLY-RAW-DDL-COLLATION-PASS: ${collation.collatesCAndIsText} of ${collation.expectedTextColumns} text column(s) are text AND collate "C", and ${companions.generatedAndText} of ${companions.expectedCompanions} folded companion(s) are STORED-generated over a "C" source`
        : `APPLY-RAW-DDL-COLLATION-FAIL: ${collation.notCollatedC.length} not collated "C", ${collation.notText.length} collate C but are not text, ${collation.missingColumns.length} missing; companions: ${companions.missingColumns.length} missing, ${companions.notGenerated.length} not generated, ${companions.sourceNotCollatedC.length} over a source that is not "C"`,
    );
    process.exit(verdict === "PASS" ? 0 : 1);
  }

  const applied = [];
  const skipped = [];
  const failed = [];
  const unreached = Object.keys(declared);

  for (const st of statements) {
    const exception = declared[st.sha256];
    if (exception) {
      skipped.push({ ...st, reason: exception.reason, finding: exception.finding || null });
      unreached.splice(unreached.indexOf(st.sha256), 1);
      console.log(`  DECLARED SKIP   ${st.file}  ${st.name}`);
      continue;
    }
    if (dryRun) {
      applied.push({ ...st, dryRun: true });
      continue;
    }
    try {
      await db.$executeRawUnsafe(st.sql);
      applied.push(st);
      console.log(`  applied         ${st.file}  ${st.name}`);
    } catch (e) {
      const message = (e && e.message ? e.message : String(e)).split("\n").filter(Boolean).slice(-4).join(" | ");
      failed.push({ ...st, error: message });
      console.log(`  FAILED          ${st.file}  ${st.name}`);
      console.log(`    statement: ${st.sql.replace(/\n/g, "\n               ")}`);
      console.log(`    error:     ${message}`);
    }
  }

  // An exception recorded for a statement that is not in the file any more is stale: the DDL was
  // regenerated and the exception now forgives nothing. A baseline that forgives itself is not one.
  const stale = unreached.map((sha) => ({ sha256: sha, reason: declared[sha].reason }));

  // Ticket 64: a dry run applied nothing, so there is nothing of its own to verify.
  const collation = dryRun ? { verdict: "SKIPPED", reason: "--dry-run applied nothing" } : await checkCollation(db);
  const companions = dryRun ? { verdict: "SKIPPED", reason: "--dry-run applied nothing" } : await checkGeneratedCompanions(db);
  const partialUniques = dryRun ? { verdict: "SKIPPED", reason: "--dry-run applied nothing" } : await checkPartialUniqueIndexes(db);

  const ok =
    failed.length === 0 && stale.length === 0 && collation.verdict !== "FAIL" && companions.verdict !== "FAIL" && partialUniques.verdict !== "FAIL";
  const report = {
    verdict: ok ? "PASS" : "FAIL",
    collation,
    generatedCompanions: companions,
    rawUniqueIndexes: partialUniques,
    ddl: DDL,
    ddlSha256: crypto.createHash("sha256").update(fs.readFileSync(DDL)).digest("hex"),
    ddlFiles: files,
    exceptionsFile: EXCEPTIONS,
    dryRun,
    counts: { files: files.length, statements: statements.length, applied: applied.length, declaredSkip: skipped.length, failed: failed.length, staleExceptions: stale.length },
    declaredSkips: skipped.map((s) => ({ name: s.name, sha256: s.sha256, reason: s.reason, finding: s.finding })),
    failures: failed.map((f) => ({ file: f.file, name: f.name, sha256: f.sha256, statement: f.sql, error: f.error })),
    staleExceptions: stale,
  };

  console.log("");
  console.log(JSON.stringify(report, null, 2));
  if (reportPath) fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
  await db.$disconnect();
  process.exit(ok ? 0 : 1);
}

main().catch((e) => cannotAnswer(`the runner itself threw: ${e && e.message}`));
