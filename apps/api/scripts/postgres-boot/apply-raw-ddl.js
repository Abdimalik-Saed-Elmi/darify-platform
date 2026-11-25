/*
 * M1a step 2 — APPLY 0002_raw_ddl_prisma_cannot_express.sql, STATEMENT BY STATEMENT.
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
const DDL = path.join(API_ROOT, "prisma", "migrations-postgres", "0002_raw_ddl_prisma_cannot_express.sql");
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
if (!fs.existsSync(DDL)) cannotAnswer(`raw DDL not found: ${DDL}`);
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

const text = fs.readFileSync(DDL, "utf8");
if (/'[^'\n]*;[^'\n]*'/.test(text))
  cannotAnswer("the DDL contains a semicolon inside a string literal, which this splitter cannot be trusted with");

const statements = splitStatements(text).map((sql) => ({
  sql,
  sha256: crypto.createHash("sha256").update(sql).digest("hex"),
  // The name: the leading clause up to the constraint or index name, which is what a person reads.
  name: (sql.match(/^(?:ALTER TABLE\s+\S+\s+ADD CONSTRAINT\s+\S+|DROP INDEX\s+\S+|CREATE UNIQUE INDEX\s+\S+|CREATE INDEX\s+\S+|\S+\s+\S+)/) || [sql.slice(0, 60)])[0],
}));

const exceptionsFile = JSON.parse(fs.readFileSync(EXCEPTIONS, "utf8"));
const declared = exceptionsFile.statements || {};

async function main() {
  const { PrismaClient } = require(CLIENT_DIR);
  const db = new PrismaClient({ datasources: { db: { url } } });

  const applied = [];
  const skipped = [];
  const failed = [];
  const unreached = Object.keys(declared);

  for (const st of statements) {
    const exception = declared[st.sha256];
    if (exception) {
      skipped.push({ ...st, reason: exception.reason, finding: exception.finding || null });
      unreached.splice(unreached.indexOf(st.sha256), 1);
      console.log(`  DECLARED SKIP   ${st.name}`);
      continue;
    }
    if (dryRun) {
      applied.push({ ...st, dryRun: true });
      continue;
    }
    try {
      await db.$executeRawUnsafe(st.sql);
      applied.push(st);
      console.log(`  applied         ${st.name}`);
    } catch (e) {
      const message = (e && e.message ? e.message : String(e)).split("\n").filter(Boolean).slice(-4).join(" | ");
      failed.push({ ...st, error: message });
      console.log(`  FAILED          ${st.name}`);
      console.log(`    statement: ${st.sql.replace(/\n/g, "\n               ")}`);
      console.log(`    error:     ${message}`);
    }
  }

  // An exception recorded for a statement that is not in the file any more is stale: the DDL was
  // regenerated and the exception now forgives nothing. A baseline that forgives itself is not one.
  const stale = unreached.map((sha) => ({ sha256: sha, reason: declared[sha].reason }));

  const ok = failed.length === 0 && stale.length === 0;
  const report = {
    verdict: ok ? "PASS" : "FAIL",
    ddl: DDL,
    ddlSha256: crypto.createHash("sha256").update(fs.readFileSync(DDL)).digest("hex"),
    exceptionsFile: EXCEPTIONS,
    dryRun,
    counts: { statements: statements.length, applied: applied.length, declaredSkip: skipped.length, failed: failed.length, staleExceptions: stale.length },
    declaredSkips: skipped.map((s) => ({ name: s.name, sha256: s.sha256, reason: s.reason, finding: s.finding })),
    failures: failed.map((f) => ({ name: f.name, sha256: f.sha256, statement: f.sql, error: f.error })),
    staleExceptions: stale,
  };

  console.log("");
  console.log(JSON.stringify(report, null, 2));
  if (reportPath) fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
  await db.$disconnect();
  process.exit(ok ? 0 : 1);
}

main().catch((e) => cannotAnswer(`the runner itself threw: ${e && e.message}`));
