/*
 * BACKUP, AND A RESTORE THAT PROVES ITSELF.
 *
 *   node scripts/install/backup.js --to <folder>                       writes <database>-<time>.dump and .json
 *   node scripts/install/backup.js --test <file.dump>                  restores to a scratch database, compares, drops it
 *   node scripts/install/backup.js --restore <file.dump> --into <name> restores to a NEW database, compares, keeps it
 *
 * The .json beside a dump holds the row count of every table and the total of every number column (money included),
 * read in the same snapshot as the dump itself, so both describe one moment while people keep working. A restore
 * passes only when the restored database gives exactly the same counts and totals, and its ledger is balanced if the
 * original was. A database that exists is never written over.
 *
 * It needs pg_dump and pg_restore (the postgresql-client package, version 16 or the server's, whichever is newer), and
 * for the two restores a database user that may create databases.
 */
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { Stop, openDatabase, databaseName, withDatabase, connect, libpqEnv, run } = require("./postgres");

const quote = (name) => `"${name.replace(/"/g, '""')}"`;

/** Runs a PostgreSQL client program without stopping this process, whose open transaction holds the snapshot. */
function client(program, args, url) {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { env: libpqEnv(url), stdio: ["ignore", "inherit", "inherit"] });
    child.on("error", (e) => reject(new Stop(e.code === "ENOENT" ? `${program} is not installed (package postgresql-client).` : e.message)));
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Stop(`${program} failed (exit ${code}).`))));
  });
}

/** Every table's row count and the exact total of each of its number columns; the ledger's two sides by name. */
async function summarise(db) {
  const columns = await db.$queryRawUnsafe(`
    SELECT c.relname AS table, a.attname AS column, t.typname AS type
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
      JOIN pg_type t ON t.oid = a.atttypid
     WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
     ORDER BY 1, 2`);
  const NUMBERS = ["float4", "float8", "numeric", "int2", "int4", "int8"];
  const tables = {};
  for (const table of new Set(columns.map((c) => c.table))) {
    const numbers = columns.filter((c) => c.table === table && NUMBERS.includes(c.type)).map((c) => c.column);
    // Added as numeric: a float total depends on the order the rows are read in.
    const sums = numbers.map((c, i) => `coalesce(sum(${quote(c)}::numeric), 0)::text AS "s${i}"`);
    const [row] = await db.$queryRawUnsafe(`SELECT count(*)::text AS n${sums.map((s) => `, ${s}`).join("")} FROM public.${quote(table)}`);
    tables[table] = { rows: row.n, totals: Object.fromEntries(numbers.map((c, i) => [c, row[`s${i}`]])) };
  }
  if (Object.keys(tables).length === 0) throw new Stop("The database holds no tables.");
  const [ledger] = tables.journal_line
    ? await db.$queryRawUnsafe(`SELECT coalesce(sum(debit::numeric), 0)::text AS debit, coalesce(sum(credit::numeric), 0)::text AS credit,
          round(coalesce(sum(debit::numeric - credit::numeric), 0), 2) = 0 AS balanced FROM public.journal_line`)
    : [null];
  return { tables, ledger };
}

/** Every difference between two summaries, as lines. None means the same counts and the same totals. */
function differences(before, after) {
  const out = [];
  for (const table of new Set([...Object.keys(before.tables), ...Object.keys(after.tables)])) {
    const a = before.tables[table];
    const b = after.tables[table];
    if (!a || !b) out.push(`${table}: only in the ${a ? "backup" : "restored database"}`);
    else {
      if (a.rows !== b.rows) out.push(`${table}: ${a.rows} rows in the backup, ${b.rows} restored`);
      for (const column of new Set([...Object.keys(a.totals), ...Object.keys(b.totals)])) {
        if (a.totals[column] !== b.totals[column]) out.push(`${table}.${column}: the totals differ`);
      }
    }
  }
  if (before.ledger?.balanced && !after.ledger?.balanced) out.push("the ledger was balanced and the restored one is not");
  return out;
}

const summaryFile = (dump) => dump.replace(/\.dump$/, "") + ".json";

