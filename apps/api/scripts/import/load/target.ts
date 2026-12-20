/*
 * Data import, step 3: the PostgreSQL database that is filled, and the import's own notes in it.
 *
 * The notes are in a schema of their own, `data_import`, and are written in the same transaction as the
 * rows they describe, so a run that is killed leaves both or neither.
 */
import fs from "fs";
import path from "path";
import type { PrismaSchema } from "../../../src/architecture/prisma-schema";
import type { Ddl } from "../counts/ddl";
import { CannotStart } from "../counts/read-only";
import { fingerprintSql, type Fingerprint } from "./checksums";
import type { Kept, Reason, Refusal } from "./rows";

const API = path.join(__dirname, "..", "..", "..");
/** Any number; only two imports of the same database share it. */
const LOCK = 7_203_500_019;
const LONGEST_MS = 6 * 60 * 60 * 1000;

export interface Sql {
  $executeRawUnsafe(sql: string, ...values: unknown[]): Promise<number>;
  $queryRawUnsafe<T>(sql: string, ...values: unknown[]): Promise<T>;
}
interface Client extends Sql {
  $transaction<T>(
    work: (tx: Sql) => Promise<T>,
    options: { timeout: number; maxWait: number },
  ): Promise<T>;
  $disconnect(): Promise<void>;
}

/** PostgreSQL said something that is not about one row. Its words can hold values, so only its code. */
export class DatabaseStopped extends Error {}
function stopped(error: unknown): never {
  if (error instanceof CannotStart || error instanceof DatabaseStopped) throw error;
  const { meta, code, errorCode } = error as {
    meta?: { code?: unknown };
    code?: unknown;
    errorCode?: unknown;
  };
  const known = [meta?.code, code, errorCode].find((c) => typeof c === "string" && /^\w+$/.test(c));
  if (!known) throw error;
  throw new DatabaseStopped(`PostgreSQL answered with the error ${known}`);
}

const NOTES = [
  `CREATE SCHEMA data_import`,
  `CREATE TABLE data_import.run (
     only_one boolean PRIMARY KEY DEFAULT true CHECK (only_one),
     identity text NOT NULL, status text NOT NULL,
     started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz)`,
  `CREATE TABLE data_import.source_id (
     old_id text COLLATE "C" NOT NULL, model text COLLATE "C" NOT NULL, PRIMARY KEY (old_id, model))`,
  `CREATE TABLE data_import.model (
     model text PRIMARY KEY, rows_read int NOT NULL, rows_landed int NOT NULL,
     rows_refused int NOT NULL, checksum text NOT NULL, ms int NOT NULL)`,
  `CREATE TABLE data_import.refusal (
     model text NOT NULL, old_id text NOT NULL, item text NOT NULL DEFAULT '',
     company_old_id text, reason text NOT NULL, column_name text, points_to text, index_name text,
     PRIMARY KEY (model, old_id, item))`,
  `CREATE TABLE data_import.kept (
     model text NOT NULL, old_id text NOT NULL, column_name text NOT NULL, kind text NOT NULL,
     target text, target_old_id text, PRIMARY KEY (model, old_id, column_name))`,
];

/**
 * Inserts a batch. When PostgreSQL refuses it, inserts its rows one by one and answers with those it
 * refuses and why: the code, and the name of the constraint and the column. Never the message, which
 * repeats values. Any error of another kind ends the import.
 */
const IMPORT_ROWS = `
  CREATE FUNCTION pg_temp.import_rows(statement text, batch json)
  RETURNS TABLE (n int, code text, guard text, field text) LANGUAGE plpgsql AS $body$
  DECLARE line record;
  BEGIN
    BEGIN
      EXECUTE statement USING batch;
      RETURN;
    EXCEPTION WHEN integrity_constraint_violation OR program_limit_exceeded OR data_exception THEN NULL;
    END;
    FOR line IN SELECT * FROM json_array_elements(batch) WITH ORDINALITY AS e(item, place) LOOP
      BEGIN
        EXECUTE statement USING json_build_array(line.item);
      EXCEPTION WHEN integrity_constraint_violation OR program_limit_exceeded OR data_exception THEN
        GET STACKED DIAGNOSTICS code = RETURNED_SQLSTATE, guard = CONSTRAINT_NAME, field = COLUMN_NAME;
        n := line.place - 1;
        RETURN NEXT;
      END;
    END LOOP;
  END $body$`;

const REASONS: Readonly<Record<string, Reason>> = {
  "23505": "duplicate",
  "23P01": "duplicate-period",
  "23503": "missing-parent",
  "23502": "required-missing",
  "23514": "check-failed",
  "54000": "too-long",
  "22021": "nul-character",
  "22P05": "nul-character",
};
export interface DatabaseRefusal {
  /** Place in the batch, from 0. */
  n: number;
  reason: Reason;
  guard?: string;
  field?: string;
}

