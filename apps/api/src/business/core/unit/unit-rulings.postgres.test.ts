/**
 * #155 (THE OWNER'S UNIT-TYPE RULINGS OF 7 DEC EXTENDED TO THE UNIT; RUN.md backlog rows 15-16, on the recommendation
 * in #155) AND THE RACE THE #167 REVIEW FOUND, ON A REAL POSTGRESQL, with real rows.
 *
 * The in-process handover test runs on FakePrisma, which models MongoDB's indexes and fakes a transaction. Plan 01
 * section 2 item 5: a FakePrisma test does not count for a 2xx that writes money. So the application services and
 * the infrastructure behind POST .../units, PUT .../units/:unitId, POST /units/bulk-assign-type and DELETE
 * /unit-types/:unitTypeId run here through the process's REAL client (src/lib/prisma.ts with SUKAAN_DB=postgres - the
 * translation shim and the ADR-018 omit included) against real tables:
 *   1. THE 2xx #155 LISTS - a create and an edit that name a unitTypeId, and a bulk reassignment: the Unit, its pm
 *      RentalProfile (the rents and the override) and the audit row, read back from PostgreSQL.
 *   2. ROW 16 - the edit and the reassignment are one transaction with their audit row; and (#171, owner ruling
 *      13 Dec) so are a create, a bulk create and a delete. The audit write is made to fail INSIDE PostgreSQL (CHECKs
 *      on audit_log planted in this test's own schema refuse any description, or new_data, naming "Doomed"): the
 *      Unit, its RentalProfile and its type are left exactly as they were; no created Unit or RentalProfile is left;
 *      a deleted Unit is still live.
 *   3. ROW 15 - a rent or override finer than a cent is refused by the SERVICE (a caller with no route: the parser
 *      here passes anything through), and nothing is written.
 *   4. THE RACE - a unit-type delete counts the type's live Units and then marks it deleted; a Unit pointed at the
 *      type between the two would leave a live Unit on a deleted type that still charges its rate (the state ruling
 *      1 forbids). The delete now locks the type row FOR UPDATE before counting, and every unit path that points a
 *      Unit at a type locks it FOR SHARE and checks it again inside its own transaction. Each race is forced, not
 *      hoped for: a trigger planted in this schema holds one writer inside its transaction (pg_sleep) while the other
 *      starts, and the test waits until PostgreSQL reports the sleep (pg_stat_activity wait_event = 'PgSleep').
 *        writer first - the Unit is written and not committed; the delete must wait for it and refuse 409;
 *        delete first - the type is marked deleted and not committed; the writer must wait and be refused.
 *      Without either lock a race below ends with a live Unit on a deleted type and the test is red - proven by the
 *      plants recorded in docs/findings/P3-03-unit-rulings.
 *
 * The pm facts port is a stub with no occupancy include: occupancy is pm's (ADR-005) and is not what this proves, so
 * the schema needs no Lease tables. Runs only when LEDGER_TOTALS_PG_URL names a scratch database the test may write a
 * schema into: CI's gate job sets it, and scripts/suite-shards.js registers this file with that variable in
 * POSTGRES_SUITES, as unit-type-rulings.postgres.test.ts (#146). The test makes and drops its OWN schema
 * (`p3_155_units_<pid>`), holding only unit_type, unit, pm_rental_profiles, building, facility, audit_log and
 * ownership (the delete counts its live Ownerships) cut from
 * migrations-postgres/0001 (no foreign keys), the live-name index from 0002 and the folded columns from 0004.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { BulkCreateUnits, CreateUnit } from "./application/create-units";
import type { BulkAssignUnitType, DeleteUnit, UpdateUnit } from "./application/edit-units";
import type { UnitActor } from "./application/unit-access";
import type { UnitPmFacts } from "./application/unit-ports";
import type { DeleteUnitType } from "../unit-type/application/edit-unit-types";

const URL_ = process.env.LEDGER_TOTALS_PG_URL ?? "";
const API = path.resolve(__dirname, "..", "..", "..", "..");
const SCHEMA = `p3_155_units_${process.pid}`;
const C = "company-155";
const B = "building-155";

type Raw = {
  $executeRawUnsafe: (q: string, ...v: unknown[]) => Promise<number>;
  $queryRawUnsafe: <T>(q: string, ...v: unknown[]) => Promise<T>;
  $disconnect: () => Promise<void>;
};

const MIGRATIONS = path.join(API, "prisma", "migrations-postgres");
const read = (f: string) => fs.readFileSync(path.join(MIGRATIONS, f), "utf8");
const TABLES = ["unit_type", "unit", "pm_rental_profiles", "building", "facility", "audit_log", "ownership"];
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
  const profileUnit = /CREATE UNIQUE INDEX "pm_rental_profiles_unit_id_key"[^\n]*;/.exec(m1);
  if (!fold || !liveName || !profileUnit) throw new Error("sukaan_case_fold (0004), unit_type_company_id_name_live_key (0002) or pm_rental_profiles_unit_id_key (0001) was not found");
  const folded = TABLES.flatMap((t) => [...m4.matchAll(new RegExp(`ALTER TABLE "${t}" ADD COLUMN "[a-z_]+_folded"[^\\n]*;`, "g"))].map((m) => m[0]));
  const tables = TABLES.map(table);
  // Every enum type those tables name ("UnitStatus", ...), with its CREATE TYPE cut from 0001 as well.
  const enums = [...new Set(tables.flatMap((t) => [...t.matchAll(/\s"([A-Z][A-Za-z]+)"(?:\[\])?\s/g)].map((m) => m[1])))].map((name) => {
    const m = new RegExp(`CREATE TYPE "${name}" AS ENUM \\([^;]*\\);`).exec(m1);
    if (!m) throw new Error(`the enum ${name} a table names was not found in 0001`);
    return m[0];
  });
  return [fold[0], ...enums, ...tables, liveName[0], profileUnit[0], ...folded];
}

let raw: Raw;
let svc: { create: CreateUnit; bulk: BulkCreateUnits; update: UpdateUnit; remove: DeleteUnit; assign: BulkAssignUnitType; deleteType: DeleteUnitType };
const admin: UnitActor = { userId: "u-155", role: "ADMIN", companyId: C, name: "Ayan", email: "admin@x.test" };
/** A parser that lets anything through: the SERVICE must refuse a sub-cent amount on its own (a caller with no route). */
const passThrough = <T,>(raw: unknown) => ({ ok: true as const, data: raw as T });

