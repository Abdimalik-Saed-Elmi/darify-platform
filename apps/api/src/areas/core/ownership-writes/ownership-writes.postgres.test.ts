/**
 * #207 (P3 M05; plan phase-3/02 section 2 item e): EVERY MONEY 2xx OF THE FIFTEEN OWNERSHIP WRITES, ON A REAL POSTGRESQL.
 *
 * The write comparator cannot send these (a body that names a row by id; a bcrypt hash with a random salt; a closed
 * sale the fixture does not hold - bindings.ts ownershipBindings says which). Here each runs through the handler the
 * NestJS controllers are handed (ownershipWriteHandlers, unitOwnerWriteHandlers), over the process's real client
 * (src/lib/prisma.ts, SUKAAN_DB=postgres), and what it must leave in the money tables is read back with SQL:
 *
 *   - an Ownership opened (POST /ownerships, the assignment PUT, the bootstrap, the bulk): the old Ownership ended, the
 *     old Management Mandate CLOSED WITH ITS FEE TERMS FROZEN (closed_fee_terms), a new Mandate following the new
 *     Owner, and the Unit's fee row re-pointed to it with its terms unchanged;
 *   - an Ownership ended or deleted (PUT, DELETE, the assignment's clear): its Mandate closed, the terms frozen;
 *   - the fee terms written (PUT /fee-settings) on the open Mandate's row, and owner ruling 6: a percentage above 100
 *     answers 400 and writes nothing;
 *   - the handover of a let Unit: the seller's Ownership ended on the transfer day, the buyer's begun, and the open Mandate
 *     STAYING on the seller's ended Ownership: today's behaviour, pinned (#210, ported as-is by owner ruling 17 Dec).
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (registered in scripts/suite-shards.js
 * POSTGRES_SUITES). Makes and drops its own schema, `m05_own_2xx_<pid>`.
 */
import bcrypt from "bcryptjs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { dropScratchSchema, hexId, insertRow, makeScratchSchema, PG_URL, type Raw } from "@/test-support/pg-race";

const SCHEMA = `m05_own_2xx_${process.pid}`;
const C = hexId(0xc07);
const NOW = new Date("2026-12-17T10:00:00.000Z");
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const ADMIN = hexId(0xad7);
const BUILDING = hexId(0xb07);
const unit = (n: number) => hexId(0xa700 + n);
const OWNER = { nimco: hexId(0xd700), khadija: hexId(0xd701), fadumo: hexId(0xd702) };
const PERSON = { nimco: hexId(0xd710), khadija: hexId(0xd711), fadumo: hexId(0xd712), buyer: hexId(0xd713) };
const ownership = (n: number) => hexId(0xe700 + n);
const mandate = (n: number) => hexId(0xf700 + n);
const feeRow = (n: number) => hexId(0xf800 + n);
const TERMS = { serviceFeeType: "PERCENTAGE", serviceFeeValue: 8, additionalFees: [{ name: "Cleaning", type: "FIXED", value: 12.5 }] };
const TABLES = ["company", "user", "core_persons", "building", "unit", "ownership", "pm_management_mandates", "unit_fee_settings", "core_unit_events", "audit_log",
  "sales_inventory_items", "sales_listings", "sales_deals", "pm_rental_units", "pm_building_attachments", "platform_entitlements"];

let raw: Raw;
let prisma: import("@prisma/client").PrismaClient;
type Handler = (req: unknown, res: unknown) => Promise<unknown>;
let h: Record<string, Handler>;

