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
 *   - the handover of a let Unit: the seller's Ownership ended on the transfer day, the buyer's begun, and the Mandate
 *     moving to him with its fee terms (#210; unit-handover.postgres.test.ts holds the handover in full).
 *
 * OVER HTTP, through the NestJS gateway and the binder's own chains (src/routes/nest/binders/ownership.ts):
 *   - the pm write gate on the admin and manager assignment and fee-settings PUTs: 403 MODULE_DISABLED while pm is suspended;
 *   - three refusals the comparator excludes by name: owner-not-property-owner-400, owner-occupied-400, and
 *     manager-building-403 on the manager's bulk. Each refusal leaves every row of the tables it could write as it was;
 *   - one manager 2xx each of POST /ownerships, the bootstrap and the bulk, with its AuditLog rows read back.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (registered in scripts/suite-shards.js
 * POSTGRES_SUITES). Makes and drops its own schema, `m05_own_2xx_<pid>`.
 */
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { INestApplication } from "@nestjs/common";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { listen, send } from "@/test-support/gateway-arms";
import { dropScratchSchema, hexId, insertRow, makeScratchSchema, PG_URL, type Raw } from "@/test-support/pg-race";

// The gateway boots the whole legacy app behind it: no browser, and no shell command.
vi.mock("whatsapp-web.js", () => {
  class Client {
    on() { return this; }
    async initialize() { throw new Error("no browser in this test"); }
    async destroy() {}
    async logout() {}
  }
  class LocalAuth {}
  class MessageMedia {}
  return { Client, LocalAuth, MessageMedia, default: { Client, LocalAuth, MessageMedia } };
});
vi.mock("child_process", async (importActual) => {
  const actual = await importActual<typeof import("child_process")>();
  const execSync = () => Buffer.alloc(0);
  return { ...actual, execSync, default: { ...actual, execSync } };
});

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
  "sales_inventory_items", "sales_listings", "sales_deals", "pm_rental_units", "pm_building_attachments", "platform_entitlements", "staff_assignment", "lease", "pm_unit_letting_guards"];

