/**
 * #210: A UNIT HANDOVER MOVES THE MANAGEMENT MANDATE TO THE BUYER, AND NO MONEY, ON A REAL POSTGRESQL.
 *
 * POST /units/:unitId/handover runs here through its own handler and the composition root's ports (UNIT_HANDOVER_PORTS),
 * over the process's real client. Held:
 *
 *   - one buyer: the seller's Mandate closes on the transfer day with its fee terms frozen, the buyer's opens on it, and
 *     the live fee row moves to it unchanged: what POST /units/:unitId/ownerships does (one observer, mandate.service.ts);
 *   - joint buyers (#228, not decided): unchanged, the open Mandate stays on the seller's ended Ownership;
 *   - the handover moves no money: every money table of the register (MONEY_CHECKSUM_TABLES) has the same checksum before
 *     and after; rent collected before it credits the seller and after it the buyer, with the same Service Fee; the Owner
 *     Invoice of each month goes to the Owner of that month's first day;
 *   - the handover is serialised with other ownership writes: the Unit is left with one active Ownership and one open
 *     Mandate that follows it, and the write that gives way is refused by name, with nothing of it written.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (registered in scripts/suite-shards.js POSTGRES_SUITES).
 * Makes and drops its own schema, `f210_handover_<pid>`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { dropScratchSchema, hexId, insertRow, makeScratchSchema, PG_URL, race, record, type Raw } from "@/test-support/pg-race";
import { MONEY_CHECKSUM_TABLES, moneyChecksumSql } from "../../../../scripts/p2/write-comparator/money-checksum";

vi.mock("@/lib/prisma", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/prisma")>();
  const { observeTransactions } = await import("@/test-support/pg-race");
  return { ...mod, default: observeTransactions(mod.default as object) };
});

const SCHEMA = `f210_handover_${process.pid}`;
const NOW = new Date("2026-12-17T10:00:00.000Z");
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const C = hexId(0x2c0);
const ADMIN = hexId(0x2ad);
const BUILDING = hexId(0x2b0);
const ASSOCIATION = hexId(0x2a5);
const OWNER = { nimco: hexId(0x2d00), khadija: hexId(0x2d01), fadumo: hexId(0x2d02), sahra: hexId(0x2d03) };
const PERSON = { nimco: hexId(0x2d10), khadija: hexId(0x2d11), fadumo: hexId(0x2d12), sahra: hexId(0x2d13) };
const COMPANY_SELF = hexId(0x2d1f);
type Name = keyof typeof OWNER;
const NAMES = Object.keys(OWNER) as Name[];
const TRANSFER = "2026-11-30";
const TERMS = { serviceFeeType: "PERCENTAGE", serviceFeeValue: 8, additionalFees: [{ name: "Cleaning", type: "FIXED", value: 12.5 }] };
const unit = (n: number) => hexId(0x2a00 + n);
const ownership = (n: number) => hexId(0x2e00 + n);
const mandate = (n: number) => hexId(0x2f00 + n);
const deal = (n: number, to: Name) => hexId(0x25000 + n * 16 + NAMES.indexOf(to));

let raw: Raw;
let tables: string[];
let prisma: import("@prisma/client").PrismaClient;
type Handler = (req: unknown, res: unknown) => Promise<unknown>;
let h: Record<string, Handler>;
let ledger: typeof import("@/services/owner-ledger.service");
let invoices: typeof import("@/services/owner-invoice/owner-invoice.service");

type Res = { statusCode: number; body: Record<string, any> };
const call = async (fn: Handler, params: Record<string, string>, body: unknown): Promise<Res> => {
  const res = {
    statusCode: 200,
    body: {} as Record<string, any>,
    status(c: number) { this.statusCode = c; return this; },
    json(b: Record<string, any>) { this.body = b; return this; },
    setHeader() { return this; },
  };
  const req = { params, body, query: {}, headers: {}, ip: "127.0.0.1", get: () => undefined, header: () => undefined, user: { id: ADMIN, companyId: C, role: "ADMIN", email: "admin@hamarhomes.test", name: "Ahmed" } };
  await fn(req, res);
  return { statusCode: res.statusCode, body: res.body };
};
const q = <T>(sql: string, ...v: unknown[]) => raw.$queryRawUnsafe<T[]>(sql, ...v);
const insert = (table: string, row: Record<string, unknown>) => insertRow(raw, SCHEMA, table, { updated_at: NOW, ...row });

type MandateRow = { id: string; ownership_id: string | null; representative_owner_user_id: string | null; representative_person_id: string | null; start_date: Date; end_date: Date | null; is_active: boolean; is_deleted: boolean; origin: string; closed_fee_terms: unknown };
const mandatesOf = (n: number) =>
  q<MandateRow>(`SELECT id, ownership_id, representative_owner_user_id, representative_person_id, start_date, end_date, is_active, is_deleted, origin::text, closed_fee_terms FROM pm_management_mandates WHERE unit_id = $1 ORDER BY start_date, id`, unit(n));
const openMandates = async (n: number) => (await mandatesOf(n)).filter((m) => m.is_active && !m.is_deleted);
const activeOwnerships = (n: number) => q<{ id: string; owner_id: string }>(`SELECT id, owner_id FROM ownership WHERE unit_id = $1 AND is_active AND NOT is_deleted ORDER BY owner_id`, unit(n));
const feeRows = (n: number) => q<{ id: string; mandate_id: string | null; service_fee_type: string; service_fee_value: number; additional_fees: unknown; updated_at: Date }>(
  `SELECT id, mandate_id, service_fee_type::text, service_fee_value, additional_fees, updated_at FROM unit_fee_settings WHERE unit_id = $1 AND NOT is_deleted`, unit(n));

/** Every row of every table of the schema, as text, by table. */
const everyRow = async () => {
  const out: Record<string, string[]> = {};
  for (const t of tables) out[t] = (await q<{ r: string }>(`SELECT to_jsonb(t)::text AS r FROM "${t}" t ORDER BY 1`)).map((x) => x.r);
  return out;
};
const changedTables = (a: Record<string, string[]>, b: Record<string, string[]>) => tables.filter((t) => JSON.stringify(a[t]) !== JSON.stringify(b[t]));
/** The per-table money checksum: every MONEY, RATE, BASIS_POINTS and SPLIT column of every row of every money table. */
const moneyChecksums = async () => {
  const out: Record<string, string> = {};
  for (const model of Object.keys(MONEY_CHECKSUM_TABLES)) out[model] = Object.values((await q<Record<string, string>>(moneyChecksumSql(model)))[0])[0];
  return out;
};

