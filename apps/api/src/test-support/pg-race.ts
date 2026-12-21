/**
 * F2 (phase 3, owner ruling 2 of 16 Dec): THE HARNESS FOR TWO MONEY TRANSACTIONS COLLIDING ON A REAL POSTGRESQL.
 *
 * Every race proof before F2 ran on MongoDB only (`*.mongo.test.ts`). The `*.race.postgres.test.ts` files built on
 * this module run the same code paths, through the process's REAL client (src/lib/prisma.ts with
 * SUKAAN_DB=postgres: the translation shim and the ADR-018 omit included), against real tables, and force the
 * interleaving instead of hoping for it:
 *
 *   1. side A runs until its transaction's work is done, and is HELD there, uncommitted;
 *   2. side B starts, on a transaction of its own;
 *   3. A is released as soon as B is seen waiting on a row lock in this schema (pg_stat_activity), or B has
 *      finished, whichever comes first (3 s at most, recorded);
 *   4. both are awaited; every attempt of each side's transactions is counted, and every error a transaction
 *      threw (a retried one included) is recorded with its Prisma code, meta and message.
 *
 * So "both passed the check before either committed" is what happens, every run, on every engine setting.
 *
 * The schema is the test file's OWN (`f2_<name>_<pid>`), made and dropped by the file, in the scratch database
 * LEDGER_TOTALS_PG_URL names (CI's gate job sets it; scripts/suite-shards.js registers each file in
 * POSTGRES_SUITES under it). It holds every type, table and index of migrations-postgres/0001 WITHOUT foreign keys
 * (rows are seeded by hand), and the constraints of 0002-0004 that are not foreign keys: the partial unique
 * indexes and CHECKs, the "C" collations and the folded companion columns. Any later migration's indexes too
 * (and the extension 0006 needs).
 *
 * MEASUREMENT. With F2_MEASURE_OUT set to a directory, each race writes `<id>.json` there: what each side
 * returned or threw, its attempts, the errors its transactions threw, and the rows that decide whether the money
 * came out right. The verdict is still the test's own pass or fail (vitest's JSON reporter), never that file.
 */
import fs from "node:fs";
import path from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import { createRequire } from "node:module";

export const PG_URL = process.env.LEDGER_TOTALS_PG_URL ?? "";
const API = path.resolve(__dirname, "..", "..");
const MIGRATIONS = path.join(API, "prisma", "migrations-postgres");

export type Raw = {
  $executeRawUnsafe: (q: string, ...v: unknown[]) => Promise<number>;
  $queryRawUnsafe: <T>(q: string, ...v: unknown[]) => Promise<T>;
  $disconnect: () => Promise<void>;
};

