/*
 * BACKUP, AND A RESTORE THAT PROVES ITSELF.
 *
 *   node scripts/install/backup.js --to <folder>                       writes <database>-<time>.dump and .json
 *   node scripts/install/backup.js --before-update <folder>            the same, then removes old ones (the rule below)
 *   node scripts/install/backup.js --nightly <folder>                  the same, then copies to BACKUP_COPY_TO and calls
 *                                                                      BACKUP_PING_URL; sukaan-backup.timer runs this
 *   node scripts/install/backup.js --test <file.dump>                  restores to a scratch database, compares, drops it
 *   node scripts/install/backup.js --restore <file.dump> --into <name> restores to a NEW database, compares, keeps it
 *   node scripts/install/backup.js --key-line                          the line for the other machine (THE COPY, below)
 *
 * The .json beside a dump holds the row count of every table and the total of every number column (money included),
 * read in the same snapshot as the dump itself, so both describe one moment while people keep working. A restore
 * passes only when the restored database gives exactly the same counts and totals, and its ledger is balanced if the
 * original was. A database that exists is never written over.
 *
 * NOTICED WHEN IT IS MISSING. BACKUP_PING_URL is an address of a watching service outside this server, which sends an
 * e-mail when the call does not come in time. It is called last, so a failed backup, a failed copy, a stopped timer and
 * a dead server all look the same to it: no call.
 *
 * WHAT IS REMOVED: backups older than 30 days, but never one of the newest 7, and only after a new one was finished.
 *
 * It needs pg_dump and pg_restore (the postgresql-client package, version 16 or the server's, whichever is newer), and
 * for the two restores a database user that may create databases.
 */
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { Stop, openDatabase, databaseName, withDatabase, connect, libpqEnv, run } = require("./postgres");

const quote = (name) => `"${name.replace(/"/g, '""')}"`;

/** Runs a program without stopping this process, whose open transaction may hold a snapshot. */
function program(name, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(name, args, { env, stdio: ["ignore", "inherit", "inherit"] });
    child.on("error", (e) => reject(new Stop(e.code === "ENOENT" ? `${name} is not installed.` : e.message)));
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Stop(`${name} failed (exit ${code}).`))));
  });
}
const client = (name, args, url) => program(name, args, libpqEnv(url));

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

const KEEP_DAYS = 30;
const KEEP_AT_LEAST = 7;
const DAY = 24 * 60 * 60 * 1000;

/** Which files of a backup folder may go. Pure: the time is read from the name, and only names this file writes count. */
function removable(names, now) {
  const timeOf = (name, end) => {
    const m = new RegExp(`-(\\d{4})(\\d\\d)(\\d\\d)T(\\d\\d)(\\d\\d)(\\d\\d)Z\\.${end}$`).exec(name);
    return m ? Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5], m[6]) : null;
  };
  const finished = names
    .map((name) => ({ name, time: timeOf(name, "dump") }))
    .filter((f) => f.time !== null && names.includes(summaryFile(f.name)))
    .sort((a, b) => b.time - a.time);
  const old = finished.slice(KEEP_AT_LEAST).filter((f) => now - f.time > KEEP_DAYS * DAY);
  // What a run that was cut off left behind: never a backup, and as large as one.
  const broken = names.filter((name) => {
    const time = timeOf(name, "dump\\.partial");
    return time !== null && now - time > 2 * DAY;
  });
  return [...old.flatMap((f) => [f.name, summaryFile(f.name)]), ...broken];
}

function removeOld(folder) {
  for (const name of removable(fs.readdirSync(folder), Date.now())) {
    fs.rmSync(path.join(folder, name));
    console.log(`Removed: ${name}`);
  }
  return 0;
}

/*
 * THE COPY ON ANOTHER MACHINE. The key the copy goes with may only add backups there, never run a command, read, delete
 * or write over one: its line in that machine's authorized_keys (printed by --key-line) carries RECEIVER as the only
 * command it can run, whatever it asks for. RECEIVER needs nothing but a POSIX shell and coreutils, and keeps the files
 * in the folder sukaan-backups of that user's home.
 *
 *   list              the names that are there
 *   sums <name>...    the sha256 of each of these that is there, so a name counts as copied only with the same content
 *   put <name> <sha>  a new file from stdin; kept only when whole (its sha256) and when no file has that name
 *
 * A file arrives under a temporary name and is hard-linked to its own, which fails when that name is taken. One arrives
 * at a time (flock on the folder), so any temporary name found before it was left by a copy that was cut off, and goes.
 *
 * The line starts with the folder's limits, gb and files: past either, a new file is refused (exit 4) and nothing there
 * is touched. They are changed in the line itself, on the machine they protect.
 */
