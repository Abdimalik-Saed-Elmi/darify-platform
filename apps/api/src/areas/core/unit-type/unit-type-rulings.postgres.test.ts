/**
 * #146 (THE OWNER'S UNIT-TYPE RULINGS OF 7 DEC; RUN.md backlog rows 14-16) ON A REAL POSTGRESQL, with real rows.
 *
 * The in-process handover test runs on FakePrisma, which models MongoDB's indexes and fakes a transaction. Plan 01
 * section 2 item 5: a FakePrisma test does not count for a 2xx that writes money. So the application services and
 * the infrastructure behind POST, POST bulk, PUT and DELETE /unit-types run here through the process's REAL client
 * (src/lib/prisma.ts with SUKAAN_DB=postgres - the translation shim and the ADR-018 omit included) against real
 * tables:
 *   1. ROW 16 - one transaction per write and its audit row. The audit write is made to fail INSIDE PostgreSQL (a
 *      CHECK on audit_log planted in this test's own schema refuses any description naming "Doomed"). Create, edit
 *      and delete then leave no row and no changed rate; a batch lists that item once, as failed, and keeps the rest.
 *   2. ROW 14 - a type live Units use is refused (409, their number), counted per Company, deleted Units not counted.
 *   3. ROW 15 - a deleted type's name is reusable in a batch, as in a single create: PostgreSQL's unit_type index
 *      covers live rows only (migrations-postgres/0002, unit_type_company_id_name_live_key), and the batch now reads
 *      live names only. A sub-cent rate is refused by the service and nothing is written.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database the test may write a schema into: CI's gate job sets
 * it (its PostgreSQL 16 service, database ledger_totals_ci) and scripts/suite-shards.js registers this file with that
 * variable in POSTGRES_SUITES, so a skip fails the gate unless the run declares --no-postgres with the URL unset. The
 * variable is ticket 94's: reused, so CI runs this without a workflow change (tooling frozen, 6 Dec). The test makes
 * and drops its OWN schema (`p3_146_unit_types_<pid>`), holding only unit_type, unit and audit_log cut from
 * migrations-postgres/0001 (no foreign keys), the live-name index from 0002 and the folded columns from 0004.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { BulkCreateUnitTypes, CreateUnitType } from "./application/create-unit-types";
import type { DeleteUnitType, UpdateUnitType } from "./application/edit-unit-types";
import type { UnitTypeActor } from "./application/unit-type-access";

const URL_ = process.env.LEDGER_TOTALS_PG_URL ?? "";
const API = path.resolve(__dirname, "..", "..", "..", "..");
const SCHEMA = `p3_146_unit_types_${process.pid}`;
const C = "company-146";
const C2 = "company-146-other";

type Raw = {
  $executeRawUnsafe: (q: string, ...v: unknown[]) => Promise<number>;
  $queryRawUnsafe: <T>(q: string, ...v: unknown[]) => Promise<T>;
  $disconnect: () => Promise<void>;
};

const MIGRATIONS = path.join(API, "prisma", "migrations-postgres");
const read = (f: string) => fs.readFileSync(path.join(MIGRATIONS, f), "utf8");
/** Exactly the DDL these tables need, cut from the committed migrations - one statement each. */
function ddl(): string[] {
  const m1 = read("0001_prisma_baseline.sql");
  const m2 = read("0002_raw_ddl_prisma_cannot_express.sql");
  const m4 = read("0004_text_search_folded_companions.sql");
  const table = (t: string) => {
    const m = new RegExp(`CREATE TABLE "${t}" \\([\\s\\S]*?\\n\\);`).exec(m1);
    if (!m) throw new Error(`${t}'s CREATE TABLE was not found in 0001`);
    return m[0];
  };
  const fold = /CREATE OR REPLACE FUNCTION sukaan_case_fold[^\n]*\$fold\$;/.exec(m4);
  const liveName = /CREATE UNIQUE INDEX "unit_type_company_id_name_live_key"[^\n]*;/.exec(m2);
  if (!fold || !liveName) throw new Error("sukaan_case_fold (0004) or unit_type_company_id_name_live_key (0002) was not found");
  const folded = ["unit_type", "unit", "audit_log"].map((t) => {
    const m = new RegExp(`ALTER TABLE "${t}" ADD COLUMN "[a-z_]+_folded"[^\\n]*;`).exec(m4);
    if (!m) throw new Error(`${t}'s folded column was not found in 0004`);
    return m[0];
  });
  const tables = [table("unit_type"), table("unit"), table("audit_log")];
  // Every enum type those tables name ("UnitStatus", ...), with its CREATE TYPE cut from 0001 as well.
  const enums = [...new Set(tables.flatMap((t) => [...t.matchAll(/\s"([A-Z][A-Za-z]+)"(?:\[\])?\s/g)].map((m) => m[1])))].map((name) => {
    const m = new RegExp(`CREATE TYPE "${name}" AS ENUM \\([^;]*\\);`).exec(m1);
    if (!m) throw new Error(`the enum ${name} a table names was not found in 0001`);
    return m[0];
  });
  return [fold[0], ...enums, ...tables, liveName[0], ...folded];
}