/** Unit `n`, in sales since 1 November: owned by Nimco with an open Mandate and its fee row, or (`company`) the Company's own with neither. */
const seedUnit = async (n: number, company = false) => {
  await insert("unit", { id: unit(n), company_id: C, building_id: BUILDING, unit_number: `3${String(n).padStart(2, "0")}`, floor_number: 3, is_deleted: false, created_at: day("2024-01-01") });
  await insert("pm_rental_profiles", { id: hexId(0x2c000 + n), unit_id: unit(n), company_id: C, status: "AVAILABLE", service_charge_override: 40 });
  await insert("sales_inventory_items", { id: hexId(0x21000 + n), company_id: C, unit_id: unit(n), effective_from: day("2026-11-01") });
  if (company) return;
  await insert("ownership", { id: ownership(n), company_id: C, unit_id: unit(n), owner_id: OWNER.nimco, person_id: PERSON.nimco, start_date: day("2024-01-01"), is_active: true, is_deleted: false, owner_share: 10000 });
  await insert("pm_management_mandates", { id: mandate(n), company_id: C, unit_id: unit(n), ownership_id: ownership(n), representative_owner_user_id: OWNER.nimco, representative_person_id: PERSON.nimco, start_date: day("2024-01-01"), is_active: true, is_deleted: false, origin: "RECORDED", fees_are_assumed: false });
  await insert("unit_fee_settings", { id: hexId(0x28000 + n), company_id: C, unit_id: unit(n), mandate_id: mandate(n), service_fee_type: TERMS.serviceFeeType, service_fee_value: TERMS.serviceFeeValue, additional_fees: TERMS.additionalFees, is_deleted: false });
};
/** A CLOSED sale of unit `n` to `to`, by Nimco, or by the Company itself. */
const seedSale = (n: number, to: Name, seller: string = PERSON.nimco) =>
  insert("sales_deals", { id: deal(n, to), company_id: C, listing_id: hexId(0x22000 + n), unit_id: unit(n), buyer_person_id: PERSON[to], seller_person_id: seller, state: "CLOSED", offer_price_minor: 9_000_000, agreed_price_minor: 9_000_000, currency: "USD", state_changed_at: day("2026-11-25") });