type Res = { statusCode: number; body: Record<string, unknown> };
const call = async (fn: Handler, params: Record<string, string>, body: unknown): Promise<Res> => {
  const res = {
    statusCode: 200,
    body: {} as Record<string, unknown>,
    status(c: number) { this.statusCode = c; return this; },
    json(b: Record<string, unknown>) { this.body = b; return this; },
    setHeader() { return this; },
  };
  const req = { params, body, query: {}, headers: {}, ip: "127.0.0.1", get: () => undefined, header: () => undefined, user: { id: ADMIN, companyId: C, role: "ADMIN", email: "ahmed@gmail.com", name: "Ahmed" } };
  await fn(req, res);
  return { statusCode: res.statusCode, body: res.body };
};
const q = <T>(sql: string, ...v: unknown[]) => raw.$queryRawUnsafe<T[]>(sql, ...v);
const mandatesOf = (n: number) =>
  q<{ id: string; ownership_id: string | null; representative_owner_user_id: string | null; is_active: boolean; is_deleted: boolean; end_date: Date | null; closed_fee_terms: unknown }>(
    `SELECT id, ownership_id, representative_owner_user_id, is_active, is_deleted, end_date, closed_fee_terms FROM pm_management_mandates WHERE unit_id = $1 ORDER BY start_date, created_at`, unit(n));
const openMandate = async (n: number) => (await mandatesOf(n)).filter((m) => m.is_active && !m.is_deleted);
const feeRowsOf = (n: number) =>
  q<{ mandate_id: string | null; service_fee_type: string; service_fee_value: number; additional_fees: unknown }>(
    `SELECT mandate_id, service_fee_type::text, service_fee_value, additional_fees FROM unit_fee_settings WHERE unit_id = $1 AND NOT is_deleted`, unit(n));
const activeOwnershipsOf = (n: number) =>
  q<{ id: string; owner_id: string; end_date: Date | null }>(`SELECT id, owner_id, end_date FROM ownership WHERE unit_id = $1 AND is_active AND NOT is_deleted`, unit(n));
/** The frozen terms of a closed Mandate, read as the pin froze them (key order is not compared: #195). */
const frozen = (m: { closed_fee_terms: unknown }) => (typeof m.closed_fee_terms === "string" ? JSON.parse(m.closed_fee_terms) : m.closed_fee_terms);