let raw: Raw;
let svc: { create: CreateUnitType; bulk: BulkCreateUnitTypes; update: UpdateUnitType; remove: DeleteUnitType };
const admin: UnitTypeActor = { userId: "u-146", role: "ADMIN", companyId: C, name: "Ayan", email: "admin@x.test" };

const typeRow = async (id: string, name: string, rate: number | null, extra: { isDeleted?: boolean; companyId?: string } = {}) =>
  raw.$executeRawUnsafe(
    `INSERT INTO unit_type (id, name, service_charge_rate, is_active, is_deleted, updated_at, company_id) VALUES ($1, $2, $3, $4, $5, now(), $6)`,
    id, name, rate, !extra.isDeleted, extra.isDeleted ?? false, extra.companyId ?? C,
  );
const unitRow = async (id: string, unitTypeId: string, extra: { isDeleted?: boolean; companyId?: string } = {}) => {
  // Every NOT NULL column without a default, from the CREATE TABLE this test made: given a value of its type.
  const cols = await raw.$queryRawUnsafe<Array<{ column_name: string; data_type: string; udt_name: string }>>(
    `SELECT column_name, data_type, udt_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'unit' AND is_nullable = 'NO' AND column_default IS NULL AND is_generated = 'NEVER'`,
    SCHEMA,
  );
  const given: Record<string, unknown> = { id, company_id: extra.companyId ?? C, unit_type_id: unitTypeId, is_deleted: extra.isDeleted ?? false, unit_number: id };
  const values: Record<string, unknown> = {};
  const casts: Record<string, string> = {};
  for (const c of cols) {
    if (c.data_type === "USER-DEFINED") {
      // An enum column with no default: its first label, cast to its own type.
      const [first] = await raw.$queryRawUnsafe<Array<{ l: string }>>(`SELECT e.enumlabel AS l FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = $1 ORDER BY e.enumsortorder LIMIT 1`, c.udt_name);
      values[c.column_name] = first.l;
      casts[c.column_name] = `::"${c.udt_name}"`;
    } else values[c.column_name] = c.column_name in given ? given[c.column_name] : filler(c.data_type);
  }
  for (const [k, v] of Object.entries(given)) values[k] = v;
  const names = Object.keys(values);
  await raw.$executeRawUnsafe(`INSERT INTO unit (${names.map((n) => `"${n}"`).join(", ")}) VALUES (${names.map((n, i) => `$${i + 1}${casts[n] ?? ""}`).join(", ")})`, ...Object.values(values));
};
function filler(type: string): unknown {
  if (type.startsWith("timestamp")) return new Date("2026-12-01T00:00:00.000Z");
  if (type === "boolean") return false;
  if (type === "integer" || type === "double precision" || type === "bigint") return 0;
  if (type === "jsonb" || type === "json") return {};
  if (type === "ARRAY") return [];
  return "x";
}
const rate = async (id: string) => (await raw.$queryRawUnsafe<Array<{ r: number | null; d: boolean }>>(`SELECT service_charge_rate AS r, is_deleted AS d FROM unit_type WHERE id = $1`, id))[0];
const named = async (name: string) => raw.$queryRawUnsafe<Array<{ id: string; is_deleted: boolean; service_charge_rate: number | null }>>(`SELECT id, is_deleted, service_charge_rate FROM unit_type WHERE company_id = $1 AND name = $2 ORDER BY is_deleted DESC`, C, name);
const audits = async () => raw.$queryRawUnsafe<Array<{ action: string; description: string }>>(`SELECT action, description FROM audit_log ORDER BY "timestamp", description`);