/** The SQL of a migration file as statements: split at `;` ending a line, never inside a $tag$ body; comments dropped. */
export function sqlStatements(sql: string): string[] {
  const out: string[] = [];
  let cur = "";
  let dollar: string | null = null;
  for (const line of sql.replace(/\r\n/g, "\n").split("\n")) {
    if (dollar === null && /^\s*--/.test(line)) continue;
    cur += line + "\n";
    for (const m of line.matchAll(/\$[A-Za-z_]*\$/g)) dollar = dollar === null ? m[0] : dollar === m[0] ? null : dollar;
    if (dollar === null && /;\s*$/.test(line)) {
      const s = cur.trim();
      if (s) out.push(s);
      cur = "";
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** The DDL of the scratch schema, cut from the committed migrations (see the header). */
export function scratchDdl(): string[] {
  const files = fs.readdirSync(MIGRATIONS).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
  const keep: string[] = [];
  for (const f of files) {
    for (const s of sqlStatements(fs.readFileSync(path.join(MIGRATIONS, f), "utf8"))) {
      if (/FOREIGN KEY/i.test(s)) continue;
      // An index a later migration drops (0002 replaces whole-table unique keys with live-row ones) is not kept: the
      // scratch schema has the indexes the migrations leave, not every one they ever made.
      const dropped = /^DROP INDEX (?:IF EXISTS )?"([^"]+)"/.exec(s)?.[1];
      if (dropped) {
        const at = keep.findIndex((k) => new RegExp(`^CREATE (UNIQUE )?INDEX "${dropped}" `).test(k));
        if (at < 0) throw new Error(`${f} drops the index ${dropped}, which no earlier migration made`);
        keep.splice(at, 1);
        continue;
      }
      if (/^CREATE (TYPE|TABLE|UNIQUE INDEX|INDEX)\b/.test(s)) keep.push(s);
      else if (/^CREATE OR REPLACE FUNCTION\b/.test(s)) keep.push(s);
      else if (/^ALTER TABLE "[a-z_]+" (ADD CONSTRAINT|ADD COLUMN|ALTER COLUMN)\b/.test(s)) keep.push(s);
    }
  }
  if (!keep.some((s) => s.startsWith('CREATE TABLE "account"'))) throw new Error("0001 has no account table: the migrations were not read");
  return keep;
}

function postgresClient(): { PrismaClient: new (o: unknown) => Raw } {
  return createRequire(__filename)(path.join(API, "node_modules", ".prisma", "client-postgres")) as { PrismaClient: new (o: unknown) => Raw };
}

/** Make the file's own schema with every table, and return a raw client on it and the URL the app is given. */
export async function makeScratchSchema(schema: string): Promise<{ raw: Raw; url: string }> {
  const pg = postgresClient();
  const sep = PG_URL.includes("?") ? "&" : "?";
  const url = `${PG_URL}${sep}schema=${schema}`;
  const admin = new pg.PrismaClient({ datasources: { db: { url: PG_URL } } });
  await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  await admin.$disconnect();
  const raw = new pg.PrismaClient({ datasources: { db: { url } } });
  // Migration 0006's extension. It belongs to the database, not to this schema (dropping the schema must not drop it
  // under another file's), and files make their schemas at the same moment: one at a time, under a lock.
  await raw.$executeRawUnsafe(`DO $$ BEGIN PERFORM pg_advisory_xact_lock(hashtext('sukaan-btree-gist')); CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public; END $$`);
  // In batches: a round trip and a commit for each statement takes most of a small suite's time.
  const ddl = scratchDdl();
  for (let i = 0; i < ddl.length; i += 200) {
    await raw.$executeRawUnsafe(`DO $scratch_ddl$ BEGIN ${ddl.slice(i, i + 200).map((s) => `${s.replace(/;\s*$/, "")};`).join("\n")} END $scratch_ddl$`);
  }
  return { raw, url };
}

export async function dropScratchSchema(raw: Raw | undefined, schema: string): Promise<void> {
  if (!raw) return;
  await raw.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  await raw.$disconnect();
}

/** One row of a table in the schema: the given columns, and every NOT NULL column without a default given a value of its type. */
export async function insertRow(raw: Raw, schema: string, tableName: string, given: Record<string, unknown>): Promise<void> {
  const cols = await raw.$queryRawUnsafe<Array<{ column_name: string; data_type: string; udt_name: string }>>(
    `SELECT column_name, data_type, udt_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2 AND ((is_nullable = 'NO' AND column_default IS NULL AND is_generated = 'NEVER') OR column_name = ANY($3::text[]))`,
    schema,
    tableName,
    Object.keys(given),
  );
  if (!cols.length) throw new Error(`no table ${tableName} in ${schema}`);
  const types = new Map(cols.map((c) => [c.column_name, c]));
  const values: Record<string, unknown> = {};
  for (const c of cols) {
    if (c.column_name in given) continue;
    if (c.data_type === "USER-DEFINED") {
      const [first] = await raw.$queryRawUnsafe<Array<{ l: string }>>(
        `SELECT e.enumlabel AS l FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid JOIN pg_namespace n ON n.oid = t.typnamespace WHERE t.typname = $1 AND n.nspname = $2 ORDER BY e.enumsortorder LIMIT 1`,
        c.udt_name,
        schema,
      );
      values[c.column_name] = first.l;
    } else values[c.column_name] = filler(c.data_type);
  }
  for (const [k, v] of Object.entries(given)) {
    if (!types.has(k)) throw new Error(`${tableName} has no column ${k}`);
    values[k] = v;
  }
  const names = Object.keys(values);
  const cast = (n: string) => {
    const c = types.get(n)!;
    if (c.data_type === "USER-DEFINED") return `::"${c.udt_name}"`;
    if (c.data_type === "ARRAY") return `::${c.udt_name.replace(/^_/, "")}[]`;
    if (c.data_type === "jsonb") return "::jsonb";
    return "";
  };
  await raw.$executeRawUnsafe(
    `INSERT INTO "${tableName}" (${names.map((n) => `"${n}"`).join(", ")}) VALUES (${names.map((n, i) => `$${i + 1}${cast(n)}`).join(", ")})`,
    ...names.map((n) => (types.get(n)!.data_type === "jsonb" && values[n] !== null && typeof values[n] !== "string" ? JSON.stringify(values[n]) : values[n])),
  );
}
function filler(type: string): unknown {
  if (type.startsWith("timestamp")) return new Date("2026-01-01T00:00:00.000Z");
  if (type === "boolean") return false;
  if (type === "integer" || type === "double precision" || type === "bigint" || type === "numeric" || type === "real" || type === "smallint") return 0;
  if (type === "jsonb" || type === "json") return {};
  if (type === "ARRAY") return [];
  return "x";
}

// ------------------------------------------------------------------ the race

export type PrismaErrorShape = { name?: string; code?: string; meta?: unknown; message: string };
export function describeError(err: unknown): PrismaErrorShape {
  if (!err || typeof err !== "object") return { message: String(err) };
  const e = err as { name?: string; code?: unknown; meta?: unknown; message?: unknown; constructor?: { name?: string } };
  const message = typeof e.message === "string" ? e.message : String(err);
  return {
    name: e.constructor?.name ?? e.name,
    code: typeof e.code === "string" ? e.code : undefined,
    meta: e.meta,
    // The last line of Prisma's message is the database's; the code frame above it is the call site.
    message: message.split("\n").filter((l) => l.trim()).slice(-2).join(" | ").slice(0, 400),
  };
}

type SideLog = { transactions: number; options: unknown[]; errors: PrismaErrorShape[] };
function fresh(): SideLog {
  return { transactions: 0, options: [], errors: [] };
}
/**
 * The race's state lives on globalThis, not in this module: a test file's `vi.resetModules()` makes the mocked
 * `@/lib/prisma` load its own copy of this module, and both copies must see the same sides, logs and hold.
 */
type Shared = { side: AsyncLocalStorage<"A" | "B">; logs: Record<"A" | "B", SideLog>; hold: { reached: () => void; gate: Promise<void>; used: boolean } | null };
const shared: Shared = ((globalThis as { __f2PgRace?: Shared }).__f2PgRace ??= { side: new AsyncLocalStorage<"A" | "B">(), logs: { A: fresh(), B: fresh() }, hold: null });
const side = shared.side;
const logs = shared.logs;

/**
 * The app's client with its interactive `$transaction` observed: per side, every attempt is counted, its options
 * recorded, and the error it threw kept; side A's FIRST transaction is held after its work, before it commits,
 * while a race is set up. The call is otherwise passed through exactly: the same work, the same options (none when
 * the caller gave none).
 */
export function observeTransactions<T extends object>(client: T): T {
  return new Proxy(client, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (prop !== "$transaction" || typeof value !== "function") return value;
      return (work: unknown, ...rest: unknown[]) => {
        const who = side.getStore();
        if (!who || typeof work !== "function") return (value as (...a: unknown[]) => unknown).call(target, work, ...rest);
        const log = logs[who];
        log.transactions++;
        log.options.push(rest[0] ?? null);
        const first = log.transactions === 1;
        const held = async (tx: unknown) => {
          const out = await (work as (tx: unknown) => Promise<unknown>)(tx);
          const hold = shared.hold;
          if (who === "A" && first && hold && !hold.used) {
            hold.used = true;
            hold.reached();
            await hold.gate;
          }
          return out;
        };
        return ((value as (...a: unknown[]) => Promise<unknown>).call(target, held, ...rest) as Promise<unknown>).catch((err: unknown) => {
          log.errors.push(describeError(err));
          throw err;
        });
      };
    },
  });
}