const RECEIVER = [
  "gb=50 files=10000; umask 077; set -f; set -- $SSH_ORIGINAL_COMMAND; d=sukaan-backups; mkdir -p $d || exit 1;",
  "no() { s=$1; shift; echo $* >&2; exit $s; };",
  "ok() { case $1 in *[!A-Za-z0-9._-]*|.*) no 2 refused;; *-[0-9]*Z.dump|*-[0-9]*Z.json) ;; *) no 2 refused;; esac; };",
  "full='sukaan-backups has reached its limit: remove old backups there, or raise gb or files in the line of this key';",
  "case $#:$1 in",
  "1:list) ls -1 $d;;",
  "*:sums) shift; for n; do ok $n; [ ! -f $d/$n ] || echo $(sha256sum < $d/$n | cut -c1-64) $n; done;;",
  "3:put) ok $2; case $3 in *[!0-9a-f]*) no 2 refused;; esac;",
  "exec 9< $d; flock -w 900 9 || no 1 'another copy is still arriving';",
  "find $d -maxdepth 1 -name '.arriving.*' -delete;",
  "[ ! -e $d/$2 ] || no 3 'that name is there already, and is kept';",
  "left=$(((gb * 1048576 - $(du -sk $d | cut -f1)) * 1024));",
  "[ $left -gt 0 ] && [ $(ls -1 $d | wc -l) -lt $files ] || no 4 $full;",
  "t=$(mktemp $d/.arriving.XXXXXX) || exit 1;",
  "head -c $left > $t && [ $(sha256sum < $t | cut -c1-64) = $3 ] && ln $t $d/$2; s=$?; size=$(wc -c < $t); rm -f $t;",
  "[ $s = 0 ] || [ $size -lt $left ] || no 4 $full; exit $s;;",
  "*) no 2 'This key may only add backups.';;",
  "esac",
].join(" ");

/** The line for the other machine's authorized_keys: this user's key, able to run RECEIVER and nothing else. */
function keyLine() {
  const key = path.join(require("os").userInfo().homedir, ".ssh", "id_ed25519");
  if (!fs.existsSync(`${key}.pub`)) {
    fs.mkdirSync(path.dirname(key), { recursive: true, mode: 0o700 });
    const made = require("child_process").spawnSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", "sukaan backups", "-f", key], { stdio: "inherit" });
    if (made.status !== 0) throw new Stop("ssh-keygen could not make the key.");
  }
  const pub = fs.readFileSync(`${key}.pub`, "utf8").trim();
  console.log(`restrict,command="${RECEIVER}" ${pub}`);
  return 0;
}

/** Runs ssh to the other machine and gives what it printed; a file, when given, goes to its stdin. */
function remote(target, args, file) {
  const { PATH, HOME } = process.env;
  return new Promise((resolve, reject) => {
    const child = spawn("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=30", "-o", "ServerAliveInterval=30", "--", target, ...args], {
      env: { PATH, HOME },
      stdio: [file ? "pipe" : "ignore", "pipe", "inherit"],
    });
    let out = "";
    child.stdout.on("data", (b) => (out += b));
    if (file) {
      fs.createReadStream(file).on("error", (e) => child.stdin.destroy(e)).pipe(child.stdin);
      child.stdin.on("error", () => undefined); // a refusal closes it early; the exit code says why
    }
    child.on("error", (e) => reject(new Stop(e.code === "ENOENT" ? "ssh is not installed." : e.message)));
    child.on("exit", (code) => resolve({ code, out }));
  });
}

const sha256Of = (file) =>
  new Promise((resolve, reject) => {
    const hash = require("crypto").createHash("sha256");
    fs.createReadStream(file).on("data", (b) => hash.update(b)).on("error", reject).on("end", () => resolve(hash.digest("hex")));
  });

/**
 * Every finished backup the other machine does not have yet: the dump first, so a summary there means its dump is. A
 * name that is there with other content is not this backup: the rest is still copied, and then it stops and says so.
 */
async function copyTo(target, folder) {
  if (!/^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$/.test(target)) {
    throw new Stop("BACKUP_COPY_TO must be user@machine, such as keeper@backups.example.com, with nothing after it.");
  }
  const listed = await remote(target, ["list"]);
  if (listed.code !== 0) throw new Stop(`The machine in BACKUP_COPY_TO did not answer (ssh exit ${listed.code}).`);
  const there = new Set(listed.out.split("\n").filter(Boolean));
  const names = fs.readdirSync(folder);
  const finished = names.filter((n) => n.endsWith(".dump") && names.includes(summaryFile(n))).sort();
  const wanted = finished.flatMap((n) => [n, summaryFile(n)]);
  const known = wanted.filter((n) => there.has(n));
  const sums = known.length ? await remote(target, ["sums", ...known]) : { code: 0, out: "" };
  if (sums.code !== 0) {
    throw new Stop(`The machine in BACKUP_COPY_TO did not say what its backups hold (exit ${sums.code}). Put the line that --key-line prints there again: it may be an older one.`);
  }
  const same = new Set(sums.out.split("\n"));
  const taken = [];
  let sent = 0;
  for (const name of wanted) {
    const file = path.join(folder, name);
    const sha = await sha256Of(file);
    if (there.has(name)) {
      if (!same.has(`${sha} ${name}`)) taken.push(name);
      continue;
    }
    const put = await remote(target, ["put", name, sha], file);
    if (put.code === 3) {
      taken.push(name);
      continue;
    }
    if (put.code !== 0) throw new Stop(`${name} could not be copied to BACKUP_COPY_TO (exit ${put.code}).`);
    sent += 1;
  }
  console.log(`Copied to BACKUP_COPY_TO: ${sent} new files.`);
  if (taken.length) {
    throw new Stop(`On the machine in BACKUP_COPY_TO these names hold something else than the backup made here, so it has no copy there: ${taken.join(", ")}. Look at them there and move them away; the next night copies the backup.`);
  }
}