/** One row of a table this test made: the given columns, and every NOT NULL column without a default given a value of its type. */
async function insertRow(tableName: string, given: Record<string, unknown>): Promise<void> {
  const cols = await raw.$queryRawUnsafe<Array<{ column_name: string; data_type: string; udt_name: string }>>(
    `SELECT column_name, data_type, udt_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2 AND is_nullable = 'NO' AND column_default IS NULL AND is_generated = 'NEVER'`,
    SCHEMA,
    tableName,
  );
  const values: Record<string, unknown> = {};
  const casts: Record<string, string> = {};
  for (const c of cols) {
    if (c.data_type === "USER-DEFINED") {
      const [first] = await raw.$queryRawUnsafe<Array<{ l: string }>>(`SELECT e.enumlabel AS l FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = $1 ORDER BY e.enumsortorder LIMIT 1`, c.udt_name);
      values[c.column_name] = first.l;
      casts[c.column_name] = `::"${c.udt_name}"`;
    } else values[c.column_name] = filler(c.data_type);
  }
  for (const [k, v] of Object.entries(given)) values[k] = v;
  const names = Object.keys(values);
  await raw.$executeRawUnsafe(`INSERT INTO ${tableName} (${names.map((n) => `"${n}"`).join(", ")}) VALUES (${names.map((n, i) => `$${i + 1}${casts[n] ?? ""}`).join(", ")})`, ...Object.values(values));
}
function filler(type: string): unknown {
  if (type.startsWith("timestamp")) return new Date("2026-12-01T00:00:00.000Z");
  if (type === "boolean") return false;
  if (type === "integer" || type === "double precision" || type === "bigint") return 0;
  if (type === "jsonb" || type === "json") return {};
  if (type === "ARRAY") return [];
  return "x";
}
const typeRow = (id: string, name: string, rate: number | null) =>
  insertRow("unit_type", { id, name, service_charge_rate: rate, is_active: true, is_deleted: false, updated_at: new Date(), company_id: C, rooms: 2 });