const handOver = (n: number, to: Name, extra: Record<string, unknown> = {}) => call(h.unitHandover, { unitId: unit(n) }, { saleRef: deal(n, to), to: "pm", transferDate: TRANSFER, ...extra });
const create = (n: number, to: Name) => call(h.createOwnershipForUnit, { unitId: unit(n) }, { ownerId: OWNER[to], startDate: "2026-12-01" });

/** The Unit's Ownership and Mandate agree: one active Ownership, one open Mandate, and it is that Ownership's. */
const expectOneOfEach = async (n: number) => {
  const active = await activeOwnerships(n);
  const open = await openMandates(n);
  expect(active).toHaveLength(1);
  expect(open).toHaveLength(1);
  expect(open[0]).toMatchObject({ ownership_id: active[0].id, representative_owner_user_id: active[0].owner_id });
  for (const f of await feeRows(n)) expect(f).toMatchObject({ mandate_id: open[0].id, service_fee_value: TERMS.serviceFeeValue });
  return active[0].owner_id;
};

describe.skipIf(!PG_URL)("#210: a unit handover moves the Management Mandate, on a real PostgreSQL", { timeout: 180_000 }, () => {
  beforeAll(async () => {
    const made = await makeScratchSchema(SCHEMA);
    raw = made.raw;
    tables = (await raw.$queryRawUnsafe<Array<{ t: string }>>(`SELECT table_name AS t FROM information_schema.tables WHERE table_schema = $1 AND table_type = 'BASE TABLE' ORDER BY 1`, SCHEMA)).map((r) => r.t);
    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.stubEnv("DATABASE_URL_POSTGRES", made.url);
    vi.resetModules();
    const { ownershipWriteHandlers } = await import("./ownership-writes.module");
    const { unitOwnerWriteHandlers } = await import("@/business/pm/unit-owner-writes/unit-owner-writes.module");
    const { UNIT_HANDOVER_PORTS } = await import("@/routes/admin/unit/UnitHandover.Routes");
    h = { ...(ownershipWriteHandlers(UNIT_HANDOVER_PORTS) as unknown as Record<string, Handler>), ...(unitOwnerWriteHandlers as unknown as Record<string, Handler>) };
    (await import("@/routes/books-module-ports")).registerBooksModulePorts();
    ledger = await import("@/services/owner-ledger.service");
    invoices = await import("@/services/owner-invoice/owner-invoice.service");
    prisma = (await import("@/lib/prisma")).default as unknown as typeof prisma;
  }, 180_000);

  afterAll(async () => {
    if (prisma) await prisma.$disconnect();
    await dropScratchSchema(raw, SCHEMA);
    vi.unstubAllEnvs();
  });

  beforeEach(async () => {
    await raw.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t}"`).join(", ")}`);
    await insert("company", { id: C, name: "Hamar Homes", is_deleted: false, is_active: true, timezone: "Africa/Mogadishu", currency: "USD" });
    await insert("user", { id: ADMIN, company_id: C, email: "admin@hamarhomes.test", name: "Ahmed", role: "ADMIN", is_active: true, is_deleted: false });
    await insert("core_persons", { id: COMPANY_SELF, company_id: C, kind: "ORGANISATION", origin: "RECORDED", is_company_self: true, name: "Hamar Homes", email_needs_review: false, is_deleted: false });
    for (const k of NAMES) {
      await insert("user", { id: OWNER[k], company_id: C, email: `${k}.owner@hamarhomes.test`, name: k, role: "PROPERTY_OWNER", is_active: true, is_deleted: false });
      await insert("core_persons", { id: PERSON[k], company_id: C, user_id: OWNER[k], kind: "INDIVIDUAL", origin: "RECORDED", is_company_self: false, name: k, email_needs_review: false, is_deleted: false });
    }
    await insert("building", { id: BUILDING, company_id: C, name: "Hodan Towers", is_deleted: false });
  }, 60_000);

  it("one buyer: the seller's Mandate closes on the transfer day with its terms frozen, the buyer's opens, and the answer and the audit row name both", async () => {
    await seedUnit(1);
    await seedSale(1, "khadija");
    const [feeBefore] = await feeRows(1);
    const out = await handOver(1, "khadija");
    expect(out.statusCode, JSON.stringify(out.body)).toBe(200);

    const all = await mandatesOf(1);
    expect(all).toHaveLength(2);
    expect(all[0]).toMatchObject({ id: mandate(1), ownership_id: ownership(1), is_active: false, is_deleted: false, end_date: day(TRANSFER), closed_fee_terms: TERMS });
    expect(all[1]).toMatchObject({ representative_owner_user_id: OWNER.khadija, representative_person_id: PERSON.khadija, start_date: day(TRANSFER), end_date: null, is_active: true, origin: "RECORDED", closed_fee_terms: null });
    expect(await expectOneOfEach(1)).toBe(OWNER.khadija);
    // The same fee row, re-pointed: its id, its terms and its updated_at are as they were.
    expect(await feeRows(1)).toEqual([{ ...feeBefore, mandate_id: all[1].id }]);

    const pm = { mandateImplemented: true, mandate: { endedMandateIds: [mandate(1)], openedMandateId: all[1].id, periodApportionment: "WHOLE_PERIOD" } };
    expect(out.body.data.listeners.pm).toMatchObject(pm);
    const [audit] = await q<{ new_data: { listeners: { pm: unknown } } }>(`SELECT new_data FROM audit_log WHERE entity_type = 'UNIT' AND entity_id = $1`, unit(1));
    expect(audit.new_data.listeners.pm).toMatchObject(pm);
  });

  it("the handover leaves the Mandates that POST /units/:unitId/ownerships leaves for the same change of Owner", async () => {
    await seedUnit(1);
    await seedSale(1, "khadija");
    await seedUnit(2);
    expect((await handOver(1, "khadija")).statusCode).toBe(200);
    expect((await call(h.createOwnershipForUnit, { unitId: unit(2) }, { ownerId: OWNER.khadija, startDate: TRANSFER })).statusCode).toBe(201);
    const shape = async (n: number) => {
      const ids = new Map([...(await q<{ id: string }>(`SELECT id FROM ownership WHERE unit_id = $1 ORDER BY start_date`, unit(n)))].map((o, i) => [o.id, i]));
      const rows = await mandatesOf(n);
      const [fee] = await feeRows(n);
      return { mandates: rows.map(({ id: _id, ownership_id, ...rest }) => ({ ...rest, ownership: ids.get(ownership_id!) })), feeRowOn: rows.findIndex((m) => m.id === fee.mandate_id) };
    };
    expect(await shape(1)).toEqual(await shape(2));
  });

  it("the Company sells its own Unit: its Mandate closes on the transfer day and the buyer's opens", async () => {
    await seedUnit(1, true);
    await insert("pm_management_mandates", { id: mandate(1), company_id: C, unit_id: unit(1), start_date: day("2024-01-01"), is_active: true, is_deleted: false, origin: "RECORDED", fees_are_assumed: false });
    await seedSale(1, "khadija", COMPANY_SELF);
    const out = await handOver(1, "khadija", { to: "none" });
    expect(out.statusCode, JSON.stringify(out.body)).toBe(200);
    expect(await expectOneOfEach(1)).toBe(OWNER.khadija);
    expect((await mandatesOf(1))[0]).toMatchObject({ id: mandate(1), ownership_id: null, is_active: false, is_deleted: false, end_date: day(TRANSFER) });
    expect(out.body.data.listeners.pm.mandate.endedMandateIds).toEqual([mandate(1)]);
  });

  it("joint buyers (#228): 200 as before, and the Mandate and its fee row are left on the seller's ended Ownership", async () => {
    await seedUnit(1);
    await seedSale(1, "khadija");
    await insert("assoc_associations", { id: ASSOCIATION, company_id: C, name: "Block B" });
    await insert("assoc_units", { id: hexId(0x2a6), company_id: C, association_id: ASSOCIATION, unit_id: unit(1), effective_from: day("2024-01-01"), effective_to: null });
    const before = { mandates: await mandatesOf(1), fees: await feeRows(1) };
    const out = await handOver(1, "khadija", {
      to: "assoc",
      associationId: ASSOCIATION,
      residualShareHolder: PERSON.khadija,
      buyers: [{ personId: PERSON.khadija, parts: 2 }, { personId: PERSON.fadumo, parts: 1 }],
    });
    expect(out.statusCode, JSON.stringify(out.body)).toBe(200);
    expect((await activeOwnerships(1)).map((o) => o.owner_id)).toEqual([OWNER.khadija, OWNER.fadumo]);
    expect({ mandates: await mandatesOf(1), fees: await feeRows(1) }).toEqual(before);
    expect(out.body.data.listeners.pm.mandate).toMatchObject({ endedMandateIds: [], openedMandateId: null });
  });

  it("a Unit an earlier handover left on the seller is put right by the next ownership write: the owner's start date saved again, unchanged", async () => {
    await seedUnit(1);
    await raw.$executeRawUnsafe(`UPDATE ownership SET is_active = false, end_date = $1 WHERE id = $2`, day(TRANSFER), ownership(1));
    const bought = hexId(0x2eff);
    await insert("ownership", { id: bought, company_id: C, unit_id: unit(1), owner_id: OWNER.khadija, person_id: PERSON.khadija, start_date: day(TRANSFER), is_active: true, is_deleted: false, owner_share: 10000 });
    expect((await openMandates(1)).map((m) => m.ownership_id)).toEqual([ownership(1)]);
    const out = await call(h.updateOwnership, { ownershipId: bought }, { startDate: TRANSFER });
    expect(out.statusCode, JSON.stringify(out.body)).toBe(200);
    expect(await expectOneOfEach(1)).toBe(OWNER.khadija);
    expect((await mandatesOf(1))[0]).toMatchObject({ id: mandate(1), is_active: false, end_date: day(TRANSFER), closed_fee_terms: TERMS });
  });

  it("moves no money: the money checksum of every table, the rent credited, the Service Fee and the Owner Invoices, before and after", async () => {
    await seedUnit(1);
    await seedSale(1, "khadija");
    const collect = (referenceId: string) =>
      prisma.$transaction((tx) => ledger.postOwnerRentCollection(tx, { companyId: C, unitId: unit(1), rentAmount: 500, referenceType: "PAYMENT", referenceId }));
    const bill = (month: string) => invoices.generateOwnerInvoices({ companyId: C, month, scope: null });

    const novemberRent = await collect(hexId(0x2901));
    const november = await bill("2026-11");

    const moneyBefore = await moneyChecksums();
    const rowsBefore = await everyRow();
    expect((await handOver(1, "khadija")).statusCode).toBe(200);
    const moneyAfter = await moneyChecksums();
    const changed = changedTables(rowsBefore, await everyRow());
    record("f210-no-money-moved", { moneyBefore, moneyAfter, changed });
    expect(moneyAfter).toEqual(moneyBefore);

    const decemberRent = await collect(hexId(0x2902));
    const december = await bill("2026-12");
    // 8% of 500, and the 12.50 Cleaning fee, on either side of the handover.
    expect(novemberRent).toEqual({ ownerId: OWNER.nimco, rent: 500, fees: 52.5 });
    expect(decemberRent).toEqual({ ownerId: OWNER.khadija, rent: 500, fees: 52.5 });
    expect(november.created.map((i) => [i.ownerName, i.totalAmount])).toEqual([["nimco", 40]]);
    expect(december.created.map((i) => [i.ownerName, i.totalAmount])).toEqual([["khadija", 40]]);
    const ledgerRows = await q<{ owner_id: string; type: string; amount: number }>(`SELECT owner_id, type::text, amount FROM owner_ledger_transaction WHERE type IN ('RENT_INCOME','SERVICE_FEE','OTHER_FEE') ORDER BY reference_id, type::text`);
    const month = (owner_id: string) => [{ owner_id, type: "OTHER_FEE", amount: 12.5 }, { owner_id, type: "RENT_INCOME", amount: 500 }, { owner_id, type: "SERVICE_FEE", amount: 40 }];
    expect(ledgerRows.map((r) => ({ ...r, amount: Math.abs(r.amount) }))).toEqual([...month(OWNER.nimco), ...month(OWNER.khadija)]);
    // Last: without #210 the money above is the same, and only this list is shorter.
    expect(changed).toEqual(["audit_log", "core_unit_events", "ownership", "pm_management_mandates", "pm_rental_units", "sales_inventory_items", "unit_fee_settings"]);
  });

  describe("serialised with other ownership writes", () => {
    /** The write that gave way was refused by name: never a 500. */
    const expectRefusedByName = (r: Res) => expect(r.statusCode, JSON.stringify(r.body)).toBe(409);

    for (const company of [false, true]) {
      const which = company ? "a Unit with no Owner and no Mandate on record" : "a Unit with an Owner and a Mandate";
      const seller = company ? COMPANY_SELF : PERSON.nimco;

      it(`${which}: a handover, then a change of Owner`, async () => {
        await seedUnit(1, company);
        await seedSale(1, "khadija", seller);
        const out = await race(raw, SCHEMA, () => handOver(1, "khadija"), () => create(1, "fadumo"));
        record(`f210-handover-then-create${company ? "-company" : ""}`, { ...out, ownerships: await activeOwnerships(1), mandates: await mandatesOf(1) });
        if (!out.a.ok || !out.b.ok) throw new Error(JSON.stringify(out));
        expect(out.a.value.statusCode, JSON.stringify(out.a.value.body)).toBe(200);
        if (out.b.value.statusCode !== 201) expectRefusedByName(out.b.value);
        expect(await expectOneOfEach(1)).toBe(out.b.value.statusCode === 201 ? OWNER.fadumo : OWNER.khadija);
      });

      it(`${which}: a change of Owner, then a handover`, async () => {
        await seedUnit(1, company);
        await seedSale(1, "khadija", seller);
        const out = await race(raw, SCHEMA, () => create(1, "fadumo"), () => handOver(1, "khadija"));
        record(`f210-create-then-handover${company ? "-company" : ""}`, { ...out, ownerships: await activeOwnerships(1), mandates: await mandatesOf(1) });
        if (!out.a.ok || !out.b.ok) throw new Error(JSON.stringify(out));
        expect(out.a.value.statusCode, JSON.stringify(out.a.value.body)).toBe(201);
        expectRefusedByName(out.b.value);
        expect(await expectOneOfEach(1)).toBe(OWNER.fadumo);
        // Nothing of the refused handover stayed: the Unit is still in sales.
        expect(await q(`SELECT 1 FROM sales_inventory_items WHERE unit_id = $1 AND effective_to IS NULL`, unit(1))).toHaveLength(1);
      });

      it(`${which}: two handovers`, async () => {
        await seedUnit(1, company);
        await seedSale(1, "khadija", seller);
        await seedSale(1, "fadumo", seller);
        const out = await race(raw, SCHEMA, () => handOver(1, "khadija"), () => handOver(1, "fadumo"));
        record(`f210-two-handovers${company ? "-company" : ""}`, { ...out, ownerships: await activeOwnerships(1), mandates: await mandatesOf(1) });
        if (!out.a.ok || !out.b.ok) throw new Error(JSON.stringify(out));
        expect(out.a.value.statusCode, JSON.stringify(out.a.value.body)).toBe(200);
        expectRefusedByName(out.b.value);
        expect(await expectOneOfEach(1)).toBe(OWNER.khadija);
      });
    }

    it("a handover and each other ownership write started together, three times each", async () => {
      const others: Array<[string, (n: number) => Promise<Res>]> = [
        ["create", (n) => create(n, "fadumo")],
        ["assignment", (n) => call(h.upsertUnitAssignment, { unitId: unit(n) }, { ownerId: OWNER.fadumo, startDate: "2026-12-01" })],
        ["bulk", (n) => call(h.bulkAssignUnitsToOwner, { ownerId: OWNER.fadumo }, { unitIds: [unit(n)], startDate: "2026-12-01", confirmReassign: true })],
        ["bootstrap", (n) => call(h.bootstrapOwnerForUnit, { unitId: unit(n) }, { name: "Deeqa", email: `deeqa${n}.owner@hamarhomes.test`, password: "a-test-password", startDate: "2026-12-01" })],
        ["handover", (n) => handOver(n, "fadumo")],
      ];
      const rounds: unknown[] = [];
      let n = 0;
      for (const [name, other] of others) {
        for (let i = 0; i < 3; i++) {
          n += 1;
          await seedUnit(n);
          await seedSale(n, "khadija");
          if (name === "handover") await seedSale(n, "fadumo");
          const [a, b] = await Promise.all([handOver(n, "khadija"), other(n)]);
          rounds.push({ name, i, handover: [a.statusCode, a.body.code ?? a.body.error], other: [b.statusCode, b.body.code ?? b.body.error] });
        }
      }
      record("f210-started-together", { rounds });
      for (let k = 1; k <= n; k++) await expectOneOfEach(k);
      // The bootstrap's own catch-all answers a refused Mandate 500 (issue #207's bindings, MANDATE_RACE); every other write names it.
      for (const r of rounds as Array<{ name: string; handover: [number, string]; other: [number, string] }>) {
        expect([200, 409], JSON.stringify(r)).toContain(r.handover[0]);
        expect([200, 201, 409, ...(r.name === "bootstrap" ? [500] : [])], JSON.stringify(r)).toContain(r.other[0]);
      }
    });
  });
});
