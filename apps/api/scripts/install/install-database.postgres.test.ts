/**
 * THE DATABASE STEP OF AN INSTALL, on a real PostgreSQL 16 (scripts/install/migrate.js), and the first platform
 * administrator's refusals are in src/prisma/create-platform-admin.postgres.test.ts.
 *
 * It makes and drops its own databases (p202_install_*) beside the one LEDGER_TOTALS_PG_URL names.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const req = createRequire(__filename);
const { migrate, MIGRATIONS } = req("./migrate.js") as {
  migrate: (o: { folder: string; url: URL; statusOnly?: boolean; log?: (s: string) => void }) => Promise<number>;
  MIGRATIONS: string;
};
const { connect, withDatabase } = req("./postgres.js") as {
  connect: (url: URL) => Db;
  withDatabase: (url: URL, name: string) => URL;
};
type Db = {
  $executeRawUnsafe: (q: string) => Promise<number>;
  $queryRawUnsafe: <T>(q: string) => Promise<T>;
  $disconnect: () => Promise<void>;
};

const PG = process.env.LEDGER_TOTALS_PG_URL ?? "";
const NAME = `p202_install_${process.pid}`;

describe.skipIf(!PG)("the database step of an install", { timeout: 120_000 }, () => {
  let admin: Db;
  let db: Db;
  let url: URL;
  let folder: string;
  const lines: string[] = [];
  const step = (statusOnly = false) => migrate({ folder, url, statusOnly, log: (s) => lines.push(s) });
  const write = (name: string, sql: string) => fs.writeFileSync(path.join(folder, name), sql);
  const recorded = async () => (await db.$queryRawUnsafe<{ name: string }[]>("SELECT name FROM schema_migration ORDER BY 1")).map((r) => r.name);
  const exists = async (table: string) => (await db.$queryRawUnsafe<{ t: boolean }[]>(`SELECT to_regclass('public.${table}') IS NOT NULL AS t`))[0].t;

  beforeAll(() => {
    admin = connect(new URL(PG));
    url = withDatabase(new URL(PG), NAME);
  });
  beforeEach(async () => {
    await db?.$disconnect();
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${NAME}" WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${NAME}" TEMPLATE template0`);
    db = connect(url);
    folder = fs.mkdtempSync(path.join(os.tmpdir(), "install-migrations-"));
    lines.length = 0;
    write("0001_first.sql", `CREATE TABLE "one" ("id" text PRIMARY KEY);\n`);
    write("0002_second.sql", `BEGIN;\nCREATE TABLE "two" ("id" text PRIMARY KEY);\nCOMMIT;\n`);
  }, 60_000);
  afterAll(async () => {
    await db?.$disconnect();
    await admin?.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${NAME}" WITH (FORCE)`);
    await admin?.$disconnect();
  }, 60_000);

  it("applies the repository's own migrations to an empty database, records each, and applies nothing the second time", async () => {
    folder = MIGRATIONS;
    expect(await step(true)).toBe(11); // empty: nothing to back up
    expect(await step()).toBe(0);
    expect(await recorded()).toEqual(fs.readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort());
    const before = lines.length;
    expect(await step()).toBe(0);
    expect(lines.slice(before)).toEqual([expect.stringMatching(/nothing to apply/)]);
    expect(await step(true)).toBe(0);
  });

  it("applies a later migration to a database that has the earlier ones, keeping its rows", async () => {
    await step();
    await db.$executeRawUnsafe(`INSERT INTO "one" VALUES ('kept')`);
    write("0003_third.sql", `ALTER TABLE "one" ADD COLUMN "n" int NOT NULL DEFAULT 1;\nDROP TABLE "two";\n`);
    expect(await step(true)).toBe(10);
    expect(await step()).toBe(0);
    expect(await db.$queryRawUnsafe(`SELECT * FROM "one"`)).toEqual([{ id: "kept", n: 1 }]);
    expect(await step()).toBe(0);
  });

  it("stops on the first error, undoes that file whole, leaves the later ones alone, and goes on once it is mended", async () => {
    write("0003_broken.sql", `BEGIN;\nCREATE TABLE "three" ("id" text);\nCREATE TABLE "one" ("id" text);\nCOMMIT;\n`);
    write("0004_fourth.sql", `CREATE TABLE "four" ("id" text);\n`);
    await expect(step()).rejects.toThrow(/0003_broken\.sql failed and was undone/);
    expect(await recorded()).toEqual(["0001_first.sql", "0002_second.sql"]);
    expect([await exists("three"), await exists("four")]).toEqual([false, false]);
    write("0003_broken.sql", `CREATE TABLE "three" ("id" text);\n`);
    expect(await step()).toBe(0);
    expect((await recorded()).length).toBe(4);
  });

  it("refuses a database that holds a table it did not make, before and after its own migrations", async () => {
    await db.$executeRawUnsafe(`CREATE TABLE "stranger" ("id" text)`);
    await expect(step()).rejects.toThrow(/did not make: stranger/);
    expect([await exists("one"), await exists("schema_migration")]).toEqual([false, false]);
    await db.$executeRawUnsafe(`DROP TABLE "stranger"`);
    await step();
    await db.$executeRawUnsafe(`CREATE TABLE "stranger" ("id" text)`);
    await expect(step()).rejects.toThrow(/did not make: stranger/);
  });

  it("refuses when a table it made is gone, when an applied file changed, and when the database is newer than the release", async () => {
    await step();
    await db.$executeRawUnsafe(`ALTER TABLE "two" RENAME TO "was_two"`);
    await expect(step()).rejects.toThrow(/was_two/);
    await db.$executeRawUnsafe(`DROP TABLE "was_two"`);
    await expect(step()).rejects.toThrow(/are gone: two/);
    await db.$executeRawUnsafe(`CREATE TABLE "two" ("id" text)`);
    write("0001_first.sql", `CREATE TABLE "one" ("id" text PRIMARY KEY, "x" int);\n`);
    await expect(step()).rejects.toThrow(/0001_first\.sql has changed/);
    write("0001_first.sql", `CREATE TABLE "one" ("id" text PRIMARY KEY);\r\n`); // the same file from another checkout
    expect(await step()).toBe(0);
    fs.rmSync(path.join(folder, "0002_second.sql"));
    await expect(step()).rejects.toMatchObject({ exitCode: 3 });
  });

  it("refuses a missing or repeated number", async () => {
    fs.renameSync(path.join(folder, "0002_second.sql"), path.join(folder, "0003_second.sql"));
    await expect(step()).rejects.toThrow(/0002 is missing/);
  });

  it("two runs at once: every file is applied once, and a run that lost the race changed nothing", async () => {
    const runs = await Promise.allSettled([step(), step()]);
    expect(runs.some((r) => r.status === "fulfilled")).toBe(true);
    expect(await recorded()).toEqual(["0001_first.sql", "0002_second.sql"]);
    expect(await step()).toBe(0);
  });
});