type UnitState = { unit_type_id: string | null; unit_type: string | null; is_deleted: boolean; monthly_rent: number | null; service_charge_override: number | null; p_monthly_rent: number | null; p_override: number | null; p_annual_rent: number | null };
const unitState = async (unitNumber: string) =>
  (
    await raw.$queryRawUnsafe<UnitState[]>(
      `SELECT u.unit_type_id, u.unit_type, u.is_deleted, u.monthly_rent, u.service_charge_override, p.monthly_rent AS p_monthly_rent, p.service_charge_override AS p_override, p.annual_rent AS p_annual_rent
         FROM unit u LEFT JOIN pm_rental_profiles p ON p.unit_id = u.id WHERE u.company_id = $1 AND u.unit_number = $2`,
      C,
      unitNumber,
    )
  )[0];
const unitId = async (unitNumber: string) => (await raw.$queryRawUnsafe<Array<{ id: string }>>(`SELECT id FROM unit WHERE company_id = $1 AND unit_number = $2`, C, unitNumber))[0]?.id;
const typeDeleted = async (id: string) => (await raw.$queryRawUnsafe<Array<{ d: boolean }>>(`SELECT is_deleted AS d FROM unit_type WHERE id = $1`, id))[0].d;
const audits = async (like: string) => raw.$queryRawUnsafe<Array<{ action: string; description: string }>>(`SELECT action, description FROM audit_log WHERE description LIKE $1 ORDER BY "timestamp", description`, like);
/** THE INVARIANT ruling 1 needs (backlog 14): no live Unit points at a deleted type. */
const liveUnitsOnDeletedTypes = async () =>
  raw.$queryRawUnsafe<Array<{ unit_number: string; type: string }>>(
    `SELECT u.unit_number, t.name AS type FROM unit u JOIN unit_type t ON t.id = u.unit_type_id WHERE u.is_deleted = false AND t.is_deleted = true ORDER BY 1`,
  );