async function backup(url, folder) {
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const time = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "Z");
  const dump = path.join(folder, `${databaseName(url)}-${time}.dump`);
  if (fs.existsSync(dump)) throw new Stop(`${dump} exists already.`);
  const partial = `${dump}.partial`;
  fs.closeSync(fs.openSync(partial, "wx", 0o600)); // only its owner may read it: it holds everyone's data
  const db = connect(url);
  let summary;
  try {
    summary = await db.$transaction(
      async (tx) => {
        const [{ snapshot }] = await tx.$queryRawUnsafe("SELECT pg_export_snapshot() AS snapshot");
        await client("pg_dump", ["--format=custom", "--no-owner", "--no-privileges", `--snapshot=${snapshot}`, `--file=${partial}`], url);
        return summarise(tx);
      },
      { isolationLevel: "RepeatableRead", maxWait: 30_000, timeout: 6 * 60 * 60 * 1000 },
    );
  } catch (e) {
    fs.rmSync(partial, { force: true });
    throw e;
  } finally {
    await db.$disconnect();
  }
  fs.writeFileSync(summaryFile(dump), JSON.stringify(summary, null, 1) + "\n", { mode: 0o600 });
  fs.renameSync(partial, dump); // last, so a file named .dump is always a finished one with its summary
  console.log(`Backup written: ${dump}`);
  return 0;
}

async function restore(url, dump, name, keep) {
  if (!fs.existsSync(dump)) throw new Stop(`${dump} does not exist.`);
  if (!fs.existsSync(summaryFile(dump))) throw new Stop(`${summaryFile(dump)} is missing: without it the restore cannot be checked.`);
  const before = JSON.parse(fs.readFileSync(summaryFile(dump), "utf8"));
  const admin = connect(url);
  let created = false;
  let ok = false;
  try {
    if ((await admin.$queryRawUnsafe("SELECT 1 AS n FROM pg_database WHERE datname = $1", name)).length) {
      throw new Stop(`The database ${name} exists already. Choose a new name; nothing is ever written over.`);
    }
    // Text sorts and compares as in the original only with the original's encoding and language rules.
    const [from] = await admin.$queryRawUnsafe(
      "SELECT pg_encoding_to_char(encoding) AS encoding, datcollate AS collate, datctype AS ctype FROM pg_database WHERE datname = current_database()",
    );
    const literal = (v) => `'${v.replace(/'/g, "''")}'`;
    await admin.$executeRawUnsafe(
      `CREATE DATABASE ${quote(name)} TEMPLATE template0 ENCODING ${literal(from.encoding)} LC_COLLATE ${literal(from.collate)} LC_CTYPE ${literal(from.ctype)}`,
    );
    created = true;
    const target = withDatabase(url, name);
    await client("pg_restore", ["--no-owner", "--no-privileges", "--exit-on-error", "--single-transaction", `--dbname=${name}`, dump], target);
    const db = connect(target);
    let after;
    try {
      after = await summarise(db);
    } finally {
      await db.$disconnect();
    }
    const different = differences(before, after);
    if (different.length) throw new Stop(`The restored database is not the same:\n  ${different.slice(0, 20).join("\n  ")}`);
    ok = true;
    const rows = Object.values(after.tables).reduce((n, t) => n + Number(t.rows), 0);
    console.log(`Restore checked: ${Object.keys(after.tables).length} tables, ${rows} rows, every row count and total the same.`);
    if (after.ledger) console.log(`Ledger: ${after.ledger.balanced ? "debits equal credits" : "NOT balanced, in the original too"}.`);
    if (keep) console.log(`The database ${name} is ready. To use it, put its name in DATABASE_URL_POSTGRES and restart the API.`);
  } finally {
    if (created && !(ok && keep)) await admin.$executeRawUnsafe(`DROP DATABASE ${quote(name)} WITH (FORCE)`);
    await admin.$disconnect();
  }
  return 0;
}

if (require.main === module) {
  run(async () => {
    const args = {};
    for (let i = 2; i < process.argv.length; i += 2) {
      const key = process.argv[i];
      if (!["--to", "--test", "--restore", "--into"].includes(key) || !process.argv[i + 1]) {
        throw new Stop("Use --to <folder>, --test <file.dump>, or --restore <file.dump> --into <new database name>.");
      }
      args[key.slice(2)] = process.argv[i + 1];
    }
    const url = await openDatabase();
    const given = Object.keys(args).sort().join(" ");
    if (given === "to") return backup(url, path.resolve(args.to));
    if (given === "test") return restore(url, path.resolve(args.test), `${databaseName(url)}_restore_test_${process.pid}`, false);
    if (given === "into restore") return restore(url, path.resolve(args.restore), args.into, true);
    throw new Stop("Use one of: --to, --test, or --restore with --into.");
  });
}

module.exports = { differences };