async function ping(address) {
  for (let i = 1; ; i += 1) {
    const ok = await fetch(address, { signal: AbortSignal.timeout(20_000) }).then((r) => r.ok, () => false);
    if (ok) return console.log("Reported to BACKUP_PING_URL.");
    if (i === 3) throw new Stop("The backup is made, but the address in BACKUP_PING_URL does not answer.");
    await new Promise((resolve) => setTimeout(resolve, 5_000));
  }
}

async function nightly(url, folder) {
  const { BACKUP_COPY_TO, BACKUP_PING_URL } = process.env;
  await backup(url, folder);
  removeOld(folder);
  if (BACKUP_COPY_TO) await copyTo(BACKUP_COPY_TO, folder);
  else console.log("BACKUP_COPY_TO is empty: there is no copy on another machine.");
  if (BACKUP_PING_URL) await ping(BACKUP_PING_URL);
  else console.log("BACKUP_PING_URL is empty: nobody is told when a backup is missing.");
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
    // Never throws, so a failed comparison keeps its own message, and the connection is always closed.
    try {
      if (created && !(ok && keep) && !(await drop(admin, name))) {
        const shell = /^[A-Za-z0-9_]+$/.test(name) ? name : `'${name.replace(/'/g, `'\\''`)}'`;
        console.error(
          `LEFT OVER: the scratch database ${name} could not be dropped and is still there, as large as the original. ` +
            `Drop it on the database's machine with:\n  sudo -u postgres dropdb ${shell}`,
        );
      }
    } finally {
      await admin.$disconnect();
    }
  }
  return 0;
}

/**
 * Drops a database this run made; false when it is still there after three tries. A plain DROP stops an autovacuum
 * worker in it by itself and waits for it; WITH (FORCE) would have to end that worker, which a user that is not a
 * superuser may not. So only this user's own connections there are ended first, and anyone else's makes it wait.
 */
async function drop(admin, name) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await admin.$queryRawUnsafe(
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND usename = current_user AND pid <> pg_backend_pid()",
        name,
      );
      await admin.$executeRawUnsafe(`DROP DATABASE ${quote(name)}`);
      return true;
    } catch (e) {
      const seen = await admin
        .$queryRawUnsafe(
          "SELECT coalesce(backend_type, 'hidden from this user') AS type, coalesce(usename, 'no user') AS user FROM pg_stat_activity WHERE datname = $1",
          name,
        )
        .catch(() => []);
      const who = seen.map((s) => `${s.type}, ${s.user}`).join("; ") || "nothing";
      console.error(`Dropping ${name} failed (try ${attempt} of 3): ${e.meta?.message || e.message} Connected to it: ${who}.`);
      if (attempt === 3) return false;
      await new Promise((resolve) => setTimeout(resolve, 2_000));
    }
  }
}

if (require.main === module) {
  run(async () => {
    if (process.argv[2] === "--key-line" && process.argv.length === 3) return keyLine();
    const args = {};
    for (let i = 2; i < process.argv.length; i += 2) {
      const key = process.argv[i];
      if (!["--to", "--before-update", "--nightly", "--test", "--restore", "--into"].includes(key) || !process.argv[i + 1]) {
        throw new Stop("Use --to, --before-update or --nightly with a <folder>, --test <file.dump>, or --restore <file.dump> --into <new database name>.");
      }
      args[key.slice(2)] = process.argv[i + 1];
    }
    const url = await openDatabase();
    const given = Object.keys(args).sort().join(" ");
    if (given === "to") return backup(url, path.resolve(args.to));
    if (given === "before-update") return (await backup(url, path.resolve(args[given]))) || removeOld(path.resolve(args[given]));
    if (given === "nightly") return nightly(url, path.resolve(args.nightly));
    if (given === "test") return restore(url, path.resolve(args.test), `${databaseName(url)}_restore_test_${process.pid}`, false);
    if (given === "into restore") return restore(url, path.resolve(args.restore), args.into, true);
    throw new Stop("Use one of: --to, --before-update, --nightly, --test, or --restore with --into.");
  });
}

module.exports = { differences, removable, RECEIVER };