/** The writer the race holds sleeps inside its transaction; resolve once PostgreSQL reports a backend in pg_sleep. */
async function untilSomeoneSleeps(): Promise<void> {
  for (let i = 0; i < 200; i++) {
    const [{ n }] = await raw.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event = 'PgSleep'`);
    if (n > 0) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("no writer reached the planted pg_sleep within 4 s");
}
const settle = <T,>(p: Promise<T>) => p.then((value) => ({ ok: true as const, value }), (error: unknown) => ({ ok: false as const, error }));

describe.skipIf(!URL_)("#155 the unit rulings and the unit-type race on a real PostgreSQL", () => {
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
    await raw.$executeRawUnsafe(`ALTER TABLE audit_log ADD CONSTRAINT p3_155_doomed_audit CHECK (description NOT LIKE '%Doomed%')`);
    // #171: a bulk create's one audit row names its Units only in new_data ("Bulk created 2 units"), so the plant
    // reads that too: an audit row whose new_data names "Doomed" fails.
    await raw.$executeRawUnsafe(`ALTER TABLE audit_log ADD CONSTRAINT p3_171_doomed_audit_data CHECK (new_data IS NULL OR new_data::text NOT LIKE '%Doomed%')`);
    // THE RACE'S HOLD, inside PostgreSQL: a Unit numbered "Slow..." being inserted, or an audit row naming "Slow",
    // sleeps 1.5 s inside its writer's transaction (under Prisma's 5 s interactive-transaction timeout). Disabled
    // until a race test enables it.
    await raw.$executeRawUnsafe(`CREATE FUNCTION p3_155_hold() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(1.5); RETURN NEW; END $$`);
    await raw.$executeRawUnsafe(`CREATE TRIGGER p3_155_hold_unit BEFORE INSERT ON unit FOR EACH ROW WHEN (NEW.unit_number LIKE 'Slow%') EXECUTE FUNCTION p3_155_hold()`);
    await raw.$executeRawUnsafe(`CREATE TRIGGER p3_155_hold_audit BEFORE INSERT ON audit_log FOR EACH ROW WHEN (NEW.description LIKE '%Slow%') EXECUTE FUNCTION p3_155_hold()`);
    await raw.$executeRawUnsafe(`ALTER TABLE unit DISABLE TRIGGER p3_155_hold_unit`);
    await raw.$executeRawUnsafe(`ALTER TABLE audit_log DISABLE TRIGGER p3_155_hold_audit`);

    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.stubEnv("DATABASE_URL_POSTGRES", scoped);
    vi.resetModules();
    const { CreateUnit, BulkCreateUnits } = await import("./application/create-units");
    const { UpdateUnit, DeleteUnit, BulkAssignUnitType } = await import("./application/edit-units");
    const { PrismaUnitRepository } = await import("./infrastructure/prisma-unit.repository");
    const { PrismaUnitTransactions } = await import("./infrastructure/prisma-unit-transactions");
    const { DeleteUnitType } = await import("../unit-type/application/edit-unit-types");
    const { PrismaUnitTypeTransactions } = await import("../unit-type/infrastructure/prisma-unit-type-transactions");
    const pm = { occupancyInclude: {}, withDerivedOccupancy: (u: unknown) => u, liveMaintenanceCount: async () => 0 } as unknown as UnitPmFacts;
    const units = new PrismaUnitRepository(pm);
    const tx = new PrismaUnitTransactions(pm);
    const writable = { readOnlyReason: async () => null };
    const noLimit = { refusal: async () => null };
    svc = {
      create: new CreateUnit(units, tx, writable, noLimit),
      bulk: new BulkCreateUnits(units, tx, writable, noLimit),
      update: new UpdateUnit(units, tx, writable, pm),
      remove: new DeleteUnit(units, tx, writable, pm),
      assign: new BulkAssignUnitType(units, tx, writable),
      deleteType: new DeleteUnitType(new PrismaUnitTypeTransactions(), writable),
    };

    await insertRow("building", { id: B, name: "Rulings House", company_id: C, floors: 5, property_id: "property-155", is_deleted: false, is_active: true, updated_at: new Date() });
    for (const [id, name, rate] of [
      ["t-shop", "Shop", 15],
      ["t-flat", "Flat", 20],
      ["t-doomed", "Doomed Type", 30],
      ["t-race-create", "Race Create", 40],
      ["t-race-update", "Race Update", 41],
      ["t-slow-assign", "Slow Assign", 42],
      ["t-slow-gone", "Slow Gone", 43],
    ] as const) await typeRow(id, name, rate);
  }, 120_000);

  afterAll(async () => {
    if (!raw) return;
    const prisma = (await import("@/lib/prisma")).default as unknown as { $disconnect: () => Promise<void> };
    await prisma.$disconnect();
    await raw.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
    await raw.$disconnect();
    vi.unstubAllEnvs();
  });

  const create = (body: Record<string, unknown>) => svc.create.execute({ actor: admin, companyId: C, buildingId: B, body: { floorNumber: 1, ...body }, parse: passThrough });
  const bulk = (units: Array<Record<string, unknown>>) => svc.bulk.execute({ actor: admin, companyId: C, buildingId: B, body: { units: units.map((u) => ({ floorNumber: 1, ...u })), skipExisting: false }, parse: passThrough });
  const remove = async (unitNumber: string) => svc.remove.execute({ actor: admin, companyId: C, buildingId: B, unitId: (await unitId(unitNumber))! });
  /** The RentalProfiles holding a monthly rent no other row of this test uses: a create that rolled back leaves none. */
  const profilesWithRent = async (rent: number) => (await raw.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM pm_rental_profiles WHERE monthly_rent = $1`, rent))[0].n;
  const update = async (unitNumber: string, body: Record<string, unknown>) => svc.update.execute({ actor: admin, companyId: C, buildingId: B, unitId: (await unitId(unitNumber))!, body, parse: passThrough });
  const assign = async (unitNumbers: string[], unitTypeId: string) =>
    svc.assign.execute({ actor: admin, companyId: C, body: { unitIds: await Promise.all(unitNumbers.map(async (n) => (await unitId(n))!)), unitTypeId }, parse: passThrough });

  it("the 2xx #155 lists: a create naming a unitTypeId writes the Unit, its RentalProfile and the audit row", async () => {
    await create({ unitNumber: "N1", unitTypeId: "t-flat", monthlyRent: 450.55, annualRent: 5000, serviceChargeOverride: 12.5 });
    expect(await unitState("N1")).toEqual({ unit_type_id: "t-flat", unit_type: "Flat", is_deleted: false, monthly_rent: 450.55, service_charge_override: 12.5, p_monthly_rent: 450.55, p_override: 12.5, p_annual_rent: 5000 });
    expect(await audits("%unit N1")).toEqual([{ action: "CREATE", description: "Created unit N1" }]);
  });

  it("the 2xx #155 lists: an edit naming a unitTypeId moves the Unit and hands its rents to the RentalProfile, with its audit row", async () => {
    await create({ unitNumber: "E1", monthlyRent: 100 });
    await update("E1", { unitTypeId: "t-shop", monthlyRent: 120.25, serviceChargeOverride: null });
    expect(await unitState("E1")).toEqual({ unit_type_id: "t-shop", unit_type: "Shop", is_deleted: false, monthly_rent: 120.25, service_charge_override: null, p_monthly_rent: 120.25, p_override: null, p_annual_rent: null });
    expect((await audits("%unit E1")).map((a) => a.action)).toEqual(["CREATE", "UPDATE"]);
  });

  it("the 2xx #155 lists: a bulk reassignment points every Unit at the type and copies its attributes, with one audit row", async () => {
    await create({ unitNumber: "A1" });
    await create({ unitNumber: "A2", unitTypeId: "t-shop" });
    const r = await assign(["A1", "A2", "A1"], "t-flat");
    expect(r).toEqual({ updatedCount: 2, unitTypeId: "t-flat", unitTypeName: "Flat" });
    for (const n of ["A1", "A2"]) expect((await unitState(n)).unit_type_id, n).toBe("t-flat");
    expect((await raw.$queryRawUnsafe<Array<{ rooms: number }>>(`SELECT rooms FROM unit WHERE unit_number = 'A1'`))[0].rooms).toBe(2);
    expect(await audits("Bulk assigned unit type Flat%")).toEqual([{ action: "UPDATE", description: "Bulk assigned unit type Flat to 2 unit(s)" }]);
  });

  it("row 16, edit: the audit write fails inside PostgreSQL, and the Unit and its RentalProfile are left as they were", async () => {
    // The edit renames the Unit to a "Doomed" number, so its own audit row ("Updated unit Doomed E") is the one refused.
    await create({ unitNumber: "E-doom", unitTypeId: "t-shop", monthlyRent: 300, serviceChargeOverride: 3 });
    const before = await unitState("E-doom");
    await expect(update("E-doom", { unitNumber: "Doomed E", monthlyRent: 777, serviceChargeOverride: 7, unitTypeId: "t-flat" })).rejects.toThrow(/check constraint/i);
    expect(await unitState("E-doom")).toEqual(before);
    expect(await unitId("Doomed E")).toBeUndefined();
    expect(before).toMatchObject({ unit_type_id: "t-shop", p_monthly_rent: 300, p_override: 3 });
  });

  it("row 16, bulk reassignment: the audit write fails, and no Unit is re-typed", async () => {
    await create({ unitNumber: "D1", unitTypeId: "t-shop" });
    await expect(assign(["D1"], "t-doomed")).rejects.toThrow(/check constraint/i);
    expect((await unitState("D1")).unit_type_id).toBe("t-shop");
  });

  // #171 (owner ruling 13 Dec, on the recommendation in the #155 grilling): EVERY unit write keeps its audit row in
  // its transaction - create, bulk create and delete as well. Express wrote their audit row after the write had
  // committed, so a failing audit write left a Unit with no record of who made or removed it.
  it("the 2xx #171 keeps: a bulk create writes its Units, their RentalProfiles and one audit row; a delete marks the Unit deleted with its audit row", async () => {
    const r = await bulk([{ unitNumber: "K1", monthlyRent: 4321.1 }, { unitNumber: "K2" }]);
    expect(r.created.map((u) => u.unitNumber)).toEqual(["K1", "K2"]);
    expect(await profilesWithRent(4321.1)).toBe(1);
    expect(await audits("Bulk created 2 units")).toEqual([{ action: "CREATE", description: "Bulk created 2 units" }]);
    await remove("K2");
    expect((await unitState("K2")).is_deleted).toBe(true);
    expect(await audits("Deleted unit K2")).toEqual([{ action: "DELETE", description: "Deleted unit K2" }]);
  });

  it("#171, create: the audit write fails inside PostgreSQL, and no Unit and no RentalProfile is left", async () => {
    await expect(create({ unitNumber: "Doomed C", monthlyRent: 4321.12, serviceChargeOverride: 4 })).rejects.toThrow(/check constraint/i);
    expect(await unitId("Doomed C")).toBeUndefined();
    expect(await profilesWithRent(4321.12)).toBe(0);
  });

  it("#171, bulk create: the one audit row fails inside PostgreSQL, and none of the batch's Units or RentalProfiles is left", async () => {
    await expect(bulk([{ unitNumber: "Doomed K1", monthlyRent: 4321.13 }, { unitNumber: "Doomed K2", monthlyRent: 4321.13 }])).rejects.toThrow(/check constraint/i);
    expect(await unitId("Doomed K1")).toBeUndefined();
    expect(await unitId("Doomed K2")).toBeUndefined();
    expect(await profilesWithRent(4321.13)).toBe(0);
  });

  it("#171, delete: the audit write fails inside PostgreSQL, and the Unit is still live", async () => {
    // Written straight into the table: a create through the service would have its own audit row refused.
    await insertRow("unit", { id: "u-doomed-del", unit_number: "Doomed D", floor_number: 1, company_id: C, building_id: B, is_deleted: false, updated_at: new Date() });
    await expect(remove("Doomed D")).rejects.toThrow(/check constraint/i);
    expect((await unitState("Doomed D")).is_deleted).toBe(false);
  });

  it("row 15: a rent or override finer than a cent is refused by the service with no route, and nothing is written", async () => {
    const notCents = { code: "VALIDATION", statusCode: 400 };
    await expect(create({ unitNumber: "S1", monthlyRent: 450.555 })).rejects.toMatchObject(notCents);
    await expect(create({ unitNumber: "S1", serviceChargeOverride: 0.1 + 0.2 })).rejects.toMatchObject(notCents);
    expect(await unitId("S1")).toBeUndefined();
    const before = await unitState("N1");
    await expect(update("N1", { annualRent: 6000.125 })).rejects.toMatchObject(notCents);
    await expect(update("N1", { serviceChargeOverride: 12.125 })).rejects.toMatchObject(notCents);
    expect(await unitState("N1")).toEqual(before);
  });

  // #170 (owner ruling 13 Dec 2026; CONTEXT.md **Rent**): a CLEARED Rent ("") is stored as null - that period is not
  // offered - on the Unit AND on its pm RentalProfile (the ADR-018 mirror and the source of truth agree); only an
  // explicit 0 is a free Rent. Run through the ROUTE's own request schemas (unitCreateSchema, bulkUnitCreateSchema,
  // unitUpdateSchema), because "" is read by the schema: before #170 it read "" as 0 and stored a free Rent.
  describe("#170: a cleared Rent is null on the Unit and its RentalProfile; only an explicit 0 is free", () => {
    type Schema = { safeParse: (raw: unknown) => { success: boolean; data?: unknown; error?: { flatten: () => { fieldErrors: Record<string, string[] | undefined> } } } };
    const routeParser = (schema: Schema) => <T,>(raw: unknown) => {
      const r = schema.safeParse(raw);
      return r.success ? { ok: true as const, data: r.data as T } : { ok: false as const, fieldErrors: r.error!.flatten().fieldErrors };
    };
    let schemas: { create: Schema; bulk: Schema; update: Schema };
    beforeAll(async () => {
      const v = await import("@/validation/admin/building/BuildingValidation");
      schemas = { create: v.unitCreateSchema as unknown as Schema, bulk: v.bulkUnitCreateSchema as unknown as Schema, update: v.unitUpdateSchema as unknown as Schema };
    });
    const RENT_COLS = ["monthly_rent", "daily_rent", "weekly_rent", "bi_annual_rent", "annual_rent"];
    /** The five Rents of a Unit and of its RentalProfile, read back from PostgreSQL: { unit: [...], profile: [...] }. */
    const rentsOf = async (unitNumber: string) => {
      const [r] = await raw.$queryRawUnsafe<Array<Record<string, number | null>>>(
        `SELECT ${RENT_COLS.map((c) => `u.${c} AS u_${c}, p.${c} AS p_${c}`).join(", ")} FROM unit u JOIN pm_rental_profiles p ON p.unit_id = u.id WHERE u.company_id = $1 AND u.unit_number = $2`,
        C,
        unitNumber,
      );
      return { unit: RENT_COLS.map((c) => r[`u_${c}`]), profile: RENT_COLS.map((c) => r[`p_${c}`]) };
    };
    const both = (rents: Array<number | null>) => ({ unit: rents, profile: rents });

    it("create: \"\" stores no Rent on the Unit or its RentalProfile; \"0\" and 0 store a free Rent", async () => {
      await svc.create.execute({ actor: admin, companyId: C, buildingId: B, body: { unitNumber: "R170-C", floorNumber: 1, monthlyRent: "", dailyRent: "", weeklyRent: "", biAnnualRent: "0", annualRent: 0 }, parse: routeParser(schemas.create) });
      expect(await rentsOf("R170-C")).toEqual(both([null, null, null, 0, 0]));
    });

    it("bulk create: \"\" in the defaults and in a row stores no Rent; an explicit 0 stays 0", async () => {
      await svc.bulk.execute({
        actor: admin,
        companyId: C,
        buildingId: B,
        body: { defaults: { floorNumber: 1, monthlyRent: "", weeklyRent: "0" }, units: [{ unitNumber: "R170-B1" }, { unitNumber: "R170-B2", dailyRent: "", annualRent: "" }], skipExisting: false },
        parse: routeParser(schemas.bulk),
      });
      expect(await rentsOf("R170-B1")).toEqual(both([null, null, 0, null, null]));
      expect(await rentsOf("R170-B2")).toEqual(both([null, null, 0, null, null]));
    });

    it("PUT: clearing a Rent with \"\" sets it to null on the Unit and its RentalProfile; 0 sets a free Rent", async () => {
      await create({ unitNumber: "R170-P", monthlyRent: 500, dailyRent: 20, weeklyRent: 120, biAnnualRent: 2900, annualRent: 5600 });
      expect(await rentsOf("R170-P")).toEqual(both([500, 20, 120, 2900, 5600]));
      await svc.update.execute({ actor: admin, companyId: C, buildingId: B, unitId: (await unitId("R170-P"))!, body: { monthlyRent: "", dailyRent: "", weeklyRent: "", biAnnualRent: "", annualRent: 0 }, parse: routeParser(schemas.update) });
      expect(await rentsOf("R170-P")).toEqual(both([null, null, null, null, 0]));
    });
  });

  describe("THE RACE (#167 review): the unit-type delete against every unit write that points a Unit at the type", () => {
    beforeAll(async () => {
      await create({ unitNumber: "Slow U1" });
      await create({ unitNumber: "Slow U2" });
      await create({ unitNumber: "Slow U3" });
      await raw.$executeRawUnsafe(`ALTER TABLE unit ENABLE TRIGGER p3_155_hold_unit`);
      await raw.$executeRawUnsafe(`ALTER TABLE audit_log ENABLE TRIGGER p3_155_hold_audit`);
    });
    afterAll(async () => {
      await raw.$executeRawUnsafe(`ALTER TABLE unit DISABLE TRIGGER p3_155_hold_unit`);
      await raw.$executeRawUnsafe(`ALTER TABLE audit_log DISABLE TRIGGER p3_155_hold_audit`);
    });
    const deleteType = (unitTypeId: string) => svc.deleteType.execute({ actor: { ...admin, role: "ADMIN" }, companyId: C, unitTypeId });

    it("the writer first, a create: held after writing its Unit, the delete waits for it and refuses 409", async () => {
      const writer = settle(create({ unitNumber: "Slow New", unitTypeId: "t-race-create" }));
      await untilSomeoneSleeps();
      const del = await settle(deleteType("t-race-create"));
      expect((await writer).ok).toBe(true);
      expect(del.ok ? "the delete resolved" : del.error).toMatchObject({ code: "IN_USE", statusCode: 409, liveUnits: 1 });
      expect(await typeDeleted("t-race-create")).toBe(false);
      expect(await liveUnitsOnDeletedTypes()).toEqual([]);
    });

    it("the writer first, an edit: held at its audit row, the delete waits for it and refuses 409", async () => {
      const writer = settle(update("Slow U1", { unitTypeId: "t-race-update" }));
      await untilSomeoneSleeps();
      const del = await settle(deleteType("t-race-update"));
      expect((await writer).ok).toBe(true);
      expect(del.ok ? "the delete resolved" : del.error).toMatchObject({ code: "IN_USE", statusCode: 409, liveUnits: 1 });
      expect(await typeDeleted("t-race-update")).toBe(false);
      expect(await liveUnitsOnDeletedTypes()).toEqual([]);
    });

    it("the writer first, a bulk reassignment: held at its audit row, the delete waits for it and refuses 409", async () => {
      const writer = settle(assign(["Slow U2"], "t-slow-assign"));
      await untilSomeoneSleeps();
      const del = await settle(deleteType("t-slow-assign"));
      expect((await writer).ok).toBe(true);
      expect(del.ok ? "the delete resolved" : del.error).toMatchObject({ code: "IN_USE", statusCode: 409, liveUnits: 1 });
      expect(await typeDeleted("t-slow-assign")).toBe(false);
      expect(await liveUnitsOnDeletedTypes()).toEqual([]);
    });

    it("the delete first: held at its audit row with the type marked deleted, every writer waits and is refused as if the type were never there", async () => {
      const del = settle(deleteType("t-slow-gone"));
      await untilSomeoneSleeps();
      const [created, edited, assigned] = await Promise.all([
        settle(create({ unitNumber: "Late New", unitTypeId: "t-slow-gone" })),
        settle(update("Slow U3", { unitTypeId: "t-slow-gone" })),
        settle(assign(["Slow U3"], "t-slow-gone")),
      ]);
      expect((await del).ok).toBe(true);
      expect(await typeDeleted("t-slow-gone")).toBe(true);
      expect(created.ok ? "the create resolved" : created.error).toMatchObject({ statusCode: 400, message: "Unit type not found, inactive, or not part of your company." });
      expect(edited.ok ? "the edit resolved" : edited.error).toMatchObject({ statusCode: 400, message: "Unit type not found, inactive, or not part of your company." });
      expect(assigned.ok ? "the reassignment resolved" : assigned.error).toMatchObject({ code: "UNIT_TYPE_NOT_FOUND", statusCode: 404 });
      expect(await unitId("Late New")).toBeUndefined();
      expect((await unitState("Slow U3")).unit_type_id).toBeNull();
      expect(await liveUnitsOnDeletedTypes()).toEqual([]);
    });
  });
});
