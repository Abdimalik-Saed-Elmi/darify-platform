/**
 * #190 (found by #159): THE SUPPLIER-UTILITY RE-POST HAPPENS ON POSTGRESQL.
 *
 * On PostgreSQL BooksRepostGuard carries ADR-054's REQUIRED company_id (and 0002's CHECK that it equals the
 * row's own id). `ensureBooksRepostGuard` created the row without it, so every create was a validation error -
 * and `repostSupplierUtilities` CATCHES that error, logs it and returns "nothing re-posted, still due". The
 * re-post was skipped on every catch-up, silently: no posting-failure row, no exception, a zero result that
 * looks like "nothing to do". The golden master's PostgreSQL arm found it (its first run logged it).
 *
 * Here the real service runs through the process's REAL client (src/lib/prisma.ts with SUKAAN_DB=postgres, the
 * translation shim and the ADR-018 omit included) against the real tables of migrations-postgres/0001 plus the
 * guard's CHECK from 0002, for a Company whose re-post is due and which has no Utility Provider. The re-post must
 * actually RUN: the guard row exists with its Company, and the "done" mark is stamped (utility_supplier_version
 * moves to the current version). Skipped, neither happens - which is what this asserted before the fix.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database the test may write a schema into (CI's gate job
 * sets it; scripts/suite-shards.js registers this file in POSTGRES_SUITES, so a skip fails the gate unless the
 * run declares --no-postgres with the URL unset). The test makes and drops its OWN schema
 * (`p3_190_repost_<pid>`): every table and type of 0001 without its foreign keys, and the one CHECK from 0002.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const URL_ = process.env.LEDGER_TOTALS_PG_URL ?? "";
const API = path.resolve(__dirname, "..", "..", "..");
const SCHEMA = `p3_190_repost_${process.pid}`;
const C = "company-190";

type Raw = {
  $executeRawUnsafe: (q: string, ...v: unknown[]) => Promise<number>;
  $queryRawUnsafe: <T>(q: string, ...v: unknown[]) => Promise<T>;
  $disconnect: () => Promise<void>;
};

const MIGRATIONS = path.join(API, "prisma", "migrations-postgres");
const read = (f: string) => fs.readFileSync(path.join(MIGRATIONS, f), "utf8");

/** Every CREATE TYPE / CREATE TABLE / CREATE INDEX of 0001 (no foreign keys), and 0002's guard CHECK. */
function ddl(): string[] {
  const m1 = read("0001_prisma_baseline.sql").replace(/\r\n/g, "\n");
  const statements = m1
    .split(/;\n/)
    .map((s) => s.replace(/^(\s*--[^\n]*\n)+/g, "").trim())
    .filter((s) => /^CREATE (TYPE|TABLE|UNIQUE INDEX|INDEX)\b/.test(s));
  const check = /ALTER TABLE "books_repost_guards" ADD CONSTRAINT "books_repost_guards_id_is_its_company"[^;]*;/.exec(
    read("0002_raw_ddl_prisma_cannot_express.sql"),
  );
  if (!check) throw new Error("0002's books_repost_guards_id_is_its_company CHECK was not found");
  if (!statements.some((s) => s.startsWith('CREATE TABLE "books_repost_guards"'))) throw new Error("0001 has no books_repost_guards table");
  return [...statements, check[0]];
}

let raw: Raw;
let repost: typeof import("../financial/supplier-utility-repost.service").repostSupplierUtilities;
let db: unknown;

describe.skipIf(!URL_)("#190 the supplier-utility re-post on a real PostgreSQL", () => {
  beforeAll(async () => {
    const pg = createRequire(__filename)(path.join(API, "node_modules", ".prisma", "client-postgres")) as { PrismaClient: new (o: unknown) => Raw };
    const sep = URL_.includes("?") ? "&" : "?";
    const scoped = `${URL_}${sep}schema=${SCHEMA}`;
    const adminDb = new pg.PrismaClient({ datasources: { db: { url: URL_ } } });
    await adminDb.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
    await adminDb.$executeRawUnsafe(`CREATE SCHEMA "${SCHEMA}"`);
    await adminDb.$disconnect();
    raw = new pg.PrismaClient({ datasources: { db: { url: scoped } } });
    for (const statement of ddl()) await raw.$executeRawUnsafe(statement);
    // A Company whose re-post is DUE: a Books Start Date, and a version below the current one.
    await raw.$executeRawUnsafe(
      `INSERT INTO books_settings (id, company_id, books_start_date, utility_supplier_version, updated_at) VALUES ('bs-190', $1, $2, 0, now())`,
      C,
      new Date("2025-01-01T00:00:00.000Z"),
    );

    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.stubEnv("DATABASE_URL_POSTGRES", scoped);
    vi.resetModules();
    (await import("@/routes/books-module-ports")).registerBooksModulePorts();
    repost = (await import("../financial/supplier-utility-repost.service")).repostSupplierUtilities;
    db = (await import("@/lib/prisma")).default;
  }, 120_000);

  afterAll(async () => {
    if (db) await (db as { $disconnect: () => Promise<void> }).$disconnect();
    if (raw) {
      await raw.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
      await raw.$disconnect();
    }
    vi.unstubAllEnvs();
  });

  it("makes the guard with its Company and stamps the re-post done, instead of skipping it", async () => {
    const before = await raw.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM books_repost_guards`);
    expect(before[0].n).toBe(0);

    const result = await repost(C, { db: db as never });
    expect(result).toEqual({ invoices: 0, payments: 0, failed: 0, contended: 0 });

    const guards = await raw.$queryRawUnsafe<Array<{ id: string; company_id: string }>>(`SELECT id, company_id FROM books_repost_guards`);
    expect(guards).toEqual([{ id: C, company_id: C }]);
    const settings = await raw.$queryRawUnsafe<Array<{ v: number }>>(`SELECT utility_supplier_version AS v FROM books_settings WHERE id = 'bs-190'`);
    const { UTILITY_SUPPLIER_VERSION } = await import("./supplier-utility-version");
    expect(settings[0].v).toBe(UTILITY_SUPPLIER_VERSION);
  });
});
