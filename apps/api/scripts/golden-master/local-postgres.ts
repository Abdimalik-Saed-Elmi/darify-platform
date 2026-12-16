/**
 * Golden-master harness: the PostgreSQL arm's own database (issue #159, ticket 22).
 *
 * The PostgreSQL arm runs the SAME scenario (scenario.ts), under the SAME determinism controls
 * (controls.ts) and through the SAME seed path (src/prisma/demo-company.ts), with the app's client
 * switched to PostgreSQL the way the app itself switches it: SUKAAN_DB=postgres and
 * DATABASE_URL_POSTGRES (src/lib/db-provider.ts, src/lib/prisma.ts). Its canonical output is written
 * in the same format, so compare.ts diffs it against the MongoDB arm's output of the same commit.
 *
 * THE DATABASE. One dedicated database, `sukaan_golden_master_pg`, on the local PostgreSQL the
 * harnesses already use: the `sukaan-pg` container on localhost:5432 (user sukaan), which is what
 * scripts/p2/write-comparator/run-lane.sh's `pgdb` step uses. GM_PG_PORT moves only the port: the
 * existing CI jobs' PostgreSQL 16 service listens on 15432 (a job reusing it sets GM_PG_PORT=15432);
 * the CI job proposed in #195 brings its own service on 5432, the default. The harness refuses any
 * other host, user or database, and any query string or fragment (below).
 *
 * Every run starts EMPTY and goes through the REAL migrations, in the order every lane applies them:
 *   1. DROP DATABASE ... WITH (FORCE) and CREATE DATABASE, on the server's `postgres` database;
 *   2. prisma/migrations-postgres/0001_prisma_baseline.sql, through `prisma db execute`;
 *   3. 0002-0005 through scripts/postgres-boot/apply-raw-ddl.js (its DDL_FILES list), whose verdict is its exit code.
 */
import { spawnSync } from "child_process";
import path from "path";

export const GM_PG_HOSTS = new Set(["localhost", "127.0.0.1"]);
export const GM_PG_PORT = Number(process.env.GM_PG_PORT || 5432);
export const GM_PG_USER = "sukaan";
export const GM_PG_DB_NAME = "sukaan_golden_master_pg";

const API_ROOT = path.resolve(__dirname, "..", "..");
const CLIENT_DIR = path.join(API_ROOT, "node_modules", ".prisma", "client-postgres");
const BASELINE = path.join(API_ROOT, "prisma", "migrations-postgres", "0001_prisma_baseline.sql");

export function harnessPostgresUrl(): string {
  return `postgresql://${GM_PG_USER}:${GM_PG_USER}@localhost:${GM_PG_PORT}/${GM_PG_DB_NAME}`;
}

/** Refuse anything that is not the harness's own database on the local PostgreSQL. */
export function assertHarnessPostgresUrl(url: string | undefined): asserts url is string {
  if (!url) throw new Error("the PostgreSQL arm's database URL is not set");
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new Error("Refusing a PostgreSQL URL that does not parse");
  }
  const shown = `${u.protocol}//${u.hostname}:${u.port}${u.pathname}`;
  if (u.protocol !== "postgresql:" && u.protocol !== "postgres:") throw new Error(`Refusing ${shown}: not a postgresql:// URL`);
  if (!GM_PG_HOSTS.has(u.hostname)) throw new Error(`Refusing ${shown}: the golden-master PostgreSQL arm only runs on this machine`);
  if (Number(u.port || 5432) !== GM_PG_PORT) throw new Error(`Refusing ${shown}: the harness PostgreSQL is on port ${GM_PG_PORT} (GM_PG_PORT)`);
  // Prisma honours query parameters such as ?host=, which override the URL's authority (measured in the
  // #195 review): a URL that passes every check above could still connect elsewhere. None is allowed.
  if (u.search !== "" || u.hash !== "") throw new Error(`Refusing ${shown}: no query string or fragment is allowed (?host= would override the host)`);
  if (decodeURIComponent(u.username) !== GM_PG_USER) throw new Error(`Refusing ${shown}: the harness connects as ${GM_PG_USER} only`);
  if (u.pathname !== `/${GM_PG_DB_NAME}`) throw new Error(`Refusing ${shown}: the harness database is ${GM_PG_DB_NAME} and nothing else`);
}

type PgModule = {
  PrismaClient: new (o: unknown) => PgClient;
  Prisma: { dmmf: { datamodel: { models: DmmfModel[] } } };
};
export type DmmfField = { name: string; kind: string; type: string; isId?: boolean; isList?: boolean };
export type DmmfModel = { name: string; dbName?: string | null; fields: DmmfField[] };
type PgClient = {
  $executeRawUnsafe: (sql: string) => Promise<number>;
  $disconnect: () => Promise<void>;
} & Record<string, unknown>;

/** The generated PostgreSQL client (prisma generate --schema prisma/schema.postgres.prisma). */
export function postgresModule(): PgModule {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return require(CLIENT_DIR) as PgModule;
}