/** The migrations' own constraint names, as PostgreSQL stores them. */
function constraintsOf(): string[] {
  const folder = path.join(API, "prisma", "migrations-postgres");
  return fs
    .readdirSync(folder)
    .filter((f) => f.endsWith(".sql"))
    .flatMap((f) => {
      const sql = fs.readFileSync(path.join(folder, f), "utf8").replace(/--.*$/gm, "");
      return [...sql.matchAll(/ADD CONSTRAINT "(\w+)"/g)].map((m) => m[1].slice(0, 63));
    });
}

function newClient(url: string): Client {
  let made: { PrismaClient: new (options: object) => Client };
  try {
    // require, as src/lib/prisma.ts does: import() of this folder does not resolve everywhere.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    made = require(path.join(API, "node_modules", ".prisma", "client-postgres"));
  } catch {
    throw new CannotStart(
      "the PostgreSQL client is not there; run: npx prisma generate --schema prisma/schema.postgres.prisma",
    );
  }
  return new made.PrismaClient({ datasources: { db: { url } }, log: [] });
}

export class Target {
  private constructor(private readonly client: Client) {}

  /** `name` is the database's name as the person running this typed it, beside the address. */
  static async open(url: string | undefined, name: string | undefined): Promise<Target> {
    if (!url) throw new CannotStart("IMPORT_TARGET_POSTGRES_URL is not set");
    if (!name) throw new CannotStart("name the target database with --target=NAME");
    let address: URL;
    try {
      address = new URL(url);
    } catch {
      throw new CannotStart("the target address is not a valid address");
    }
    if (!/^postgres(ql)?:$/.test(address.protocol))
      throw new CannotStart("the target address is not a PostgreSQL address");
    if (decodeURIComponent(address.pathname.slice(1)) !== name)
      throw new CannotStart("--target is not the database that the target address names");
    if ((address.searchParams.get("schema") ?? "public") !== "public")
      throw new CannotStart("the target address names a schema; the import fills public only");
    // One connection: the lock and the temporary function belong to it.
    address.searchParams.set("connection_limit", "1");
    address.searchParams.set("pool_timeout", "0");
    const client = newClient(address.href);
    const target = new Target(client);
    try {
      const [{ locked }] = await target.query<{ locked: boolean }>(
        `SELECT pg_try_advisory_lock(${LOCK}) AS locked`,
      );
      if (!locked) throw new CannotStart("another import is writing to this database");
      await client.$executeRawUnsafe(IMPORT_ROWS);
    } catch (error) {
      await target.close();
      if (error instanceof CannotStart) throw error;
      throw new CannotStart("the target database could not be reached or used");
    }
    return target;
  }
  close = () => this.client.$disconnect();

  async query<T>(sql: string, ...values: unknown[]): Promise<T[]> {
    return this.client.$queryRawUnsafe<T[]>(sql, ...values).catch(stopped);
  }
  async transaction<T>(work: (tx: Sql) => Promise<T>): Promise<T> {
    return this.client.$transaction(work, { timeout: LONGEST_MS, maxWait: 60_000 }).catch(stopped);
  }

  /** Every table, index and constraint of the migrations must be there and in force. */
  async checkGuards(postgres: PrismaSchema, ddl: Ddl): Promise<void> {
    const names = async (sql: string) =>
      new Set((await this.query<{ name: string }>(sql)).map((r) => r.name));
    const columns = await names(
      `SELECT table_name || '.' || column_name AS name FROM information_schema.columns WHERE table_schema = 'public'`,
    );
    const indexes = await names(
      `SELECT c.relname AS name FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
        WHERE c.relnamespace = 'public'::regnamespace AND i.indisvalid`,
    );
    const constraints = await names(
      `SELECT conname AS name FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND convalidated`,
    );
    const missing = [
      ...[...postgres.models.values()].flatMap((m) =>
        m.fields
          .filter((f) => !postgres.models.has(f.type))
          .map((f) => `${m.collection}.${/@map\("(\w+)"\)/.exec(f.attributes)?.[1] ?? f.name}`)
          .filter((name) => !columns.has(name)),
      ),
      ...ddl.indexes.map((i) => i.name.slice(0, 63)).filter((name) => !indexes.has(name)),
      ...constraintsOf().filter((name) => !constraints.has(name)),
    ];
    if (missing.length)
      throw new CannotStart(
        `the target lacks ${missing.length} columns, indexes or constraints of the migrations, such as ${missing[0]}`,
      );
    const [{ off }] = await this.query<{ off: number }>(
      `SELECT count(*)::int AS off FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
        WHERE c.relnamespace = 'public'::regnamespace AND t.tgenabled <> 'O'`,
    );
    const [{ role }] = await this.query<{ role: string }>(
      `SELECT current_setting('session_replication_role') AS role`,
    );
    if (off || role !== "origin")
      throw new CannotStart("the target's foreign keys are switched off");
  }