let raw: Raw;
let prisma: import("@prisma/client").PrismaClient;
type Handler = (req: unknown, res: unknown) => Promise<unknown>;
let h: Record<string, Handler>;
const JWT_SECRET = "ownership-writes-test-secret-32-chars-min";
let gateway: INestApplication | undefined;
let server: Server | undefined;
let gatewayBase = "";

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
    vi.stubEnv("JWT_SECRET_KEY", JWT_SECRET);
    vi.resetModules();
    const { ownershipWriteHandlers } = await import("./ownership-writes.module");
    const { unitOwnerWriteHandlers } = await import("@/business/pm/unit-owner-writes/unit-owner-writes.module");
    const { UNIT_HANDOVER_PORTS } = await import("@/routes/unit-handover-ports");
    h = { ...(ownershipWriteHandlers(UNIT_HANDOVER_PORTS) as unknown as Record<string, Handler>), ...(unitOwnerWriteHandlers as unknown as Record<string, Handler>) };
    prisma = (await import("@/lib/prisma")).default as unknown as typeof prisma;
    (await import("@/routes/books-module-ports")).registerBooksModulePorts();
    const { createGatewayInput } = await import("@/routes/gateway-input");
    const { createGateway } = await import("@/gateway/create-gateway");
    gateway = await createGateway(createGatewayInput(), { logger: false });
    ({ server, base: gatewayBase } = await listen(gateway.getHttpAdapter().getInstance()));
  }, 180_000);

  afterAll(async () => {
    if (server) await new Promise<void>((r) => server!.close(() => r()));
    await gateway?.close();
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

  it("POST /units/:unitId/handover: a closed sale hands the Unit to its buyer on the transfer day, the Mandate moving to the buyer with its fee terms (#210); a second is refused", async () => {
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
    // #210: as every other change of Owner - the seller's Mandate closed with its terms frozen, the buyer's open, the fee row on it.
    await expectMandateMovedTo(4, OWNER.fadumo);
    expect((await call(h.unitHandover, { unitId: unit(4) }, body)).statusCode).toBeGreaterThanOrEqual(400);
  });

  // ------------------------------------------------------------------ over HTTP, through the gateway's real chains
  const MGR = { id: hexId(0xad8), email: "hassan.manager@hamarhomes.test", name: "Hassan", role: "MANAGER" };
  const ADMIN_USER = { id: ADMIN, email: "ahmed@gmail.com", name: "Ahmed", role: "ADMIN" };
  const OTHER_BUILDING = hexId(0xb08);
  const ELSEWHERE = unit(6); // in OTHER_BUILDING, which is not the manager's
  /** One request to the NestJS gateway: the binder's own chain - sign-in, role, manager scope, pm write gate - then the handler. */
  const http = async (actor: typeof MGR, method: string, path: string, body: unknown): Promise<Res> => {
    const token = jwt.sign({ id: actor.id, email: actor.email, role: actor.role, companyId: C }, JWT_SECRET, { expiresIn: "1h" });
    const answer = await send(gatewayBase, { method, path: `/api/v1${path}`, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) });
    return { statusCode: answer.status, body: JSON.parse(answer.body.toString("utf8") || "null") };
  };
  const seedManager = async () => {
    await insertRow(raw, SCHEMA, "user", { id: MGR.id, company_id: C, email: MGR.email, name: MGR.name, role: MGR.role, is_active: true, is_deleted: false, updated_at: NOW });
    await insertRow(raw, SCHEMA, "staff_assignment", { id: hexId(0x5aff), company_id: C, user_id: MGR.id, building_id: BUILDING, role: "MANAGER", is_active: true, is_deleted: false, updated_at: NOW });
    await insertRow(raw, SCHEMA, "building", { id: OTHER_BUILDING, company_id: C, name: "Bakara Plaza", is_deleted: false, updated_at: NOW });
    await insertRow(raw, SCHEMA, "unit", { id: ELSEWHERE, company_id: C, building_id: OTHER_BUILDING, unit_number: "G01", floor_number: 0, is_deleted: false, updated_at: NOW });
  };
  const seedPm = (status: "active" | "suspended") =>
    insertRow(raw, SCHEMA, "platform_entitlements", { id: hexId(0x9e1), company_id: C, capability: "pm", source: "plan", status, starts_on: day("2026-01-01"), updated_at: NOW });
  /** Every row of every table these writes touch, as text: equal before and after means nothing was written. */
  const everyRow = async () => {
    const out: Record<string, string[]> = {};
    for (const t of ["user", "core_persons", "unit", "ownership", "pm_management_mandates", "unit_fee_settings", "pm_unit_letting_guards", "core_unit_events", "audit_log"]) {
      out[t] = (await q<{ r: string }>(`SELECT to_jsonb(t)::text AS r FROM "${t}" t ORDER BY 1`)).map((x) => x.r);
    }
    return out;
  };
  type Audit = { action: string; entity_type: string; entity_id: string; old_data: unknown; new_data: Record<string, unknown>; description: string; metadata: unknown; company_id: string; user_id: string; user_name: string; user_email: string; user_role: string };
  const audits = () =>
    q<Audit>(`SELECT action, entity_type, entity_id, old_data, new_data, description, metadata, company_id, user_id, user_name, user_email, user_role FROM audit_log ORDER BY entity_type, entity_id`);
  const BY_MANAGER = { company_id: C, user_id: MGR.id, user_name: MGR.name, user_email: MGR.email, user_role: MGR.role };

  for (const [name, route, n, body] of [
    ["assignment", "assignment", 4, { clear: true }],
    ["fee-settings", "fee-settings", 2, { serviceFeeType: "FIXED", serviceFeeValue: 25.5 }],
  ] as const) {
    for (const [mount, user] of [["admin", ADMIN_USER], ["manager", MGR]] as const) it(`PUT /${mount}/units/:unitId/${name}: 403 MODULE_DISABLED with pm suspended, nothing written; the same request is 200 with pm active`, async () => {
      if (mount === "manager") await seedManager();
      await seedPm("suspended");
      const before = await everyRow();
      const refused = await http(user, "PUT", `/${mount}/units/${unit(n)}/${route}`, body);
      expect(refused, JSON.stringify(refused.body)).toMatchObject({ statusCode: 403, body: { code: "MODULE_DISABLED" } });
      expect(await everyRow()).toEqual(before);
      await raw.$executeRawUnsafe(`UPDATE platform_entitlements SET status = 'active' WHERE company_id = $1`, C);
      const allowed = await http(user, "PUT", `/${mount}/units/${unit(n)}/${route}`, body);
      expect(allowed.statusCode, JSON.stringify(allowed.body)).toBe(200);
    });
  }

  it("POST /units/:unitId/ownerships: 400 for an owner who is not a PROPERTY_OWNER, nothing written", async () => {
    const before = await everyRow();
    const out = await http(ADMIN_USER, "POST", `/admin/units/${unit(1)}/ownerships`, { ownerId: ADMIN, startDate: "2026-12-01" });
    expect(out).toEqual({ statusCode: 400, body: { success: false, error: "Owner must have the PROPERTY_OWNER role." } });
    expect(await everyRow()).toEqual(before);
  });

  it("PUT /units/:unitId/fee-settings: 400 for an owner-occupied Unit (its active Lease's occupant is the OWNER), nothing written; 200 once the occupant is a TENANT", async () => {
    await seedPm("active");
    await insertRow(raw, SCHEMA, "lease", { id: hexId(0x1ea5e), company_id: C, unit_id: unit(2), start_date: day("2026-01-01"), end_date: day("2026-12-31"), rent_amount: 0, currency: "USD", status: "ACTIVE", occupant_type: "OWNER", is_deleted: false, updated_at: NOW });
    const body = { serviceFeeType: "FIXED", serviceFeeValue: 25.5 };
    const before = await everyRow();
    const out = await http(ADMIN_USER, "PUT", `/admin/units/${unit(2)}/fee-settings`, body);
    expect(out).toEqual({ statusCode: 400, body: { success: false, error: "Fee settings apply to Rental units only (not owner-occupied)" } });
    expect(await everyRow()).toEqual(before);
    await raw.$executeRawUnsafe(`UPDATE lease SET occupant_type = 'TENANT' WHERE unit_id = $1`, unit(2));
    const allowed = await http(ADMIN_USER, "PUT", `/admin/units/${unit(2)}/fee-settings`, body);
    expect(allowed.statusCode, JSON.stringify(allowed.body)).toBe(200);
  });

  it("manager POST /owners/:ownerId/ownerships/bulk: 403 BUILDING_ACCESS_DENIED when one Unit is outside his Buildings, and no row written for any of them", async () => {
    await seedManager();
    const before = await everyRow();
    const out = await http(MGR, "POST", `/manager/owners/${OWNER.khadija}/ownerships/bulk`, { unitIds: [unit(1), ELSEWHERE], startDate: "2026-12-01", confirmReassign: true });
    expect(out).toEqual({ statusCode: 403, body: { success: false, error: "Building not in your assignments", code: "BUILDING_ACCESS_DENIED" } });
    expect(await everyRow()).toEqual(before);
  });

  it("manager POST /units/:unitId/ownerships: 201, and the audit row names him, the new Ownership and its Owner", async () => {
    await seedManager();
    const out = await http(MGR, "POST", `/manager/units/${unit(1)}/ownerships`, { ownerId: OWNER.khadija, startDate: "2026-12-01" });
    expect(out.statusCode, JSON.stringify(out.body)).toBe(201);
    await expectMandateMovedTo(1, OWNER.khadija);
    const [created] = await activeOwnershipsOf(1);
    const rows = await audits();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      ...BY_MANAGER, action: "CREATE", entity_type: "OWNERSHIP", entity_id: created.id, old_data: null,
      new_data: { id: created.id, unitId: unit(1), ownerId: OWNER.khadija, companyId: C, isActive: true },
      description: `Created ownership for unit ${unit(1)}`, metadata: { unitId: unit(1), ownerId: OWNER.khadija },
    });
  });

  it("manager PUT /ownerships/:ownershipId reopening the ended Ownership of an Owner he does not reach: 403, and no row written", async () => {
    await seedManager();
    // Fadumo once owned Unit 5; her Ownership ended, so she is neither an Owner of his Building now nor a new one.
    await insertRow(raw, SCHEMA, "ownership", { id: ownership(5), company_id: C, unit_id: unit(5), owner_id: OWNER.fadumo, person_id: PERSON.fadumo, start_date: day("2023-01-01"), end_date: day("2023-12-31"), is_active: false, is_deleted: false, owner_share: 10000, updated_at: NOW });
    const before = await everyRow();
    const out = await http(MGR, "PUT", `/manager/ownerships/${ownership(5)}`, { isActive: true, endDate: null });
    expect(out).toEqual({ statusCode: 403, body: { success: false, error: "Only an admin can link an owner of another building to a unit", code: "INSUFFICIENT_PERMISSIONS" } });
    expect(await everyRow()).toEqual(before);
    const admin = await http(ADMIN_USER, "PUT", `/admin/ownerships/${ownership(5)}`, { isActive: true, endDate: null });
    expect(admin.statusCode, JSON.stringify(admin.body)).toBe(200);
    expect(await activeOwnershipsOf(5)).toMatchObject([{ id: ownership(5), owner_id: OWNER.fadumo, end_date: null }]);
  });

  it("manager POST /units/:unitId/owners/bootstrap: 403 BUILDING_ACCESS_DENIED for a Unit outside his Buildings, and no row written (#208)", async () => {
    await seedManager();
    const before = await everyRow();
    const out = await http(MGR, "POST", `/manager/units/${ELSEWHERE}/owners/bootstrap`, { name: "Sahra Ali Duale", email: "sahra.owner@hamarhomes.test", password: "O1-bootstrap-pass", startDate: "2026-12-01" });
    expect(out).toEqual({ statusCode: 403, body: { success: false, error: "Building not in your assignments", code: "BUILDING_ACCESS_DENIED" } });
    expect(await everyRow()).toEqual(before);
  });

  it("manager POST /units/:unitId/owners/bootstrap: 201, one audit row for the login (no password in it) and one for the Ownership", async () => {
    await seedManager();
    const email = "sahra.owner@hamarhomes.test";
    const out = await http(MGR, "POST", `/manager/units/${unit(1)}/owners/bootstrap`, { name: "Sahra Ali Duale", email, password: "O1-bootstrap-pass", startDate: "2026-12-01" });
    expect(out.statusCode, JSON.stringify(out.body)).toBe(201);
    const [u] = await q<{ id: string }>(`SELECT id FROM "user" WHERE email = $1`, email);
    await expectMandateMovedTo(1, u.id);
    const [created] = await activeOwnershipsOf(1);
    const rows = await audits();
    expect(rows.map((r) => r.entity_type)).toEqual(["OWNERSHIP", "USER"]);
    expect(rows[0]).toMatchObject({
      ...BY_MANAGER, action: "CREATE", entity_id: created.id, new_data: { id: created.id, unitId: unit(1), ownerId: u.id },
      description: `Created ownership for unit ${unit(1)} (bootstrap)`, metadata: { unitId: unit(1), ownerId: u.id, bootstrap: true },
    });
    expect(rows[1]).toMatchObject({
      ...BY_MANAGER, action: "CREATE", entity_id: u.id, description: `Bootstrapped property owner ${email} for unit ${unit(1)}`,
      metadata: { unitId: unit(1), module: "admin-owners-bootstrap" },
    });
    expect(rows[1].new_data).toEqual({ id: u.id, name: "Sahra Ali Duale", email, role: "PROPERTY_OWNER", companyId: C });
  });

  it("manager POST /owners/:ownerId/ownerships/bulk: 200 in his own Building, and one audit row names every Unit, new Ownership and Owner replaced", async () => {
    await seedManager();
    const out = await http(MGR, "POST", `/manager/owners/${OWNER.khadija}/ownerships/bulk`, { unitIds: [unit(1), unit(5)], startDate: "2026-12-01", confirmReassign: true });
    expect(out.statusCode, JSON.stringify(out.body)).toBe(200);
    await expectMandateMovedTo(1, OWNER.khadija);
    const ids = [(await activeOwnershipsOf(1))[0].id, (await activeOwnershipsOf(5))[0].id];
    const rows = await audits();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      ...BY_MANAGER, action: "CREATE", entity_type: "OWNERSHIP", entity_id: OWNER.khadija,
      old_data: { reassigned: [{ unitId: unit(1), ownershipId: ownership(1), currentOwner: { id: OWNER.nimco } }] },
      description: "Bulk assigned 2 unit(s) to owner khadija (1 reassigned)", metadata: { ownerId: OWNER.khadija, module: "unit-assignment", bulk: true },
    });
    expect(rows[0].new_data).toEqual({ ownershipIds: ids, unitIds: [unit(1), unit(5)] });
  });
});
