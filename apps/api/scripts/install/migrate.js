/*
 * THE DATABASE STEP: brings a PostgreSQL database to the newest file of prisma/migrations-postgres.
 *
 *   node scripts/install/migrate.js            apply what is missing, in order
 *   node scripts/install/migrate.js --status   change nothing; say what is missing
 *
 * Each file runs in ONE transaction together with its row in the table schema_migration, so a file is applied whole and
 * recorded, or neither. The first failure stops the run. Running it again applies nothing that is recorded.
 *
 * It refuses (and changes nothing) when the database is not this system's: tables it did not make, tables it made that
 * are gone, a recorded file that has changed since, or a recorded file this release does not have.
 *
 * A LATER MIGRATION is one more NNNN_name.sql file in that folder. Nothing here needs editing. It may hold its own
 * BEGIN; and COMMIT; lines (they are left out here), and nothing that cannot run in a transaction, such as CREATE INDEX
 * CONCURRENTLY.
 *
 * Exit code: 0 nothing is missing (any more); 1 stopped; 3 the database is newer than this release; with --status also
 * 10 files are missing, and 11 files are missing and the database is empty, so there is nothing to back up.
 */
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { API_ROOT, Stop, openDatabase, connect, run } = require("./postgres");

const RECORD = "schema_migration";
const LOCK = "SELECT pg_advisory_xact_lock(hashtext('sukaan:schema_migration'));";
const MINIMUM_VERSION = 160000;

function readMigrations(folder) {
  const files = fs.readdirSync(folder).filter((f) => f.endsWith(".sql")).sort();
  if (files.length === 0) throw new Stop("There are no migration files in this release.");
  files.forEach((name, i) => {
    if (!/^\d{4}_[a-z0-9_]+\.sql$/.test(name)) throw new Stop(`${name} is not named NNNN_name.sql.`);
    if (Number(name.slice(0, 4)) !== i + 1) throw new Stop(`Migration ${String(i + 1).padStart(4, "0")} is missing or its number is used twice (found ${name}).`);
  });
  return files.map((name) => {
    // One text whatever the checkout did to line endings, so the same file always has the same fingerprint.
    const sql = fs.readFileSync(path.join(folder, name), "utf8").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
    return { name, sql, sha256: crypto.createHash("sha256").update(sql).digest("hex") };
  });
}

/** Every table of the database that no extension owns, except the record itself. */
const TABLES_SQL = `
  SELECT CASE WHEN n.nspname = 'public' THEN c.relname ELSE n.nspname || '.' || c.relname END
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE c.relkind IN ('r', 'p', 'f') AND n.nspname <> 'information_schema' AND n.nspname !~ '^pg_'
     AND NOT (n.nspname = 'public' AND c.relname = '${RECORD}')
     AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')`;

async function readState(db) {
  const [server] = await db.$queryRawUnsafe(
    `SELECT current_setting('server_version_num')::int AS version, current_setting('server_encoding') AS encoding, to_regclass('public.${RECORD}') IS NOT NULL AS recorded`,
  );
  if (server.version < MINIMUM_VERSION) throw new Stop("PostgreSQL 16 or newer is needed.");
  if (server.encoding !== "UTF8") throw new Stop("The database must be created with the encoding UTF8.");
  const tables = (await db.$queryRawUnsafe(`SELECT t.name FROM (${TABLES_SQL}) AS t(name) ORDER BY 1`)).map((r) => r.name);
  const applied = server.recorded ? await db.$queryRawUnsafe(`SELECT name, sha256, tables_after FROM public.${RECORD} ORDER BY name`) : [];
  return { tables, applied };
}

const few = (names) => names.slice(0, 5).join(", ") + (names.length > 5 ? ` and ${names.length - 5} more` : "");

