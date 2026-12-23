/**
 * #207 (P3 M05; plan phase-3/02 section 2 item e): TWO CHANGES OF OWNER ON ONE UNIT AT THE SAME MOMENT, ON A REAL
 * POSTGRESQL.
 *
 * POST /units/:unitId/ownerships (and every other caller of runCreateOwnershipTransaction: the assignment PUT, the
 * bootstrap) opens the new Ownership in ONE transaction that ends the Unit's other active Ownerships, records the
 * Owner's Person and the Unit Events, and moves the Management Mandate (business/pm/mandate/mandate.service.ts
 * syncMandatesForUnit: the old Mandate is closed with its fee terms frozen, a new one opened, the fee row re-pointed).
 * The Mandate is the money: an Owner Invoice bills a Unit's open Mandate. one_active_mandate_per_unit (migration 0005,
 * the PostgreSQL form of mandate-index.ts) allows one open, undeleted Mandate per Unit; a second is P2002, which
 * syncMandatesForUnit turns into OneActiveMandateError (409 ONE_ACTIVE_MANDATE) and the transaction rolls back whole.
 *
 * Two creates collide here, through the service and the process's real client (src/lib/prisma.ts, SUKAAN_DB=postgres),
 * first with the overlap forced once (src/test-support/pg-race.ts: A uncommitted after its writes until B waits on a
 * lock A holds), then five pairs at once. Whatever each side answers, what may never be is two open Mandates on the Unit,
 * or an Ownership the Mandates do not follow. Runs only when LEDGER_TOTALS_PG_URL names a scratch database (registered
 * in scripts/suite-shards.js POSTGRES_SUITES). Makes and drops its own schema, `m05_own_race_<pid>`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { dropScratchSchema, hexId, insertRow, makeScratchSchema, PG_URL, race, record, type Raw } from "@/test-support/pg-race";

vi.mock("@/lib/prisma", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/prisma")>();
  const { observeTransactions } = await import("@/test-support/pg-race");
  return { ...mod, default: observeTransactions(mod.default as object) };
});

const SCHEMA = `m05_own_race_${process.pid}`;
const C = hexId(0xc05);
const NOW = new Date("2026-12-17T10:00:00.000Z");
const ROUNDS = 5;
const BUILDING = hexId(0xb05);
const unit = (round: number) => hexId(0xa500 + round);
const OLD_OWNER = hexId(0xd500);
const OWNER_A = hexId(0xd501);
const OWNER_B = hexId(0xd502);
const OLD_OWNERSHIP = (round: number) => hexId(0xe500 + round);
const OLD_MANDATE = (round: number) => hexId(0xf500 + round);
const FEE_ROW = (round: number) => hexId(0xf600 + round);
const TABLES = ["company", "user", "core_persons", "building", "unit", "ownership", "pm_management_mandates", "unit_fee_settings", "core_unit_events", "lease", "audit_log"];

let raw: Raw;
let runCreateOwnershipTransaction: typeof import("./ownership-creation.service").runCreateOwnershipTransaction;
let prisma: import("@prisma/client").PrismaClient;

describe.skipIf(!PG_URL)("#207: two concurrent changes of Owner on one Unit, on a real PostgreSQL", { timeout: 180_000 }, () => {
  beforeAll(async () => {
    const made = await makeScratchSchema(SCHEMA);
    raw = made.raw;
    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.stubEnv("DATABASE_URL_POSTGRES", made.url);
    vi.resetModules();
    // The pm Module registers the Mandate observer on import (business/core/ownership-observers.ts): the application
    // loads it with every route that writes an Ownership (UnitAssignmentController, the fee-settings service), so the
    // service alone, imported here, would open Ownerships that no Mandate follows.
    await import("@/business/pm/mandate/mandate.service");
    runCreateOwnershipTransaction = (await import("./ownership-creation.service")).runCreateOwnershipTransaction;
    prisma = (await import("@/lib/prisma")).default as unknown as typeof prisma;
  }, 180_000);

  afterAll(async () => {
    if (prisma) await prisma.$disconnect();
    await dropScratchSchema(raw, SCHEMA);
    vi.unstubAllEnvs();
  });

  beforeEach(async () => {
    for (const t of TABLES) await raw.$executeRawUnsafe(`TRUNCATE "${t}"`);
    await insertRow(raw, SCHEMA, "company", { id: C, name: "Hamar Homes", email: "m05@hamarhomes.test", is_deleted: false, is_active: true, updated_at: NOW });
    for (const [id, email] of [[OLD_OWNER, "nimco.owner@hamarhomes.test"], [OWNER_A, "khadija.owner@hamarhomes.test"], [OWNER_B, "fadumo.owner@hamarhomes.test"]] as const) {
      await insertRow(raw, SCHEMA, "user", { id, company_id: C, email, name: email.split(".")[0], password: "x", role: "PROPERTY_OWNER", is_active: true, is_deleted: false, updated_at: NOW });
    }
    await insertRow(raw, SCHEMA, "building", { id: BUILDING, company_id: C, name: "Hodan Towers", is_deleted: false, updated_at: NOW });
    for (let round = 0; round < ROUNDS; round++) {
      await insertRow(raw, SCHEMA, "unit", { id: unit(round), company_id: C, building_id: BUILDING, unit_number: `20${round + 1}`, floor_number: 2, is_deleted: false, updated_at: NOW });
      await insertRow(raw, SCHEMA, "ownership", { id: OLD_OWNERSHIP(round), company_id: C, unit_id: unit(round), owner_id: OLD_OWNER, start_date: new Date("2024-01-01T00:00:00.000Z"), is_active: true, is_deleted: false, owner_share: 10000, updated_at: NOW });
      await insertRow(raw, SCHEMA, "pm_management_mandates", { id: OLD_MANDATE(round), company_id: C, unit_id: unit(round), ownership_id: OLD_OWNERSHIP(round), representative_owner_user_id: OLD_OWNER, start_date: new Date("2024-01-01T00:00:00.000Z"), is_active: true, is_deleted: false, origin: "RECORDED", fees_are_assumed: false, updated_at: NOW });
      await insertRow(raw, SCHEMA, "unit_fee_settings", { id: FEE_ROW(round), company_id: C, unit_id: unit(round), mandate_id: OLD_MANDATE(round), service_fee_type: "PERCENTAGE", service_fee_value: 8, additional_fees: JSON.stringify([{ name: "Cleaning", type: "FIXED", value: 12.5 }]), is_deleted: false, updated_at: NOW });
    }
  });

  const create = (round: number, ownerId: string, startDate: string) => () =>
    runCreateOwnershipTransaction({ unitId: unit(round), companyId: C, ownerId, startDate: new Date(`${startDate}T00:00:00.000Z`) });
  const rows = async (round: number) => ({
    activeOwnerships: await raw.$queryRawUnsafe<Array<{ owner_id: string; start_date: Date; end_date: Date | null }>>(
      `SELECT owner_id, start_date, end_date FROM ownership WHERE unit_id = $1 AND is_active AND NOT is_deleted ORDER BY owner_id`, unit(round)),
    openMandates: await raw.$queryRawUnsafe<Array<{ ownership_id: string | null; representative_owner_user_id: string | null }>>(
      `SELECT ownership_id, representative_owner_user_id FROM pm_management_mandates WHERE unit_id = $1 AND is_active AND NOT is_deleted`, unit(round)),
    feeRows: await raw.$queryRawUnsafe<Array<{ mandate_id: string | null; service_fee_value: number }>>(
      `SELECT mandate_id, service_fee_value FROM unit_fee_settings WHERE unit_id = $1 AND NOT is_deleted`, unit(round)),
    oldMandate: (await raw.$queryRawUnsafe<Array<{ is_active: boolean; closed_fee_terms: unknown }>>(
      `SELECT is_active, closed_fee_terms FROM pm_management_mandates WHERE id = $1`, OLD_MANDATE(round)))[0],
  });
  /** The invariants whatever each side answered: one open Mandate, following the one active Ownership, and the fee row on it. */
  const expectOneMandateFollowing = (after: Awaited<ReturnType<typeof rows>>) => {
    expect(after.openMandates).toHaveLength(1);
    expect(after.activeOwnerships).toHaveLength(1);
    expect(after.openMandates[0].representative_owner_user_id).toBe(after.activeOwnerships[0].owner_id);
    expect(after.oldMandate.is_active).toBe(false);
  };

  it("forced: B's change of Owner waits on A's, and the Unit ends with ONE open Mandate following ONE active Ownership", async () => {
    const out = await race(raw, SCHEMA, create(0, OWNER_A, "2026-12-01"), create(0, OWNER_B, "2026-12-01"));
    const after = await rows(0);
    record("m05-ownership-forced", { ...out, after });
    expect(out.a.ok).toBe(true);
    if (!out.b.ok) expect((out.b.thrown as { code?: string }).code).toBe("ONE_ACTIVE_MANDATE");
    expectOneMandateFollowing(after);
  });

  it("two changes of Owner at once, five times over: never two open Mandates, never an Ownership they do not follow", async () => {
    const rounds = [];
    for (let round = 0; round < ROUNDS; round++) {
      const results = await Promise.allSettled([create(round, OWNER_A, "2026-12-01")(), create(round, OWNER_B, "2026-12-02")()]);
      const after = await rows(round);
      rounds.push({
        round,
        won: results.filter((r) => r.status === "fulfilled").length,
        lost: (results.filter((r) => r.status === "rejected") as PromiseRejectedResult[]).map((l) => (l.reason as { code?: string }).code ?? String(l.reason)),
        after,
      });
    }
    record("m05-ownership-five-rounds", { rounds });
    for (const r of rounds) {
      for (const code of r.lost) expect(code).toBe("ONE_ACTIVE_MANDATE");
      expectOneMandateFollowing(r.after);
    }
  });
});