describe.skipIf(!URL_)("#146 the unit-type rulings on a real PostgreSQL", () => {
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
    // THE PLANT FOR ROW 16, inside PostgreSQL: the audit write of anything named "Doomed" fails.
    await raw.$executeRawUnsafe(`ALTER TABLE audit_log ADD CONSTRAINT p3_146_doomed_audit CHECK (description NOT LIKE '%Doomed%')`);

    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.stubEnv("DATABASE_URL_POSTGRES", scoped);
    vi.resetModules();
    const { CreateUnitType, BulkCreateUnitTypes } = await import("./application/create-unit-types");
    const { UpdateUnitType, DeleteUnitType } = await import("./application/edit-unit-types");
    const { PrismaUnitTypeRepository } = await import("./infrastructure/prisma-unit-type.repository");
    const { PrismaUnitTypeTransactions } = await import("./infrastructure/prisma-unit-type-transactions");
    const repo = new PrismaUnitTypeRepository();
    const tx = new PrismaUnitTypeTransactions();
    const writable = { readOnlyReason: async () => null };
    svc = { create: new CreateUnitType(repo, tx, writable), bulk: new BulkCreateUnitTypes(repo, tx, writable), update: new UpdateUnitType(tx, writable), remove: new DeleteUnitType(tx, writable) };

    await typeRow("t-used", "2+1", 20);
    await typeRow("t-old", "Old Type", 9, { isDeleted: true });
    await typeRow("t-free", "Free", 5);
    await typeRow("t-gone-units", "Gone Units", 7);
    await typeRow("t-doomed-rate", "Doomed Rate", 20);
    await typeRow("t-doomed-delete", "Doomed Delete", 11);
    await unitRow("u-1", "t-used");
    await unitRow("u-2", "t-used", { isDeleted: true });
    await unitRow("u-3", "t-gone-units", { isDeleted: true });
    await unitRow("u-other", "t-free", { companyId: C2 });
  }, 120_000);

  afterAll(async () => {
    if (!raw) return;
    const prisma = (await import("@/lib/prisma")).default as unknown as { $disconnect: () => Promise<void> };
    await prisma.$disconnect();
    await raw.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
    await raw.$disconnect();
    vi.unstubAllEnvs();
  });

  it("row 16, create: the audit write fails inside PostgreSQL, and the row is rolled back with it", async () => {
    await expect(svc.create.execute({ actor: admin, companyId: C, fields: { name: "Doomed Create", serviceChargeRate: 33 } })).rejects.toThrow(/check constraint/i);
    expect(await named("Doomed Create")).toEqual([]);
    const ok = await svc.create.execute({ actor: admin, companyId: C, fields: { name: "Studio", serviceChargeRate: 12.5 } });
    expect(await named("Studio")).toEqual([{ id: ok.id, is_deleted: false, service_charge_rate: 12.5 }]);
    expect((await audits()).filter((a) => a.description.includes("Studio"))).toEqual([{ action: "CREATE", description: "Created unit type Studio" }]);
  });

  it("row 16, edit: the audit write fails, and the rate is unchanged", async () => {
    await expect(svc.update.execute({ actor: admin, companyId: C, unitTypeId: "t-doomed-rate", patch: { serviceChargeRate: 66 } })).rejects.toThrow(/check constraint/i);
    expect(await rate("t-doomed-rate")).toEqual({ r: 20, d: false });
  });

  it("row 16, delete: the audit write fails, and the type is still live", async () => {
    await expect(svc.remove.execute({ actor: admin, companyId: C, unitTypeId: "t-doomed-delete" })).rejects.toThrow(/check constraint/i);
    expect(await rate("t-doomed-delete")).toEqual({ r: 11, d: false });
  });

  it("row 16, a batch: one transaction per item - the doomed item is listed once, as failed, with no row; the others stand with their audit rows", async () => {
    const r = await svc.bulk.execute({ actor: admin, companyId: C, items: [{ name: "Fine", serviceChargeRate: 3 }, { name: "Doomed Bulk", serviceChargeRate: 7 }, { name: "After" }] });
    expect(r.created.map((t) => t.name)).toEqual(["Fine", "After"]);
    expect(r.errors.map(({ index, name, error }) => ({ index, name, error }))).toEqual([{ index: 1, name: "Doomed Bulk", error: "Failed to create this unit type" }]);
    expect(await named("Doomed Bulk")).toEqual([]);
    expect((await audits()).filter((a) => /Fine|After|Doomed/.test(a.description)).map((a) => a.description).sort()).toEqual(["Created unit type After", "Created unit type Fine"]);
  });

  it("row 14: a type a live Unit uses is refused 409 with their number; deleted Units and another Company's do not count", async () => {
    await expect(svc.remove.execute({ actor: admin, companyId: C, unitTypeId: "t-used" })).rejects.toMatchObject({ code: "IN_USE", statusCode: 409, liveUnits: 1 });
    expect(await rate("t-used")).toEqual({ r: 20, d: false });
    await svc.remove.execute({ actor: admin, companyId: C, unitTypeId: "t-gone-units" });
    expect(await rate("t-gone-units")).toEqual({ r: 7, d: true });
    await svc.remove.execute({ actor: admin, companyId: C, unitTypeId: "t-free" });
    expect(await rate("t-free")).toEqual({ r: 5, d: true });
  });

  it("row 15: a deleted type's name is reusable in a batch, as in a single create; the deleted row keeps its rate", async () => {
    const r = await svc.bulk.execute({ actor: admin, companyId: C, items: [{ name: "Old Type", serviceChargeRate: 4.5 }] });
    expect(r.errors).toEqual([]);
    expect(r.created.map((t) => [t.name, t.serviceChargeRate])).toEqual([["Old Type", 4.5]]);
    expect((await named("Old Type")).map((t) => [t.id === "t-old", t.is_deleted, t.service_charge_rate])).toEqual([[true, true, 9], [false, false, 4.5]]);
    // A LIVE name is still taken, in a batch and alone.
    expect((await svc.bulk.execute({ actor: admin, companyId: C, items: [{ name: "Old Type" }] })).errors.map((e) => e.error)).toEqual(["A unit type with this name already exists for your company."]);
    await expect(svc.create.execute({ actor: admin, companyId: C, fields: { name: "Old Type" } })).rejects.toMatchObject({ code: "DUPLICATE_NAME", statusCode: 409 });
  });

  it("row 15: a sub-cent rate is refused by the service, and nothing is written", async () => {
    await expect(svc.create.execute({ actor: admin, companyId: C, fields: { name: "Sub Cent", serviceChargeRate: 12.345 } })).rejects.toMatchObject({ code: "BAD_RATE" });
    await expect(svc.update.execute({ actor: admin, companyId: C, unitTypeId: "t-used", patch: { serviceChargeRate: 19.995 } })).rejects.toMatchObject({ code: "BAD_RATE" });
    expect(await named("Sub Cent")).toEqual([]);
    expect(await rate("t-used")).toEqual({ r: 20, d: false });
  });

  it("#168 item 2: a rate above 999,999,999.99 is refused by the service and nothing is written; -0 is stored as 0, not -0", async () => {
    await expect(svc.create.execute({ actor: admin, companyId: C, fields: { name: "Huge", serviceChargeRate: 1e306 } })).rejects.toMatchObject({ code: "BAD_RATE", statusCode: 400 });
    await expect(svc.update.execute({ actor: admin, companyId: C, unitTypeId: "t-used", patch: { serviceChargeRate: 1000000000 } })).rejects.toMatchObject({ code: "BAD_RATE", statusCode: 400 });
    expect(await named("Huge")).toEqual([]);
    expect(await rate("t-used")).toEqual({ r: 20, d: false });
    const text = async (id: string) => (await raw.$queryRawUnsafe<Array<{ t: string }>>(`SELECT service_charge_rate::text AS t FROM unit_type WHERE id = $1`, id))[0].t;
    const z = await svc.create.execute({ actor: admin, companyId: C, fields: { name: "Minus Zero", serviceChargeRate: -0 } });
    expect(await text(z.id)).toBe("0");
    await svc.update.execute({ actor: admin, companyId: C, unitTypeId: "t-used", patch: { serviceChargeRate: -0 } });
    expect(await text("t-used")).toBe("0");
    const top = await svc.create.execute({ actor: admin, companyId: C, fields: { name: "At The Bound", serviceChargeRate: 999999999.99 } });
    expect(await text(top.id)).toBe("999999999.99");
  });
});