describe.skipIf(!PG_URL)("#207: the ownership writes' money 2xx, on a real PostgreSQL", { timeout: 180_000 }, () => {
  beforeAll(async () => {
    const made = await makeScratchSchema(SCHEMA);
    raw = made.raw;
    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.stubEnv("DATABASE_URL_POSTGRES", made.url);
    vi.resetModules();
    const { ownershipWriteHandlers } = await import("./ownership-writes.module");
    const { unitOwnerWriteHandlers } = await import("@/areas/pm/unit-owner-writes/unit-owner-writes.module");
    const { UNIT_HANDOVER_PORTS } = await import("@/routes/admin/unit/UnitHandover.Routes");
    h = { ...(ownershipWriteHandlers(UNIT_HANDOVER_PORTS) as unknown as Record<string, Handler>), ...(unitOwnerWriteHandlers as unknown as Record<string, Handler>) };
    prisma = (await import("@/lib/prisma")).default as unknown as typeof prisma;
  }, 180_000);

  afterAll(async () => {
    if (prisma) await prisma.$disconnect();
    await dropScratchSchema(raw, SCHEMA);
    vi.unstubAllEnvs();
  });

  beforeEach(async () => {
    for (const t of TABLES) await raw.$executeRawUnsafe(`TRUNCATE "${t}" CASCADE`);
    await insertRow(raw, SCHEMA, "company", { id: C, name: "Hamar Homes", is_deleted: false, is_active: true, timezone: "Africa/Mogadishu", currency: "USD", updated_at: NOW });
    await insertRow(raw, SCHEMA, "user", { id: ADMIN, company_id: C, email: "ahmed@gmail.com", name: "Ahmed", role: "ADMIN", is_active: true, is_deleted: false, updated_at: NOW });
    for (const k of ["nimco", "khadija", "fadumo"] as const) {
      await insertRow(raw, SCHEMA, "user", { id: OWNER[k], company_id: C, email: `${k}.owner@hamarhomes.test`, name: k, role: "PROPERTY_OWNER", is_active: true, is_deleted: false, updated_at: NOW });
      await insertRow(raw, SCHEMA, "core_persons", { id: PERSON[k], company_id: C, user_id: OWNER[k], kind: "INDIVIDUAL", origin: "RECORDED", is_company_self: false, name: k, email_needs_review: false, is_deleted: false, updated_at: NOW });
    }
    await insertRow(raw, SCHEMA, "core_persons", { id: PERSON.buyer, company_id: C, kind: "INDIVIDUAL", origin: "RECORDED", is_company_self: false, name: "Abdullahi Yusuf Warsame", email_needs_review: false, is_deleted: false, updated_at: NOW });
    await insertRow(raw, SCHEMA, "building", { id: BUILDING, company_id: C, name: "Hodan Towers", is_deleted: false, updated_at: NOW });
    // Units 1-4 owned by Nimco, each with an open Mandate and its fee row (TERMS); unit 5 the Company's own.
    for (const n of [1, 2, 3, 4, 5]) {
      await insertRow(raw, SCHEMA, "unit", { id: unit(n), company_id: C, building_id: BUILDING, unit_number: `30${n}`, floor_number: 3, is_deleted: false, updated_at: NOW });
      if (n === 5) continue;
      await insertRow(raw, SCHEMA, "ownership", { id: ownership(n), company_id: C, unit_id: unit(n), owner_id: OWNER.nimco, person_id: PERSON.nimco, start_date: day("2024-01-01"), is_active: true, is_deleted: false, owner_share: 10000, updated_at: NOW });
      await insertRow(raw, SCHEMA, "pm_management_mandates", { id: mandate(n), company_id: C, unit_id: unit(n), ownership_id: ownership(n), representative_owner_user_id: OWNER.nimco, representative_person_id: PERSON.nimco, start_date: day("2024-01-01"), is_active: true, is_deleted: false, origin: "RECORDED", fees_are_assumed: false, updated_at: NOW });
      await insertRow(raw, SCHEMA, "unit_fee_settings", { id: feeRow(n), company_id: C, unit_id: unit(n), mandate_id: mandate(n), service_fee_type: TERMS.serviceFeeType, service_fee_value: TERMS.serviceFeeValue, additional_fees: TERMS.additionalFees, is_deleted: false, updated_at: NOW });
    }
  }, 60_000);

  /** The old Mandate closed with TERMS frozen; one open Mandate following `owner`; the fee row on it, terms unchanged. */
  const expectMandateMovedTo = async (n: number, owner: string) => {
    const all = await mandatesOf(n);
    const old = all.find((m) => m.id === mandate(n))!;
    expect(old.is_active).toBe(false);
    expect(frozen(old)).toEqual(TERMS);
    const open = all.filter((m) => m.is_active);
    expect(open).toHaveLength(1);
    expect(open[0].representative_owner_user_id).toBe(owner);
    const active = await activeOwnershipsOf(n);
    expect(active.map((o) => o.owner_id)).toEqual([owner]);
    expect(open[0].ownership_id).toBe(active[0].id);
    const fees = await feeRowsOf(n);
    expect(fees).toHaveLength(1);
    expect(fees[0]).toMatchObject({ mandate_id: open[0].id, service_fee_type: "PERCENTAGE", service_fee_value: 8 });
  };
  const expectMandateClosed = async (n: number) => {
    const old = (await mandatesOf(n)).find((m) => m.id === mandate(n))!;
    expect(old.is_active).toBe(false);
    expect(frozen(old)).toEqual(TERMS);
  };

  it("POST /units/:unitId/ownerships: 201, the old Mandate closed with its terms frozen, a new one following the new Owner", async () => {
    const out = await call(h.createOwnershipForUnit, { unitId: unit(1) }, { ownerId: OWNER.khadija, startDate: "2026-12-01" });
    expect(out.statusCode, JSON.stringify(out.body)).toBe(201);
    await expectMandateMovedTo(1, OWNER.khadija);
  });

  it("PUT /ownerships/:ownershipId: 200, an end date is written to the Mandate, which stays open while the Ownership is active", async () => {
    const out = await call(h.updateOwnership, { ownershipId: ownership(2) }, { endDate: "2026-11-30" });
    expect(out.statusCode, JSON.stringify(out.body)).toBe(200);
    // planMandates (mandate-rules.ts): the Mandate takes the Ownership's dates and FOLLOWS ITS ACTIVE FLAG, "as rent does
    // today" - an end date alone, the Ownership still active, closes nothing and freezes nothing.
    const [m] = (await mandatesOf(2)).filter((x) => x.id === mandate(2));
    expect(m).toMatchObject({ is_active: true, is_deleted: false, end_date: day("2026-11-30"), closed_fee_terms: null });
    expect(await feeRowsOf(2)).toMatchObject([{ mandate_id: mandate(2) }]);
  });

  it("DELETE /ownerships/:ownershipId: 200, the Mandate closed with its terms frozen", async () => {
    const out = await call(h.deleteOwnership, { ownershipId: ownership(3) }, undefined);
    expect(out.statusCode, JSON.stringify(out.body)).toBe(200);
    await expectMandateClosed(3);
    expect(await activeOwnershipsOf(3)).toEqual([]);
  });

  it("PUT /units/:unitId/assignment: clear ends the Owner and closes the Mandate; an assignment moves it to the new Owner", async () => {
    const cleared = await call(h.upsertUnitAssignment, { unitId: unit(4) }, { clear: true });
    expect(cleared.statusCode, JSON.stringify(cleared.body)).toBe(200);
    await expectMandateClosed(4);
    const out = await call(h.upsertUnitAssignment, { unitId: unit(1) }, { ownerId: OWNER.fadumo, startDate: "2026-12-01" });
    expect(out.statusCode, JSON.stringify(out.body)).toBe(200);
    await expectMandateMovedTo(1, OWNER.fadumo);
  });

  it("PUT /units/:unitId/fee-settings: 200 on the open Mandate's row; ruling 6 - a percentage above 100 is 400 and writes nothing", async () => {
    const fees = [{ name: "Security", type: "PERCENTAGE", value: 2.5 }];
    const out = await call(h.upsertUnitFeeSettings, { unitId: unit(2) }, { serviceFeeType: "FIXED", serviceFeeValue: 25.5, additionalFees: fees });
    expect(out.statusCode, JSON.stringify(out.body)).toBe(200);
    expect(await feeRowsOf(2)).toMatchObject([{ mandate_id: mandate(2), service_fee_type: "FIXED", service_fee_value: 25.5, additional_fees: fees }]);
    const refused = await call(h.upsertUnitFeeSettings, { unitId: unit(2) }, { serviceFeeType: "PERCENTAGE", serviceFeeValue: 150 });
    expect(refused.statusCode).toBe(400);
    expect(await feeRowsOf(2)).toMatchObject([{ service_fee_type: "FIXED", service_fee_value: 25.5 }]);
    // The Company's own Unit: the terms open a Mandate for it.
    const whole = await call(h.upsertUnitFeeSettings, { unitId: unit(5) }, { serviceFeeType: "PERCENTAGE", serviceFeeValue: 100 });
    expect(whole.statusCode, JSON.stringify(whole.body)).toBe(200);
    const open = await openMandate(5);
    expect(open).toHaveLength(1);
    expect(await feeRowsOf(5)).toMatchObject([{ mandate_id: open[0].id, service_fee_type: "PERCENTAGE", service_fee_value: 100 }]);
  });

  it("POST /units/:unitId/owners/bootstrap: 201, the login's hash is the password's, and the Mandate follows the new Owner", async () => {
    const out = await call(h.bootstrapOwnerForUnit, { unitId: unit(1) }, { name: "Sahra Ali Duale", email: "sahra.owner@hamarhomes.test", password: "O1-bootstrap-pass", startDate: "2026-12-01" });
    expect(out.statusCode, JSON.stringify(out.body)).toBe(201);
    const [u] = await q<{ id: string; password: string; role: string }>(`SELECT id, password, role::text FROM "user" WHERE email = $1`, "sahra.owner@hamarhomes.test");
    expect(u.role).toBe("PROPERTY_OWNER");
    expect(await bcrypt.compare("O1-bootstrap-pass", u.password)).toBe(true);
    await expectMandateMovedTo(1, u.id);
  });

  it("POST /owners/:ownerId/ownerships/bulk: 409 UNITS_ALREADY_OWNED and nothing written; with confirmReassign, 200 and every Mandate moved", async () => {
    const body = { unitIds: [unit(1), unit(2)], startDate: "2026-12-01" };
    const refused = await call(h.bulkAssignUnitsToOwner, { ownerId: OWNER.khadija }, body);
    expect(refused.statusCode).toBe(409);
    expect(refused.body.code).toBe("UNITS_ALREADY_OWNED");
    expect((await mandatesOf(1)).map((m) => m.is_active)).toEqual([true]);
    const out = await call(h.bulkAssignUnitsToOwner, { ownerId: OWNER.khadija }, { ...body, confirmReassign: true });
    expect(out.statusCode, JSON.stringify(out.body)).toBe(200);
    await expectMandateMovedTo(1, OWNER.khadija);
    await expectMandateMovedTo(2, OWNER.khadija);
  });

  it("POST /units/:unitId/handover: a closed sale hands the Unit to its buyer on the transfer day, the Mandate staying on the seller (#210, ported as-is); a second is refused", async () => {
    await insertRow(raw, SCHEMA, "platform_entitlements", { id: hexId(0x5a1d), company_id: C, capability: "sales", source: "plan", status: "active", starts_on: day("2026-01-01"), updated_at: NOW });
    const item = hexId(0x5a1e);
    await insertRow(raw, SCHEMA, "sales_inventory_items", { id: item, company_id: C, unit_id: unit(4), effective_from: day("2026-11-01"), updated_at: NOW });
    const listing = hexId(0x5a1f);
    await insertRow(raw, SCHEMA, "sales_listings", { id: listing, company_id: C, sales_inventory_item_id: item, unit_id: unit(4), asking_price_minor: 9_500_000, currency: "USD", state: "SOLD", state_changed_at: day("2026-11-20"), updated_at: NOW });
    const deal = hexId(0x5a20);
    await insertRow(raw, SCHEMA, "sales_deals", { id: deal, company_id: C, listing_id: listing, unit_id: unit(4), buyer_person_id: PERSON.fadumo, seller_person_id: PERSON.nimco, state: "CLOSED", offer_price_minor: 9_000_000, agreed_price_minor: 9_000_000, currency: "USD", state_changed_at: day("2026-11-25"), updated_at: NOW });
    const body = { saleRef: deal, to: "pm", transferDate: "2026-11-30", buyers: [{ personId: PERSON.fadumo }] }; // a buyer with an owner login (R6-I-2)
    const out = await call(h.unitHandover, { unitId: unit(4) }, body);
    expect(out, JSON.stringify(out.body)).toMatchObject({ statusCode: 200 });
    const active = await activeOwnershipsOf(4);
    expect(active).toHaveLength(1);
    const [buyer] = await q<{ person_id: string; start_date: Date }>(`SELECT person_id, start_date FROM ownership WHERE id = $1`, active[0].id);
    expect(buyer).toMatchObject({ person_id: PERSON.fadumo, start_date: day("2026-11-30") });
    const [seller] = await q<{ end_date: Date | null }>(`SELECT end_date FROM ownership WHERE id = $1`, ownership(4));
    expect(seller.end_date).not.toBeNull();
    // #210 (owner ruling 17 Dec: ported AS-IS, fixed in its own PR): today's handover leaves the open Mandate on the
    // seller's ended Ownership - UnitHandover.Routes.ts wires makePmHandover(NO_MANDATE_YET) and transferOwnership
    // notifies no Ownership observer. This pins that, on PostgreSQL; the fix PR flips it to the buyer's Ownership.
    const open = await openMandate(4);
    expect(open).toHaveLength(1);
    expect(open[0].id).toBe(mandate(4));
    expect(open[0].ownership_id).toBe(ownership(4));
    expect(open[0].representative_owner_user_id).toBe(OWNER.nimco);
    expect((await call(h.unitHandover, { unitId: unit(4) }, body)).statusCode).toBeGreaterThanOrEqual(400);
  });
});
