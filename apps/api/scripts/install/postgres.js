/*
 * What the install commands share: the address, the client, and one way to stop. Nothing here prints the address or
 * any part of it: a person is told which setting is wrong, never what it holds.
 */
const path = require("path");

const API_ROOT = path.resolve(__dirname, "..", "..");
const CLIENT_DIR = path.join(API_ROOT, "node_modules", ".prisma", "client-postgres");

/** A stop in plain words, with the exit code the caller reads. */
class Stop extends Error {
  constructor(message, exitCode = 1) {
    super(message);
    this.exitCode = exitCode;
  }
}

function databaseUrl() {
  const value = process.env.DATABASE_URL_POSTGRES;
  if (!value) throw new Stop("DATABASE_URL_POSTGRES is not set.");
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Stop("DATABASE_URL_POSTGRES is not a valid address.");
  }
  if (!["postgresql:", "postgres:"].includes(url.protocol) || url.pathname.length < 2) {
    throw new Stop("DATABASE_URL_POSTGRES must be a PostgreSQL address that names a database.");
  }
  if ((url.searchParams.get("schema") ?? "public") !== "public") {
    throw new Stop("DATABASE_URL_POSTGRES names a schema; the install commands only use the schema public.");
  }
  // A database on another machine is reached only with its certificate checked against the file that names it.
  const here = ["127.0.0.1", "localhost", "::1"].includes(hostOf(url)) || hostOf(url).startsWith("/");
  const checked = url.searchParams.get("sslmode") === "require" && url.searchParams.get("sslaccept") === "strict" && url.searchParams.get("sslcert");
  if (!here && !checked) {
    throw new Stop(
      "DATABASE_URL_POSTGRES points at another machine, so it must end in ?sslmode=require&sslcert=<the database's certificate>&sslaccept=strict (deploy/README.md, \"The database on another machine\").",
    );
  }
  return url;
}

/** The machine, or the folder of this machine's socket, that the client goes to: ?host= comes before the address's own. */
function hostOf(url) {
  return (url.searchParams.getAll("host").at(-1) || url.hostname).replace(/^\[|\]$/g, "") || "localhost";
}

const databaseName = (url) => decodeURIComponent(url.pathname.slice(1));

function withDatabase(url, name) {
  const other = new URL(url);
  other.pathname = `/${encodeURIComponent(name)}`;
  return other;
}

function connect(url) {
  const { PrismaClient } = require(CLIENT_DIR);
  return new PrismaClient({ datasourceUrl: url.toString(), log: [] });
}

/** The address, once the database behind it has answered. Only an explicit $connect gives a failure its code. */
async function openDatabase() {
  const url = databaseUrl();
  const db = connect(url);
  try {
    await db.$connect();
  } finally {
    await db.$disconnect();
  }
  return url;
}

/** The same address for pg_dump and pg_restore, as variables: a password in an argument shows in the process list. */
function libpqEnv(url) {
  const env = {
    ...process.env,
    PGHOST: hostOf(url),
    PGPORT: url.port || "5432",
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: databaseName(url),
  };
  if (url.searchParams.get("sslmode")) env.PGSSLMODE = url.searchParams.get("sslmode");
  // The same check as the API's own client (Prisma's sslaccept=strict and sslcert), in libpq's words.
  if (url.searchParams.get("sslaccept") === "strict") {
    env.PGSSLMODE = "verify-full";
    env.PGSSLROOTCERT = url.searchParams.get("sslcert") || "system";
  }
  return env;
}

const CONNECTION = {
  P1000: "PostgreSQL refused the user name or the password in DATABASE_URL_POSTGRES.",
  P1001: "PostgreSQL cannot be reached at the address in DATABASE_URL_POSTGRES.",
  P1003: "The database named in DATABASE_URL_POSTGRES does not exist.",
  P1010: "The user in DATABASE_URL_POSTGRES may not use that database.",
};

/** Prisma's own words for a database it cannot open name the host, the user and the database, so they are never shown. */
function reason(e) {
  if (e instanceof Stop) return e.message;
  const code = e.errorCode ?? e.code;
  if (CONNECTION[code]) return CONNECTION[code];
  if (e.name === "PrismaClientInitializationError") return `The database could not be opened (${code ?? "no code"}).`;
  return e.meta?.message || e.message;
}

/** Runs a command's main function; its exit code is the verdict. */
function run(main) {
  main().then(
    (code) => {
      process.exitCode = code ?? 0;
    },
    (e) => {
      console.error(`STOPPED: ${reason(e)}`);
      process.exitCode = e instanceof Stop ? e.exitCode : 1;
    },
  );
}

module.exports = { API_ROOT, Stop, databaseUrl, openDatabase, databaseName, withDatabase, connect, libpqEnv, run };