/** Drops and re-creates the harness database, then applies the real migrations to it. */
export async function recreateAndMigrate(url: string, rawDdlReport: string): Promise<void> {
  assertHarnessPostgresUrl(url);
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const { PrismaClient } = postgresModule();
  const c = new PrismaClient({ datasourceUrl: admin.toString() });
  try {
    await c.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${GM_PG_DB_NAME}" WITH (FORCE)`);
    await c.$executeRawUnsafe(`CREATE DATABASE "${GM_PG_DB_NAME}"`);
  } finally {
    await c.$disconnect();
  }
  const run = (what: string, cmd: string, args: string[]) => {
    const r = spawnSync(cmd, args, {
      cwd: API_ROOT,
      env: { ...process.env, DATABASE_URL_POSTGRES: url },
      encoding: "utf8",
      shell: process.platform === "win32",
    });
    if (r.status !== 0) throw new Error(`${what} failed (exit ${r.status}):\n${r.stdout}\n${r.stderr}`);
  };
  run("the PostgreSQL baseline (0001)", "npx", ["prisma", "db", "execute", "--url", url, "--file", BASELINE]);
  run("the raw DDL (0002-0005)", "node", ["scripts/postgres-boot/apply-raw-ddl.js", `--report=${rawDdlReport}`]);
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const singleStringId = (m: DmmfModel) => {
  const ids = m.fields.filter((f) => f.isId);
  return ids.length === 1 && ids[0].type === "String" ? ids[0].name : null;
};

/**
 * R1 on the PostgreSQL arm: every row's rank by id within its table, named after the MongoDB
 * COLLECTION of the same model, so a label means the same record on both arms. Ids are compared by
 * code unit, which is how MongoDB orders the harness's ObjectIds (bytes, i.e. lower-case hex).
 * Collections that shadow another record's id get no label (canonical.ts, ID_SHADOWING_COLLECTIONS).
 */
export async function labelsFromPostgres(url: string, mongoModels: DmmfModel[], shadowing: ReadonlySet<string>): Promise<Map<string, string>> {
  assertHarnessPostgresUrl(url);
  const { PrismaClient, Prisma } = postgresModule();
  const collectionOf = new Map(mongoModels.map((m) => [m.name, m.dbName ?? m.name]));
  const c = new PrismaClient({ datasourceUrl: url });
  const labels = new Map<string, string>();
  try {
    const models = [...Prisma.dmmf.datamodel.models].map((m) => ({ m, collection: collectionOf.get(m.name) ?? m.name }));
    models.sort((a, b) => (a.collection < b.collection ? -1 : a.collection > b.collection ? 1 : 0));
    for (const { m, collection } of models) {
      const idField = singleStringId(m);
      if (!idField || shadowing.has(collection)) continue;
      const delegate = c[lowerFirst(m.name)] as { findMany: (a: unknown) => Promise<Array<Record<string, string>>> };
      const ids = (await delegate.findMany({ select: { [idField]: true } })).map((r) => r[idField]);
      ids.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      ids.forEach((id, i) => labels.set(id, `${collection}#${i + 1}`));
    }
  } finally {
    await c.$disconnect();
  }
  return labels;
}

const HARNESS_ID = /^[0-9a-f]{24}$/;

/**
 * The leak check on the PostgreSQL arm: no stored DateTime may fall in the real run window, and every
 * single-String-id row must carry a harness id (C4) whose embedded second is outside it too. An id of
 * another shape means the engine (or the database) chose it - a control that did not hold.
 */
export async function leakCheckPostgres(url: string, from: number, to: number, RealDate: DateConstructor): Promise<string[]> {
  assertHarnessPostgresUrl(url);
  const { PrismaClient, Prisma } = postgresModule();
  const c = new PrismaClient({ datasourceUrl: url });
  const found = new Map<string, number>();
  const hit = (k: string) => found.set(k, (found.get(k) ?? 0) + 1);
  try {
    for (const m of Prisma.dmmf.datamodel.models) {
      const dates = m.fields.filter((f) => f.kind === "scalar" && f.type === "DateTime").map((f) => f.name);
      const idField = singleStringId(m);
      if (!dates.length && !idField) continue;
      const select = Object.fromEntries([...dates, ...(idField ? [idField] : [])].map((f) => [f, true]));
      const delegate = c[lowerFirst(m.name)] as { findMany: (a: unknown) => Promise<Array<Record<string, unknown>>> };
      for (const row of await delegate.findMany({ select })) {
        for (const f of dates) {
          for (const v of ([] as unknown[]).concat(row[f] ?? [])) {
            if (v instanceof RealDate) {
              const t = v.getTime();
              if (t >= from && t <= to) hit(`${m.name}.${f} (DateTime)`);
            }
          }
        }
        if (idField) {
          const id = String(row[idField]);
          if (!HARNESS_ID.test(id)) hit(`${m.name}.${idField} (an id the harness did not issue: ${id.slice(0, 12)}...)`);
          else {
            const t = parseInt(id.slice(0, 8), 16) * 1000;
            if (t >= from && t <= to) hit(`${m.name}.${idField} (id timestamp)`);
          }
        }
      }
    }
  } finally {
    await c.$disconnect();
  }
  return [...found.entries()].map(([k, n]) => `${k}: ${n} value(s)`);
}