export type Settled<T> = { ok: true; value: T } | { ok: false; error: PrismaErrorShape; thrown: unknown };
export type RaceOutcome<A, B> = {
  a: Settled<A>;
  b: Settled<B>;
  attempts: { A: number; B: number };
  options: { A: unknown[]; B: unknown[] };
  errors: { A: PrismaErrorShape[]; B: PrismaErrorShape[] };
  /** Why A was let go: B waited on a row lock A held, B finished first, or the cap (3 s unless the race names one). */
  releasedBecause: "B waits on a lock" | "B finished" | "cap" | "A never reached its hold";
};

const settle = <T>(p: Promise<T>): Promise<Settled<T>> =>
  p.then(
    (value) => ({ ok: true as const, value }),
    (thrown: unknown) => ({ ok: false as const, error: describeError(thrown), thrown }),
  );

/** How many backends wait on a lock in a statement naming this schema. */
async function lockWaiters(raw: Raw, schema: string): Promise<number> {
  const [{ n }] = await raw.$queryRawUnsafe<Array<{ n: number }>>(
    `SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE $1`,
    `%"${schema}".%`,
  );
  return n;
}

/** Run A and B so that both are inside their transactions before either commits (see the header). */
export async function race<A, B>(raw: Raw, schema: string, a: () => Promise<A>, b: () => Promise<B>, capMs = 3_000): Promise<RaceOutcome<A, B>> {
  logs.A = fresh();
  logs.B = fresh();
  let reached!: () => void;
  let release!: () => void;
  const reachedP = new Promise<void>((r) => (reached = r));
  const gate = new Promise<void>((r) => (release = r));
  shared.hold = { reached, gate, used: false };
  try {
    const pa = settle(side.run("A", a));
    const first = await Promise.race([reachedP.then(() => "held" as const), pa.then(() => "done" as const)]);
    if (first === "done") {
      release();
      const pb = settle(side.run("B", b));
      return { a: await pa, b: await pb, ...snapshot(), releasedBecause: "A never reached its hold" };
    }
    let bDone = false;
    const pb = settle(side.run("B", b)).then((r) => {
      bDone = true;
      return r;
    });
    const started = Date.now();
    let because: RaceOutcome<A, B>["releasedBecause"] = "cap";
    for (;;) {
      if (bDone) {
        because = "B finished";
        break;
      }
      if ((await lockWaiters(raw, schema)) > 0) {
        because = "B waits on a lock";
        break;
      }
      if (Date.now() - started > capMs) break;
      await new Promise((r) => setTimeout(r, 10));
    }
    release();
    return { a: await pa, b: await pb, ...snapshot(), releasedBecause: because };
  } finally {
    release();
    shared.hold = null;
  }
}
function snapshot() {
  return {
    attempts: { A: logs.A.transactions, B: logs.B.transactions },
    options: { A: logs.A.options, B: logs.B.options },
    errors: { A: logs.A.errors, B: logs.B.errors },
  };
}

/** With F2_MEASURE_OUT set, write one race's record there as `<id>.json` (evidence; never the verdict). */
export function record(id: string, data: unknown): void {
  const dir = process.env.F2_MEASURE_OUT;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  const replacer = (_k: string, v: unknown) => (v instanceof Error ? describeError(v) : typeof v === "bigint" ? String(v) : v);
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(data, replacer, 2) + "\n");
}

/** A 24-hex id from a number (the app's ids are ObjectId-shaped on both engines). */
export const hexId = (n: number) => n.toString(16).padStart(24, "0");

/** How many of a side's transactions have thrown so far in the race being run (the MongoDB twin of "B waits on a lock"). */
export const sideErrors = (who: "A" | "B"): number => logs[who].errors.length;