  /** "new": nothing is there yet. Anything that is not this import's own earlier work is refused. */
  async begin(
    identity: string,
    tables: readonly string[],
  ): Promise<"new" | "loading" | "finished"> {
    const [{ notes }] = await this.query<{ notes: boolean }>(
      `SELECT to_regclass('data_import.run') IS NOT NULL AS notes`,
    );
    if (notes) {
      const [run] = await this.query<{ identity: string; status: string }>(
        `SELECT identity, status FROM data_import.run`,
      );
      if (run?.identity !== identity)
        throw new CannotStart(
          "the target holds an import of another copy, or made with other rules or another version; start from an empty database",
        );
      return run.status as "loading" | "finished";
    }
    for (const table of tables) {
      const [{ used }] = await this.query<{ used: boolean }>(
        `SELECT EXISTS (SELECT 1 FROM "${table}") AS used`,
      );
      if (used)
        throw new CannotStart(`the target database is not empty: ${table} holds rows already`);
    }
    await this.transaction(async (tx) => {
      for (const statement of NOTES) await tx.$executeRawUnsafe(statement);
      await tx.$executeRawUnsafe(
        `INSERT INTO data_import.run (identity, status) VALUES ($1, 'loading')`,
        identity,
      );
    });
    return "new";
  }

  async fingerprint(table: string, on?: Sql): Promise<Fingerprint> {
    const sql = fingerprintSql(table);
    const [row] = on
      ? await on.$queryRawUnsafe<Fingerprint[]>(sql)
      : await this.query<Fingerprint>(sql);
    return row;
  }
}

/** Inserts rows whose keys are `columns`; answers with those PostgreSQL refused. */
export async function insertRows(
  tx: Sql,
  table: string,
  columns: readonly string[],
  rows: readonly Record<string, unknown>[],
): Promise<DatabaseRefusal[]> {
  if (!rows.length) return [];
  const list = columns.map((c) => `"${c}"`).join(", ");
  const statement = `INSERT INTO "${table}" (${list}) SELECT ${list} FROM json_populate_recordset(NULL::"${table}", $1)`;
  const refused = await tx.$queryRawUnsafe<
    { n: number; code: string; guard: string; field: string }[]
  >(`SELECT * FROM pg_temp.import_rows($1, $2::text::json)`, statement, JSON.stringify(rows));
  return refused.map(({ n, code, guard, field }) => {
    const reason = REASONS[code];
    if (!reason)
      throw new DatabaseStopped(`PostgreSQL refused a row of ${table} with the code ${code}`);
    return { n, reason, guard: guard || undefined, field: field || undefined };
  });
}

/** Adds lines to one of the import's own tables. */
async function note(tx: Sql, table: string, rows: readonly object[]): Promise<void> {
  if (rows.length)
    await tx.$executeRawUnsafe(
      `INSERT INTO data_import.${table} SELECT * FROM json_populate_recordset(NULL::data_import.${table}, $1::text::json)`,
      JSON.stringify(rows),
    );
}
export const noteIds = (tx: Sql, model: string, ids: readonly string[]) =>
  note(
    tx,
    "source_id",
    ids.map((old_id) => ({ old_id, model })),
  );
export const noteRefusals = (tx: Sql, list: readonly Refusal[]) =>
  note(
    tx,
    "refusal",
    list.map((r) => ({
      model: r.model,
      old_id: r.oldId,
      item: r.item ?? "",
      company_old_id: r.companyOldId,
      reason: r.reason,
      column_name: r.column,
      points_to: r.pointsTo,
      index_name: r.index,
    })),
  );
export const noteKept = (tx: Sql, list: readonly Kept[]) =>
  note(
    tx,
    "kept",
    list.map((k) => ({
      model: k.model,
      old_id: k.oldId,
      column_name: k.column,
      kind: k.kind,
      target: k.target,
      target_old_id: k.targetOldId,
    })),
  );

export async function refusals(target: Target): Promise<Refusal[]> {
  return target.query<Refusal>(
    `SELECT model, old_id AS "oldId", NULLIF(item, '') AS item, company_old_id AS "companyOldId", reason,
            column_name AS "column", points_to AS "pointsTo", index_name AS "index"
       FROM data_import.refusal ORDER BY model COLLATE "C", old_id COLLATE "C", item COLLATE "C"`,
  );
}
export async function keptRows(target: Target): Promise<Kept[]> {
  return target.query<Kept>(
    `SELECT model, old_id AS "oldId", column_name AS "column", kind, target, target_old_id AS "targetOldId"
       FROM data_import.kept ORDER BY model COLLATE "C", old_id COLLATE "C", column_name COLLATE "C"`,
  );
}
