/**
 * F2 (phase 3; owner ruling 2, 16 Dec): THE POSTGRESQL TWIN OF building-attachment.concurrent.mongo.test.ts
 * (sales; Brief 16 review fix F1).
 *
 * Two sales ticks on one Building at the same moment both pass the read; the unique index on
 * (company_id, building_id, open_slot) lets one period row in, and the other transaction must be refused
 * `ALREADY_ATTACHED` and roll back whole: one open period, one sales inventory item and one Unit Event per Unit.
 * The mongo twin races five pairs with Promise.allSettled; this file does that too, and first forces the overlap
 * once (src/test-support/pg-race.ts: A uncommitted after its writes until B waits on A's index entry).
 *
 * Through the services and the process's real client (src/lib/prisma.ts, SUKAAN_DB=postgres). Runs only when
 * LEDGER_TOTALS_PG_URL names a scratch database (registered in scripts/suite-shards.js POSTGRES_SUITES). Makes and
 * drops its own schema, `f2_sales_attach_<pid>`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { dropScratchSchema, hexId, insertRow, makeScratchSchema, PG_URL, race, record, type Raw } from "@/test-support/pg-race";

vi.mock("@/lib/prisma", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/prisma")>();
  const { observeTransactions } = await import("@/test-support/pg-race");
  return { ...mod, default: observeTransactions(mod.default as object) };
});

const SCHEMA = `f2_sales_attach_${process.pid}`;
const C = hexId(0xc0f);
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const NOW = new Date("2026-12-16T10:00:00.000Z");
/** As the controller runs a bulk building call. */
const TX = { maxWait: 10_000, timeout: 60_000 };
const ROUNDS = 5;
const building = (round: number) => hexId(0xb00 + round);
const unit = (round: number, n: number) => hexId(0xa000 + round * 16 + n);
const OWNER_PERSON = hexId(0xd50);
/** The SELLER, required with the tick since the owner's ruling of 18 November 2026, 21:10. */
const base = { companyId: C, ownerPersonId: OWNER_PERSON, actor: { userId: hexId(0xad1), role: "ADMIN", companyId: C }, sellMode: "UNIT_BY_UNIT" as const, capacity: "PRINCIPAL" as const, currency: "USD" };
const TABLES = ["building", "core_persons", "unit", "sales_building_attachments", "sales_inventory_items", "core_unit_events", "audit_log"];

let raw: Raw;
let attachSalesBuilding: typeof import("./building-attachment.service").attachSalesBuilding;
let prisma: import("@prisma/client").PrismaClient;

describe.skipIf(!PG_URL)("F2: two concurrent sales ticks on one building, on a real PostgreSQL", { timeout: 180_000 }, () => {
  beforeAll(async () => {
    const made = await makeScratchSchema(SCHEMA);
    raw = made.raw;
    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.stubEnv("DATABASE_URL_POSTGRES", made.url);
    vi.resetModules();
    attachSalesBuilding = (await import("./building-attachment.service")).attachSalesBuilding;
    prisma = (await import("@/lib/prisma")).default as unknown as typeof prisma;
  }, 180_000);

  afterAll(async () => {
    if (prisma) await prisma.$disconnect();
    await dropScratchSchema(raw, SCHEMA);
    vi.unstubAllEnvs();
  });

  beforeEach(async () => {
    for (const t of TABLES) await raw.$executeRawUnsafe(`TRUNCATE "${t}"`);
    await insertRow(raw, SCHEMA, "core_persons", { id: OWNER_PERSON, company_id: C, kind: "INDIVIDUAL", origin: "RECORDED", is_company_self: false, name: "Hodan Yusuf", email_needs_review: false, is_deleted: false, updated_at: NOW });
    for (let round = 0; round < ROUNDS; round++) {
      await insertRow(raw, SCHEMA, "building", { id: building(round), company_id: C, name: `Hodan Tower ${round + 1}`, is_deleted: false, updated_at: NOW });
      for (const n of [1, 2]) await insertRow(raw, SCHEMA, "unit", { id: unit(round, n), company_id: C, building_id: building(round), unit_number: `10${n}`, floor_number: 1, is_deleted: false, updated_at: NOW });
    }
  });

  const tick = (round: number) => () =>
    prisma.$transaction((tx) => attachSalesBuilding(tx, { ...base, buildingId: building(round), effectiveFrom: d("2026-01-01") }), TX);
  const count = async (sql: string, ...v: unknown[]) => (await raw.$queryRawUnsafe<Array<{ n: number }>>(sql, ...v))[0].n;

  it("forced: B's tick waits on A's open period, and is refused ALREADY_ATTACHED when A commits", async () => {
    const out = await race(raw, SCHEMA, tick(0), tick(0));
    const after = {
      periods: await count(`SELECT count(*)::int AS n FROM sales_building_attachments WHERE building_id = $1`, building(0)),
      items: await count(`SELECT count(*)::int AS n FROM sales_inventory_items`),
      unitEvents: await count(`SELECT count(*)::int AS n FROM core_unit_events`),
    };
    record("sales-attach-forced", { ...out, after });
    expect(out.a.ok).toBe(true);
    expect(out.b.ok ? "committed" : (out.b.thrown as { code?: string }).code ?? out.b.error.message).toBe("ALREADY_ATTACHED");
    expect(after).toEqual({ periods: 1, items: 2, unitEvents: 2 });
  });

  it("two ticks at once, five times over: one wins, the other is ALREADY_ATTACHED, and there is one set of per-unit rows", async () => {
    const rounds = [];
    for (let round = 0; round < ROUNDS; round++) {
      const results = await Promise.allSettled([tick(round)(), tick(round)()]);
      const won = results.filter((r) => r.status === "fulfilled");
      const lost = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
      rounds.push({ round, won: won.length, lost: lost.map((l) => (l.reason as { code?: string }).code ?? String(l.reason)) });
    }
    record("sales-attach-five-rounds", { rounds });
    for (const r of rounds) expect(r).toEqual({ round: r.round, won: 1, lost: ["ALREADY_ATTACHED"] });
    expect(await count(`SELECT count(*)::int AS n FROM sales_building_attachments`)).toBe(ROUNDS);
    expect(await count(`SELECT count(*)::int AS n FROM sales_building_attachments WHERE open_slot = 'OPEN' AND effective_to IS NULL`)).toBe(ROUNDS);
    expect(await count(`SELECT count(*)::int AS n FROM sales_inventory_items`)).toBe(ROUNDS * 2);
    expect(await count(`SELECT count(*)::int AS n FROM core_unit_events`)).toBe(ROUNDS * 2);
    for (let round = 0; round < ROUNDS; round++) {
      for (const n of [1, 2]) expect(await count(`SELECT count(*)::int AS n FROM sales_inventory_items WHERE unit_id = $1`, unit(round, n))).toBe(1);
    }
  });
});