/** What is missing, or a refusal. Pure: it judges what was read. */
function pendingOf(migrations, { tables, applied }) {
  const newer = applied.filter((a) => !migrations.some((m) => m.name === a.name)).map((a) => a.name);
  if (newer.length) throw new Stop(`The database is newer than this release: it has ${few(newer)}.`, 3);
  for (const a of applied) {
    if (migrations.find((m) => m.name === a.name).sha256 !== a.sha256) {
      throw new Stop(`${a.name} has changed since it was applied. Put the file back and write a new migration instead.`);
    }
  }
  const pending = migrations.filter((m) => !applied.some((a) => a.name === m.name));
  if (pending.length && applied.length && pending[0].name < applied[applied.length - 1].name) {
    throw new Stop(`${pending[0].name} was never applied, but a later migration was.`);
  }
  const made = applied.length ? applied[applied.length - 1].tables_after : [];
  const foreign = tables.filter((t) => !made.includes(t));
  if (foreign.length) throw new Stop(`The database holds tables this system did not make: ${few(foreign)}. Nothing was changed.`);
  const gone = made.filter((t) => !tables.includes(t));
  if (gone.length) throw new Stop(`Tables this system made are gone: ${few(gone)}. Nothing was changed.`);
  return pending;
}

/** The file and its record, as one transaction for the server to run. */
function scriptOf(migration) {
  return [
    "BEGIN;",
    LOCK,
    `CREATE TABLE IF NOT EXISTS public.${RECORD} (name text PRIMARY KEY, sha256 text NOT NULL, tables_after text[] NOT NULL, applied_at timestamptz NOT NULL DEFAULT now());`,
    migration.sql.replace(/^(BEGIN|COMMIT);[ \t]*$/gm, ""),
    `INSERT INTO public.${RECORD} (name, sha256, tables_after) VALUES ('${migration.name}', '${migration.sha256}', ARRAY(${TABLES_SQL} ORDER BY 1)::text[]);`,
    "COMMIT;",
  ].join("\n");
}

/** Sent whole to the server by Prisma's own command, which stops at the first error; the address goes by environment. */
function apply(migration, url) {
  const prisma = require.resolve("prisma/build/index.js", { paths: [API_ROOT] });
  const r = spawnSync(process.execPath, [prisma, "db", "execute", "--stdin", "--schema", path.join("prisma", "schema.postgres.prisma")], {
    cwd: API_ROOT,
    env: { ...process.env, DATABASE_URL_POSTGRES: url.toString(), PRISMA_HIDE_UPDATE_MESSAGE: "1" },
    input: scriptOf(migration),
    encoding: "utf8",
  });
  if (r.status !== 0) {
    throw new Stop(`${migration.name} failed and was undone; the files before it stay applied.\n${(r.stderr || r.stdout || r.error?.message || "").trim()}`);
  }
}

async function migrate({ folder, url, statusOnly = false, log = console.log }) {
  const migrations = readMigrations(folder);
  const db = connect(url);
  try {
    const state = await readState(db);
    let pending = pendingOf(migrations, state);
    if (statusOnly) {
      log(pending.length ? `Missing: ${pending.map((m) => m.name).join(", ")}` : `Up to date: ${migrations.length} migrations applied.`);
      return pending.length ? (state.applied.length ? 10 : 11) : 0;
    }
    const count = pending.length;
    while (pending.length) {
      apply(pending[0], url);
      log(`applied ${pending[0].name}`);
      // Read again rather than assume: what the server holds now decides what is next.
      const left = pendingOf(migrations, await readState(db));
      if (left.length >= pending.length) throw new Stop(`${pending[0].name} ran but was not recorded.`);
      pending = left;
    }
    log(count ? `Up to date: ${migrations.length} migrations applied, ${count} of them now.` : `Up to date: nothing to apply (${migrations.length} migrations).`);
    return 0;
  } finally {
    await db.$disconnect();
  }
}

const MIGRATIONS = path.join(API_ROOT, "prisma", "migrations-postgres");

if (require.main === module) {
  run(async () => {
    const unknown = process.argv.slice(2).filter((a) => a !== "--status");
    if (unknown.length) throw new Stop(`Unknown option ${unknown[0]}.`);
    return migrate({ folder: MIGRATIONS, url: await openDatabase(), statusOnly: process.argv.includes("--status") });
  });
}

module.exports = { migrate, readMigrations, pendingOf, MIGRATIONS };
