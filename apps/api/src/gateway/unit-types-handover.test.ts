import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "fs";
import net from "net";
import path from "path";
import jwt from "jsonwebtoken";

/**
 * ISSUE #105 (P2-07): EVERY UNIT-TYPE ROUTE, ON BOTH MOUNTS - GET /unit-types, POST /unit-types, POST
 * /unit-types/bulk, and GET, PUT and DELETE /unit-types/:unitTypeId - ANSWERS EXACTLY WHAT EXPRESS ANSWERED, RAW
 * BYTES, AND LEAVES THE SAME ROWS.
 *
 * The shape of facilities-rest-handover.test.ts (#104). The reference is a RECORDING (ADR-057):
 * `__recordings__/unit-types.json` was written by THIS file at the pinned ref - the last commit with these twelve
 * registrations on Express - from the legacy app served directly, after checking that the gateway's fall-through
 * answered the same bytes:
 *
 *   P2_RECORD_UNIT_TYPES=1 npx vitest run src/gateway/unit-types-handover.test.ts
 *
 * Without the variable the gateway's answer to every scenario must equal its recording: status, every raw header
 * IN WIRE ORDER (only `Date` masked) and the body byte for byte - helmet, CORS, the shared rate limiter's headers,
 * authenticate's 401s, the writable-company 403 on a write and its pass-through on a read, the role 403s (BEFORE
 * any 400 - owner ruling 6 Dec), the manager-scope 403/404, the zod 400s, the 404s, the 409s, the bulk 207, the
 * legacy body parser's and path decoder's errors, and HEAD - and leave the same rows, audit rows included.
 *
 * THE MONEY TERM. UnitType.serviceChargeRate is the Management Charge rate resolveServiceChargeRate charges every
 * Unit of the type without an override. Every write scenario's rows include the unit types (the rate is a column);
 * the scenarios with a `readBack` then read an Owner's Units tab (GET /owners/:ownerId/units, still Express) on the
 * SAME database after the write, so the RESOLVED charge of each Unit - override, type rate, or none - is recorded
 * and replayed too. Date is frozen; a real JWT is minted per actor, so the REAL authenticate runs.
 *
 * PHASE 3 (#146, the owner's rulings of 7 Dec). The recording was re-taken at the pin 52ed5fba with ONE scenario
 * appended (#146 F1, a sub-cent PUT: pin branch p3/146-pin, 60c524e7); its 89 earlier entries are byte-identical.
 * Eleven scenarios now answer differently ON PURPOSE - the strict rate, the in-use delete, deleted names reusable in
 * a batch, one transaction per write and its audit row. They are listed in RULED with their ruling and their
 * hand-written answers and leave the byte replay; every other scenario still replays its recording unchanged.
 */
const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "unit-types-handover-secret-32chars-x";
  return { db: null as unknown as import("@/test-support/fake-prisma").FakePrisma };
});
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("whatsapp-web.js", () => {
  class Client {
    on() {
      return this;
    }
    async initialize() {
      throw new Error("no browser in the gateway test");
    }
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

import { FakePrisma } from "@/test-support/fake-prisma";
import { comparable, send, startArms, type Arms, type RawAnswer, type RawRequest } from "@/test-support/gateway-arms";

const RECORDING = path.join(__dirname, "__recordings__", "unit-types.json");
const RECORD = process.env.P2_RECORD_UNIT_TYPES === "1";

const C = "665f0000000000000000c001";
const C_OFF = "665f0000000000000000c002";
const B = "665f0000000000000000b001";
const B_GONE = "665f0000000000000000b002";
const B_OFF = "665f0000000000000000b003";
const T_21 = "665f00000000000000007001";
const T_31 = "665f00000000000000007002";
const T_SHOP = "665f00000000000000007003";
const T_DELETED = "665f00000000000000007004";
const T_INACTIVE = "665f00000000000000007005";
const T_OTHER = "665f00000000000000007006";
const T_NONE = "665f000000000000000070ff";
const ORIGIN = "http://localhost:3000"; // on the legacy app's whitelist unconditionally
const users = {
  admin: { id: "665f0000000000000000a001", email: "admin@x.test", name: "Ayan", role: "ADMIN", companyId: C },
  adminNoCompany: { id: "665f0000000000000000a002", email: "nocompany@x.test", name: "Nur", role: "ADMIN", companyId: null },
  adminOff: { id: "665f0000000000000000a003", email: "off@x.test", name: "Omar", role: "ADMIN", companyId: C_OFF },
  manager: { id: "665f0000000000000000a004", email: "manager@x.test", name: "Hassan", role: "MANAGER", companyId: C },
  managerUnassigned: { id: "665f0000000000000000a005", email: "unassigned@x.test", name: "Hodan", role: "MANAGER", companyId: C },
  managerGone: { id: "665f0000000000000000a006", email: "gone@x.test", name: "Guled", role: "MANAGER", companyId: C },
  managerOff: { id: "665f0000000000000000a007", email: "moff@x.test", name: "Muna", role: "MANAGER", companyId: C_OFF },
  tenant: { id: "665f0000000000000000a008", email: "tenant@x.test", name: "Tahliil", role: "TENANT", companyId: C },
  global: { id: "665f0000000000000000a009", email: "global@x.test", name: "Gacal", role: "GLOBAL_ADMIN", companyId: null },
  owner: { id: "665f0000000000000000a00a", email: "owner@x.test", name: "Faadumo", role: "PROPERTY_OWNER", companyId: C },
};
type Actor = keyof typeof users;

function fresh() {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Demo", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  h.db.seed("company", { id: C_OFF, name: "Switched off", currency: "USD", timezone: "Africa/Mogadishu", isActive: false, isDeleted: false });
  for (const u of Object.values(users)) h.db.seed("user", { ...u, phone: null, password: "x", isDeleted: false, isActive: true, createdAt: new Date("2026-11-01T00:00:00.000Z") });
  h.db.seed("building", { id: B, companyId: C, name: "Waberi Heights", isDeleted: false, isActive: true });
  h.db.seed("building", { id: B_GONE, companyId: C, name: "Demolished", isDeleted: true, isActive: false });
  h.db.seed("building", { id: B_OFF, companyId: C_OFF, name: "Switched-off Tower", isDeleted: false, isActive: true });
  h.db.seed("staffAssignment", { id: "665f00000000000000005a01", companyId: C, userId: users.manager.id, buildingId: B, role: "MANAGER", isActive: true, isDeleted: false });
  h.db.seed("staffAssignment", { id: "665f00000000000000005a02", companyId: C, userId: users.managerGone.id, buildingId: B_GONE, role: "MANAGER", isActive: true, isDeleted: false });
  h.db.seed("staffAssignment", { id: "665f00000000000000005a03", companyId: C_OFF, userId: users.managerOff.id, buildingId: B_OFF, role: "MANAGER", isActive: true, isDeleted: false });
  const at = new Date("2026-11-02T00:00:00.000Z");
  const type = (id: string, companyId: string, name: string, rate: number | null, extra: Record<string, unknown> = {}) =>
    h.db.seed("unitType", { id, companyId, name, rooms: null, bathrooms: null, laundryRooms: null, kitchens: null, unitSizeSm: null, serviceChargeRate: rate, isActive: true, isDeleted: false, createdAt: at, updatedAt: at, ...extra });
  type(T_21, C, "2+1", 20, { rooms: 2, bathrooms: 1 });
  type(T_31, C, "3+1", 30, { rooms: 3, bathrooms: 2, unitSizeSm: 120.5 });
  type(T_SHOP, C, "Shop", 15);
  type(T_DELETED, C, "Old Type", 9, { isDeleted: true, isActive: false });
  type(T_INACTIVE, C, "Penthouse", null, { isActive: false });
  type(T_OTHER, C_OFF, "Other Company Type", 50);
  // The Owner's four Units: a 2+1, a Shop, a 3+1 with its own override (OVERRIDE wins), and one with no catalogue type (NONE).
  const units: Array<[string, string, string | null, number | null]> = [
    ["665f00000000000000009001", "A1", T_21, null],
    ["665f00000000000000009002", "S1", T_SHOP, null],
    ["665f00000000000000009003", "B1", T_31, 99],
    ["665f00000000000000009004", "X1", null, null],
  ];
  for (const [id, unitNumber, unitTypeId, override] of units) {
    h.db.seed("unit", { id, companyId: C, buildingId: B, unitNumber, floorNumber: 1, unitType: unitTypeId ? "2+1" : "Other", unitTypeId, isDeleted: false });
    h.db.seed("rentalProfile", { companyId: C, unitId: id, status: "AVAILABLE", monthlyRent: 400, serviceChargeOverride: override });
    h.db.seed("ownership", { companyId: C, unitId: id, ownerId: users.owner.id, startDate: new Date("2026-08-10T00:00:00.000Z"), endDate: null, isActive: true, isDeleted: false });
  }
}

const SECRET = () => process.env.JWT_SECRET_KEY as string;
function token(actor: Actor, kind: "valid" | "expired" | "bad-signature" = "valid"): string {
  const u = users[actor];
  const payload = { id: u.id, email: u.email, role: u.role, companyId: u.companyId ?? undefined };
  if (kind === "expired") return jwt.sign({ ...payload, exp: Math.floor(Date.now() / 1000) - 60 }, SECRET());
  return jwt.sign(payload, kind === "bad-signature" ? "another-secret-entirely-not-the-arms" : SECRET(), { expiresIn: "1h" });
}

type Scenario = {
  name: string;
  actor?: Actor | null;
  token?: "valid" | "expired" | "bad-signature";
  method: string;
  path: string;
  headers?: Record<string, string>;
  json?: unknown;
  raw?: string;
  contentType?: string;
  faultOn?: string;
  /** After the request, on the same database: the Owner's Units tab on this mount, as the scenario's actor (#105: the resolved Management Charge). */
  readBack?: boolean;
};
const A = "/api/v1/admin/unit-types";
const M = "/api/v1/manager/unit-types";
const long = (n: number) => "N".repeat(n);

/** In order. Do not reorder: the rate limiter's headers count every request before each one (a read-back counts too). */
const SCENARIOS: Scenario[] = [
  // ---- GET /unit-types
  { name: "admin GET list 200, allowed Origin: helmet + CORS on the real request", actor: "admin", method: "GET", path: A, headers: { origin: ORIGIN } },
  { name: "admin GET list 200, search in the name, case-insensitive", actor: "admin", method: "GET", path: `${A}?search=SHO` },
  { name: "admin GET list 200, active only", actor: "admin", method: "GET", path: `${A}?isActive=true` },
  { name: "admin GET list 200, inactive only", actor: "admin", method: "GET", path: `${A}?isActive=false` },
  { name: "admin GET list 200, page 2 of 2", actor: "admin", method: "GET", path: `${A}?page=2&limit=2` },
  { name: "admin GET list 400, isActive not true or false", actor: "admin", method: "GET", path: `${A}?isActive=yes` },
  { name: "admin GET list 400, limit over 100", actor: "admin", method: "GET", path: `${A}?limit=101` },
  { name: "admin GET list 400, page 0", actor: "admin", method: "GET", path: `${A}?page=0` },
  { name: "admin GET list, a bracketed query key: the legacy app's qs parser makes it an object", actor: "admin", method: "GET", path: `${A}?search[$ne]=x` },
  { name: "admin GET list 400, user has no company", actor: "adminNoCompany", method: "GET", path: A },
  { name: "admin GET list 200, company switched off: a read passes requireWritableCompany", actor: "adminOff", method: "GET", path: A },
  { name: "GET list 401 no token, allowed Origin", actor: null, method: "GET", path: A, headers: { origin: ORIGIN } },
  { name: "GET list 401 expired token", actor: "admin", token: "expired", method: "GET", path: A },
  { name: "GET list 403 role MANAGER on the admin mount", actor: "manager", method: "GET", path: A },
  { name: "GET list 403 role PROPERTY_OWNER on the admin mount", actor: "owner", method: "GET", path: A },
  { name: "HEAD list 200: Express answers HEAD from the GET route", actor: "admin", method: "HEAD", path: A },
  { name: "HEAD list 401 no token: HEAD passes the guards too", actor: null, method: "HEAD", path: A },
  { name: "manager GET list 200", actor: "manager", method: "GET", path: `${M}?search=1` },
  { name: "manager GET list 403 MANAGER_NO_BUILDING", actor: "managerUnassigned", method: "GET", path: M },
  { name: "manager GET list 404 BUILDING_NOT_FOUND", actor: "managerGone", method: "GET", path: M },
  { name: "manager GET list 403 role ADMIN on the manager mount", actor: "admin", method: "GET", path: M },
  // ---- GET /unit-types/:unitTypeId
  { name: "admin GET one 200", actor: "admin", method: "GET", path: `${A}/${T_31}`, headers: { origin: ORIGIN } },
  { name: "admin GET one 200, an inactive one", actor: "admin", method: "GET", path: `${A}/${T_INACTIVE}` },
  { name: "admin GET one 404, soft-deleted", actor: "admin", method: "GET", path: `${A}/${T_DELETED}` },
  { name: "admin GET one 404, another company's", actor: "admin", method: "GET", path: `${A}/${T_OTHER}` },
  { name: "admin GET one 404, no such id", actor: "admin", method: "GET", path: `${A}/${T_NONE}` },
  { name: "admin GET one, the segment 'bulk' is an id to GET", actor: "admin", method: "GET", path: `${A}/bulk` },
  { name: "admin GET one, a malformed percent-escape in the id: the path decoder's error", actor: "admin", method: "GET", path: `${A}/%E0%A4%A` },
  { name: "HEAD one 401 no token", actor: null, method: "HEAD", path: `${A}/${T_21}` },
  { name: "manager GET one 200", actor: "manager", method: "GET", path: `${M}/${T_SHOP}` },
  // ---- POST /unit-types
  { name: "admin POST 201 every field, numbers as strings, allowed Origin", actor: "admin", method: "POST", path: A, headers: { origin: ORIGIN }, json: { name: "  Studio  ", rooms: "1", bathrooms: 1, laundryRooms: 0, kitchens: 1, unitSizeSm: "35.5", serviceChargeRate: "12.345", isActive: false } },
  { name: "admin POST 201 name only: every number null, isActive true", actor: "admin", method: "POST", path: A, json: { name: "Loft" } },
  { name: "admin POST 201 a rate of true is stored as 1 (Express behaviour, reproduced)", actor: "admin", method: "POST", path: A, json: { name: "Bool Rate", serviceChargeRate: true } },
  { name: "admin POST 201 an empty-string rate is stored as null", actor: "admin", method: "POST", path: A, json: { name: "No Rate", serviceChargeRate: "" } },
  { name: "admin POST 201 sanitised text", actor: "admin", method: "POST", path: A, json: { name: "A & B's <Loft>" } },
  { name: "admin POST 201 behind a proxy: X-Forwarded-For decides the audit row's ipAddress", actor: "admin", method: "POST", path: A, headers: { "x-forwarded-for": "203.0.113.7" }, json: { name: "Proxied" } },
  { name: "admin POST 201 urlencoded body", actor: "admin", method: "POST", path: A, raw: "name=Form%20Type&serviceChargeRate=7.5", contentType: "application/x-www-form-urlencoded" },
  { name: "admin POST 409 a stored name", actor: "admin", method: "POST", path: A, json: { name: "2+1", serviceChargeRate: 1 } },
  { name: "admin POST 400 rate below 0", actor: "admin", method: "POST", path: A, json: { name: "Neg", serviceChargeRate: -1 } },
  { name: "admin POST 400 name over 100", actor: "admin", method: "POST", path: A, json: { name: long(101) } },
  { name: "admin POST 400 rooms not a whole number", actor: "admin", method: "POST", path: A, json: { name: "Half Room", rooms: 1.5 } },
  { name: "admin POST 400 body an array", actor: "admin", method: "POST", path: A, json: ["Loft"] },
  { name: "admin POST 500 malformed JSON answered by the legacy error middleware", actor: "admin", method: "POST", path: A, raw: '{"name": ', contentType: "application/json" },
  { name: "admin POST 500 the audit write fails after the row", actor: "admin", method: "POST", path: A, json: { name: "Half Written", serviceChargeRate: 33 }, faultOn: "auditLog" },
  { name: "admin POST 403 company switched off (COMPANY_DISABLED)", actor: "adminOff", method: "POST", path: A, json: { name: "Off" } },
  { name: "POST 403 role TENANT on the admin mount, before the invalid body's 400", actor: "tenant", method: "POST", path: A, json: { name: 42 } },
  { name: "manager POST 201", actor: "manager", method: "POST", path: M, json: { name: "Manager Type", serviceChargeRate: 18 } },
  { name: "manager POST 403 MANAGER_NO_BUILDING, before the invalid body's 400", actor: "managerUnassigned", method: "POST", path: M, json: { name: 42 } },
  // ---- POST /unit-types/bulk
  { name: "admin POST bulk 201 two rows", actor: "admin", method: "POST", path: `${A}/bulk`, json: { items: [{ name: "Bulk A", serviceChargeRate: 10 }, { name: "  Bulk B  ", rooms: 2, serviceChargeRate: [5] }] } },
  { name: "admin POST bulk 207 one stored, one twice in the batch (case folded), one new", actor: "admin", method: "POST", path: `${A}/bulk`, json: { items: [{ name: "shop" }, { name: "Fresh" }, { name: "FRESH" }] } },
  { name: "admin POST bulk 409 only a soft-deleted type's name", actor: "admin", method: "POST", path: `${A}/bulk`, json: { items: [{ name: "Old Type" }] } },
  { name: "admin POST bulk 207 the audit write fails after the row: listed created AND failed", actor: "admin", method: "POST", path: `${A}/bulk`, json: { items: [{ name: "Half Bulk", serviceChargeRate: 7 }] }, faultOn: "auditLog" },
  { name: "admin POST bulk 400 no items", actor: "admin", method: "POST", path: `${A}/bulk`, json: { items: [] } },
  { name: "admin POST bulk 400 an item's rate below 0", actor: "admin", method: "POST", path: `${A}/bulk`, json: { items: [{ name: "Fine" }, { name: "Neg", serviceChargeRate: -1 }] } },
  { name: "manager POST bulk 201", actor: "manager", method: "POST", path: `${M}/bulk`, json: { items: [{ name: "Manager Bulk" }] } },
  { name: "manager POST bulk 403 role ADMIN on the manager mount", actor: "admin", method: "POST", path: `${M}/bulk`, json: { items: [] } },
  // ---- PUT /unit-types/:unitTypeId
  { name: "admin PUT 200 the 2+1 rate 20 -> 55.5, read back in the Owner's Units tab", actor: "admin", method: "PUT", path: `${A}/${T_21}`, headers: { origin: ORIGIN }, json: { serviceChargeRate: 55.5 }, readBack: true },
  { name: "admin PUT 200 the Shop rate cleared with an empty string, read back as NONE", actor: "admin", method: "PUT", path: `${A}/${T_SHOP}`, json: { serviceChargeRate: "" }, readBack: true },
  { name: "admin PUT 200 the 3+1 rate changed: its Unit's own override still wins", actor: "admin", method: "PUT", path: `${A}/${T_31}`, json: { serviceChargeRate: 0 }, readBack: true },
  { name: "admin PUT 200 every field, nulls written", actor: "admin", method: "PUT", path: `${A}/${T_31}`, json: { name: "  Three Bed  ", rooms: null, bathrooms: "3", laundryRooms: 1, kitchens: 2, unitSizeSm: null, isActive: false } },
  { name: "admin PUT 200 urlencoded body", actor: "admin", method: "PUT", path: `${A}/${T_21}`, raw: "name=Two%20Bed", contentType: "application/x-www-form-urlencoded" },
  { name: "admin PUT 400 empty body", actor: "admin", method: "PUT", path: `${A}/${T_21}`, json: {} },
  { name: "admin PUT 400 rate not a number", actor: "admin", method: "PUT", path: `${A}/${T_21}`, json: { serviceChargeRate: { n: 1 } } },
  { name: "admin PUT 409 rename onto another type's name", actor: "admin", method: "PUT", path: `${A}/${T_21}`, json: { name: "Shop" } },
  { name: "admin PUT 404 soft-deleted", actor: "admin", method: "PUT", path: `${A}/${T_DELETED}`, json: { name: "Revived" } },
  { name: "admin PUT 404 another company's", actor: "admin", method: "PUT", path: `${A}/${T_OTHER}`, json: { name: "Taken Over" } },
  { name: "admin PUT 500 the audit write fails after the change", actor: "admin", method: "PUT", path: `${A}/${T_21}`, json: { serviceChargeRate: 66 }, faultOn: "auditLog" },
  { name: "PUT 401 no token", actor: null, method: "PUT", path: `${A}/${T_21}`, json: { name: "No Token" } },
  { name: "PUT 403 role GLOBAL_ADMIN on the admin mount, before the invalid body's 400", actor: "global", method: "PUT", path: `${A}/${T_21}`, json: {} },
  { name: "manager PUT 200 the 2+1 rate, read back in the manager's Units tab", actor: "manager", method: "PUT", path: `${M}/${T_21}`, json: { serviceChargeRate: 21.25 }, readBack: true },
  { name: "manager PUT 403 company switched off", actor: "managerOff", method: "PUT", path: `${M}/${T_OTHER}`, json: { name: "x" } },
  // ---- DELETE /unit-types/:unitTypeId
  { name: "admin DELETE 200 the Shop type: its Units still charge its rate (T4), read back", actor: "admin", method: "DELETE", path: `${A}/${T_SHOP}`, headers: { origin: ORIGIN }, readBack: true },
  { name: "admin DELETE 200, a body is ignored", actor: "admin", method: "DELETE", path: `${A}/${T_INACTIVE}`, json: { name: "ignored" } },
  { name: "admin DELETE 404 already deleted", actor: "admin", method: "DELETE", path: `${A}/${T_DELETED}` },
  { name: "admin DELETE 404 another company's", actor: "admin", method: "DELETE", path: `${A}/${T_OTHER}` },
  { name: "admin DELETE 500 the audit write fails after the row is marked deleted", actor: "admin", method: "DELETE", path: `${A}/${T_21}`, faultOn: "auditLog" },
  { name: "admin DELETE 403 company switched off", actor: "adminOff", method: "DELETE", path: `${A}/${T_OTHER}` },
  { name: "DELETE 401 bad signature", actor: "admin", token: "bad-signature", method: "DELETE", path: `${A}/${T_21}` },
  { name: "manager DELETE 200", actor: "manager", method: "DELETE", path: `${M}/${T_31}` },
  { name: "manager DELETE 404 BUILDING_NOT_FOUND", actor: "managerGone", method: "DELETE", path: `${M}/${T_31}` },
  // ---- the edges of the paths
  { name: "trailing slash and upper case reach GET /unit-types", actor: "admin", method: "GET", path: "/API/v1/admin/Unit-Types/" },
  { name: "trailing slash and upper case reach POST /unit-types/bulk", actor: "admin", method: "POST", path: "/api/v1/ADMIN/unit-types/BULK/", json: { items: [{ name: "Odd Path" }] } },
  { name: "query string on PUT is ignored", actor: "admin", method: "PUT", path: `${A}/${T_21}?companyId=${C_OFF}`, json: { name: "Query" } },
  { name: "a malformed percent-escape on PUT: the path decoder's error after the guards", actor: "admin", method: "PUT", path: `${M}/%E0%A4%A`, json: { name: "x" } },
  { name: "preflight OPTIONS on /unit-types/:unitTypeId, allowed Origin", actor: null, method: "OPTIONS", path: `${A}/${T_21}`, headers: { origin: ORIGIN, "access-control-request-method": "PUT", "access-control-request-headers": "content-type,authorization" } },
  { name: "neighbour: POST /unit-types/:unitTypeId answers the legacy 404 after the guards", actor: "admin", method: "POST", path: `${A}/${T_21}`, json: { name: "x" } },
  { name: "neighbour: PATCH /unit-types/:unitTypeId answers the legacy 404", actor: "admin", method: "PATCH", path: `${A}/${T_21}`, json: { name: "x" } },
  { name: "neighbour: GET under /unit-types/:unitTypeId answers the legacy 404", actor: "admin", method: "GET", path: `${A}/${T_21}/units` },
  { name: "neighbour still on Express: GET /units", actor: "admin", method: "GET", path: "/api/v1/admin/units" },
  // #146 F1: a SUB-CENT rate on the update path, pinned on Express before Phase 3 refuses it - every PUT rate above
  // has at most two decimals, so a change to cent handling on PUT would otherwise pass. LAST, so every earlier
  // scenario's recording (the rate limiter's counters included) is unchanged.
  { name: "admin PUT 200 a sub-cent rate is stored as given (12.345), read back in the Owner's Units tab (#146 F1)", actor: "admin", method: "PUT", path: `${A}/${T_21}`, json: { serviceChargeRate: 12.345 }, readBack: true },
];

/**
 * THE OWNER-RULED SCENARIOS (#146, ruled 7 Dec; RUN.md section 4 and backlog rows 14-16; docs plans/phase-3/
 * 01-first-money-write.md section 3). On PostgreSQL, from Phase 3, these answer differently from the Express
 * recording ON PURPOSE. They leave the byte-for-byte replay: a recording taken on Express cannot be re-recorded for
 * a behaviour Express never had. Their expected answers are WRITTEN BY HAND here, named with their ruling, and
 * judged as the differences file judges a ruled write (scripts/owner-ruled-differences.json):
 *   - an entry whose scenario no longer differs from its recording FAILS (a revert must remove its entry);
 *   - an entry whose answer is not exactly the hand-written one FAILS (status, every body byte as JSON, the headers
 *     the recording has except the two computed from the body bytes, Content-Length and ETag);
 *   - an entry with no ruling FAILS; a name that is not a scenario FAILS.
 * `rows: "fixture"` = the write left NOTHING: every unit type and audit row exactly as fresh() seeded them (the
 * plant for backlog row 16: with the audit write failing, no row exists and no rate has changed). `readBack` = the
 * Owner's Units tab the ruled write leaves; "recorded" = unchanged from the recording.
 * Every scenario NOT named here still replays its recording unchanged.
 *
 * NOT HERE: "admin POST bulk 409 only a soft-deleted type's name" (#146 item 3). The batch now reads only live names,
 * as single create does, but this in-process fake enforces the MongoDB schema's @@unique([companyId, name]) over
 * EVERY row, so the create itself still meets P2002 and answers the recorded 409 byte for byte. The name is reusable
 * on PostgreSQL because its index covers live rows only (migrations-postgres/0002, unit_type_company_id_name_live_key);
 * that is proven on real PostgreSQL, not here (unit-type-transactions.postgres.test.ts and the write comparator).
 */
const STRICT_RATE = "Must be a number from 0 with at most two decimals";
const NOT_CENTS = { success: false, error: { serviceChargeRate: [STRICT_RATE] } };
const inUse = (n: number) => ({ success: false, error: `This unit type is used by ${n} unit${n === 1 ? "" : "s"}. Reassign ${n === 1 ? "it" : "them"} to another unit type first.`, code: "UNIT_TYPE_IN_USE", liveUnits: n });
type Ruled = { ruling: string; status: number; body: unknown; rows: "fixture"; readBack?: "recorded" | Record<string, Charge> };
const RULED: Record<string, Ruled> = {
  "admin POST 201 every field, numbers as strings, allowed Origin": { ruling: "7 Dec, #146 item 2, backlog 15: \"12.345\" is finer than a cent", status: 400, body: NOT_CENTS, rows: "fixture" },
  "admin POST 201 a rate of true is stored as 1 (Express behaviour, reproduced)": { ruling: "7 Dec, #146 item 2, backlog 15: true is not a rate", status: 400, body: NOT_CENTS, rows: "fixture" },
  "admin POST 500 the audit write fails after the row": { ruling: "7 Dec, #146 item 4, backlog 16: the row and its audit row are one transaction", status: 500, body: { success: false, error: "Failed to create unit type" }, rows: "fixture" },
  "admin POST bulk 201 two rows": { ruling: "7 Dec, #146 item 2, backlog 15: [5] is not a rate, and the batch is refused whole as before", status: 400, body: { success: false, error: { items: [STRICT_RATE] } }, rows: "fixture" },
  "admin POST bulk 207 the audit write fails after the row: listed created AND failed": {
    ruling: "7 Dec, #146 item 5, backlog 16: one transaction per item - the item is listed once, as failed, and leaves no row",
    status: 409,
    body: { success: false, data: { created: [], errors: [{ index: 0, name: "Half Bulk", error: "Failed to create this unit type" }] }, error: "Failed to create this unit type" },
    rows: "fixture",
  },
  // Same answer; only the rows differ, and only in this in-process fake: FakePrisma's update applies the rename BEFORE
  // its @@unique check throws P2002, so the recording shows "2+1" renamed to "Shop" beside a 409. A real database
  // changes nothing on either arm. The write's transaction now rolls the fake's half-write back.
  // NOT A CHANGE OF BEHAVIOUR, and therefore NOT an entry of scripts/owner-ruled-differences.json `writes`: on the
  // write comparator, with real databases on both arms, refuse-rename-onto-existing is a PRESERVED scenario of
  // PUT /unit-types/:unitTypeId and is judged identical (docs/findings/P3-02-unit-type-rulings/pin-vs-head). It stays
  // listed here only because this recording cannot be replayed past the fake's half-write.
  "admin PUT 409 rename onto another type's name": { ruling: "7 Dec, #146 item 4, backlog 16: the write is one transaction, so a refused rename leaves no change", status: 409, body: { success: false, error: "A unit type with this name already exists for your company." }, rows: "fixture" },
  "admin PUT 500 the audit write fails after the change": { ruling: "7 Dec, #146 item 4, backlog 16: no rate changes without its audit row", status: 500, body: { success: false, error: "Failed to update unit type" }, rows: "fixture" },
  "admin DELETE 200 the Shop type: its Units still charge its rate (T4), read back": { ruling: "7 Dec, #146 item 1, backlog 14: a type live Units use is not deleted (S1)", status: 409, body: inUse(1), rows: "fixture", readBack: "recorded" },
  "admin DELETE 500 the audit write fails after the row is marked deleted": { ruling: "7 Dec, #146 item 1, backlog 14: the 2+1 is used by A1, refused before any write", status: 409, body: inUse(1), rows: "fixture" },
  "manager DELETE 200": { ruling: "7 Dec, #146 item 1, backlog 14: the 3+1 is used by B1", status: 409, body: inUse(1), rows: "fixture" },
  "admin PUT 200 a sub-cent rate is stored as given (12.345), read back in the Owner's Units tab (#146 F1)": {
    ruling: "7 Dec, #146 item 2, backlog 15: 12.345 is finer than a cent; the 2+1 keeps 20",
    status: 400,
    body: NOT_CENTS,
    rows: "fixture",
    readBack: {
      A1: { amount: 20, source: "UNIT_TYPE", override: null, unitTypeRate: 20 },
      S1: { amount: 15, source: "UNIT_TYPE", override: null, unitTypeRate: 15 },
      B1: { amount: 99, source: "OVERRIDE", override: 99, unitTypeRate: 30 },
      X1: { amount: null, source: "NONE", override: null, unitTypeRate: null },
    },
  },
};
/** The headers computed from the body bytes: a ruled answer's body is not the recorded one, so these are not compared. */
const BODY_DERIVED_HEADERS = new Set(["content-length", "etag"]);
const headersBut = (headers: unknown) => (headers as Array<[string, string]>).filter(([n]) => !BODY_DERIVED_HEADERS.has(n.toLowerCase()));

function request(s: Scenario): RawRequest {
  const headers: Record<string, string | number> = { ...(s.headers ?? {}) };
  if (s.actor) headers.authorization = `Bearer ${token(s.actor, s.token)}`;
  let body: string | undefined;
  if (s.json !== undefined) {
    body = JSON.stringify(s.json);
    headers["content-type"] = "application/json";
  } else if (s.raw !== undefined) {
    body = s.raw;
    headers["content-type"] = s.contentType ?? "application/json";
  }
  if (body !== undefined) headers["content-length"] = Buffer.byteLength(body);
  return { method: s.method, path: s.path, headers, body };
}
/** The Owner's Units tab on the scenario's mount, as its actor: each Unit's resolved Management Charge. */
function readBackRequest(s: Scenario): RawRequest {
  const mount = s.path.startsWith(M) ? "manager" : "admin";
  return { method: "GET", path: `/api/v1/${mount}/owners/${users.owner.id}/units?limit=50`, headers: { authorization: `Bearer ${token(s.actor as Actor)}` } };
}

type Recorded = { name: string; request: { method: string; path: string }; answer: ReturnType<typeof comparable>; readBack?: ReturnType<typeof comparable>; rows: unknown };
const rowsOf = async () => ({
  unitTypes: await h.db.asGlobalClient.unitType.findMany({ orderBy: { id: "asc" } }),
  auditLogs: await h.db.asGlobalClient.auditLog.findMany({ orderBy: { id: "asc" } }),
});

type Run = { answer: RawAnswer; readBack?: RawAnswer; rows: unknown };
async function run(base: string, s: Scenario): Promise<Run> {
  fresh();
  if (s.faultOn) h.db.failOn.add(s.faultOn);
  const answer = await send(base, request(s));
  h.db.failOn.clear();
  const readBack = s.readBack ? await send(base, readBackRequest(s)) : undefined;
  return { answer, readBack, rows: await rowsOf() };
}

let arms: Arms;
const realConnect = net.Socket.prototype.connect;
const gatewayAnswers: Run[] = [];
const legacyAnswers: Run[] = [];
/** The unit types and audit rows exactly as fresh() seeds them: what a ruled write that writes nothing leaves. */
let fixtureRows: unknown;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-07T09:00:00.000Z") });
  vi.spyOn(process, "uptime").mockReturnValue(42);
  net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
    const first = Array.isArray(args[0]) ? (args[0] as unknown[])[0] : args[0];
    const opts = (typeof first === "object" && first ? first : {}) as { host?: string; path?: string };
    const host = opts.host ?? (typeof args[1] === "string" ? (args[1] as string) : undefined);
    const loopback = !!opts.path || (!!host && ["127.0.0.1", "localhost", "::1"].includes(host));
    if (!loopback) {
      process.nextTick(() => this.destroy(new Error(`network refused in the gateway test: ${host ?? "unknown"}`)));
      return this;
    }
    return (realConnect as (...a: unknown[]) => net.Socket).apply(this, args);
  } as typeof net.Socket.prototype.connect;
  (await import("@/routes/books-module-ports")).registerBooksModulePorts();
  const { createLegacyExpressApp } = await import("@/legacy-express-app");
  const { createGateway } = await import("@/gateway/create-gateway");
  arms = await startArms(() => createLegacyExpressApp().app as never, (legacy) => createGateway(legacy, { logger: false }));
  // One pass per arm, in order, so each arm's rate limiter sees exactly the sequence the recording saw.
  for (const s of SCENARIOS) gatewayAnswers.push(await run(arms.after, s));
  for (const s of SCENARIOS) legacyAnswers.push(await run(arms.before, s));
  fresh();
  fixtureRows = await rowsOf();
}, 240_000);

afterAll(async () => {
  await arms?.close();
  net.Socket.prototype.connect = realConnect;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const at = (name: string) => {
  const i = SCENARIOS.findIndex((s) => s.name === name);
  if (i < 0) throw new Error(`no scenario ${name}`);
  return i;
};
const status = (name: string) => gatewayAnswers[at(name)].answer.status;
const body = (name: string) => JSON.parse(gatewayAnswers[at(name)].answer.body.toString("utf8") || "null");
const names = (name: string) => (body(name).data as Array<{ name: string }>).map((t) => t.name);
type UnitTypeRow = { id: string; name: string; isDeleted: boolean; isActive: boolean; serviceChargeRate: number | null; rooms: number | null };
const typesAfter = (name: string) => (gatewayAnswers[at(name)].rows as { unitTypes: UnitTypeRow[] }).unitTypes;
const auditsAfter = (name: string) => (gatewayAnswers[at(name)].rows as { auditLogs: Array<{ action: string; entityId: string; ipAddress?: string }> }).auditLogs;
type Charge = { amount: number | null; source: string; override: number | null; unitTypeRate: number | null };
const charges = (name: string) => {
  const rb = gatewayAnswers[at(name)].readBack;
  if (!rb) throw new Error(`${name} has no read-back`);
  const data = JSON.parse(rb.body.toString("utf8")).data as Array<{ unit: { unitNumber: string }; serviceCharge: Charge }>;
  return Object.fromEntries(data.map((d) => [d.unit.unitNumber, d.serviceCharge]));
};

describe("#105: every unit-type route through the gateway answers its Express recording, byte for byte", () => {
  it.runIf(RECORD)("RECORDING at the pinned ref: the legacy app answers, and the gateway's fall-through answered the same bytes", () => {
    for (let i = 0; i < SCENARIOS.length; i++) {
      expect(comparable(gatewayAnswers[i].answer), SCENARIOS[i].name).toEqual(comparable(legacyAnswers[i].answer));
      if (SCENARIOS[i].readBack) expect(comparable(gatewayAnswers[i].readBack!), SCENARIOS[i].name).toEqual(comparable(legacyAnswers[i].readBack!));
      expect(gatewayAnswers[i].rows, SCENARIOS[i].name).toEqual(legacyAnswers[i].rows);
    }
    const recorded: Recorded[] = SCENARIOS.map((s, i) => {
      const r = request(s);
      return {
        name: s.name,
        request: { method: r.method, path: r.path },
        answer: comparable(legacyAnswers[i].answer),
        ...(s.readBack ? { readBack: comparable(legacyAnswers[i].readBack!) } : {}),
        rows: JSON.parse(JSON.stringify(legacyAnswers[i].rows)),
      };
    });
    fs.mkdirSync(path.dirname(RECORDING), { recursive: true });
    fs.writeFileSync(RECORDING, JSON.stringify({ $comment: "Written by unit-types-handover.test.ts with P2_RECORD_UNIT_TYPES=1 at the pinned ref (the last commit with GET/POST /unit-types, POST /unit-types/bulk and GET/PUT/DELETE /unit-types/:unitTypeId on Express, both mounts). Raw answers of the legacy app served directly - and, after a write marked readBack, the Owner's Units tab on the same database; Date masked; bodies base64.", scenarios: recorded }, null, 2) + "\n");
  });

  it.skipIf(RECORD)("every scenario NOT owner-ruled: the gateway's raw answer, its read-back and the rows it left equal the recording", () => {
    const recording = JSON.parse(fs.readFileSync(RECORDING, "utf8")) as { scenarios: Recorded[] };
    expect(recording.scenarios.map((r) => r.name)).toEqual(SCENARIOS.map((s) => s.name));
    for (let i = 0; i < SCENARIOS.length; i++) {
      const rec = recording.scenarios[i];
      if (RULED[rec.name]) continue; // judged by the next test
      const got = comparable(gatewayAnswers[i].answer);
      expect({ name: rec.name, status: got.status, headers: got.headers, body: Buffer.from(got.body, "base64").toString("utf8") }).toEqual({
        name: rec.name,
        status: rec.answer.status,
        headers: rec.answer.headers,
        body: Buffer.from(rec.answer.body, "base64").toString("utf8"),
      });
      expect(got, rec.name).toEqual(rec.answer);
      if (SCENARIOS[i].readBack) expect(comparable(gatewayAnswers[i].readBack!), `${rec.name} (read-back)`).toEqual(rec.readBack);
      expect(JSON.parse(JSON.stringify(gatewayAnswers[i].rows)), rec.name).toEqual(rec.rows);
    }
  });

  it.skipIf(RECORD)("every OWNER-RULED scenario (#146): still differs from its recording, and answers exactly its hand-written answer", () => {
    const recording = JSON.parse(fs.readFileSync(RECORDING, "utf8")) as { scenarios: Recorded[] };
    const names = SCENARIOS.map((s) => s.name);
    for (const [name, ruled] of Object.entries(RULED)) {
      expect(names, `ruled entry "${name}" names no scenario`).toContain(name);
      expect(ruled.ruling, `ruled entry "${name}" has no ruling`).toMatch(/^7 Dec, #146 item [1-5], backlog 1[456]: /);
      const i = at(name);
      const rec = recording.scenarios[i];
      const got = comparable(gatewayAnswers[i].answer);
      // Refusal 2: an entry that no longer differs from the recording fails - a revert must remove its entry.
      const differs =
        got.status !== rec.answer.status ||
        got.body !== rec.answer.body ||
        JSON.stringify(JSON.parse(JSON.stringify(gatewayAnswers[i].rows))) !== JSON.stringify(rec.rows) ||
        (rec.readBack !== undefined && JSON.stringify(comparable(gatewayAnswers[i].readBack!)) !== JSON.stringify(rec.readBack));
      expect(differs, `${name}: no longer differs from the Express recording`).toBe(true);
      // Refusal 3: it differs in exactly the ruled way.
      expect(got.status, name).toBe(ruled.status);
      expect(JSON.parse(Buffer.from(got.body, "base64").toString("utf8")), name).toEqual(ruled.body);
      expect(headersBut(got.headers), `${name} (headers but Content-Length and ETag)`).toEqual(headersBut(rec.answer.headers));
      if (ruled.readBack === "recorded") expect(comparable(gatewayAnswers[i].readBack!), `${name} (read-back)`).toEqual(rec.readBack);
      else if (ruled.readBack) expect(charges(name), `${name} (read-back)`).toEqual(ruled.readBack);
      if (ruled.rows === "fixture") {
        // Nothing written: no row, no rate changed, no audit row (backlog row 16's plant reads here).
        expect(JSON.parse(JSON.stringify(gatewayAnswers[i].rows)), `${name} (rows)`).toEqual(JSON.parse(JSON.stringify(fixtureRows)));
      }
    }
  });

  it("the scenarios answer what they are named for (so a recording of the wrong thing cannot pass)", () => {
    expect(names("admin GET list 200, allowed Origin: helmet + CORS on the real request")).toEqual(["2+1", "3+1", "Penthouse", "Shop"]);
    expect(names("admin GET list 200, search in the name, case-insensitive")).toEqual(["Shop"]);
    expect(names("admin GET list 200, active only")).toEqual(["2+1", "3+1", "Shop"]);
    expect(names("admin GET list 200, inactive only")).toEqual(["Penthouse"]);
    expect(names("admin GET list 200, page 2 of 2")).toEqual(["Penthouse", "Shop"]);
    for (const n of ["admin GET list 400, isActive not true or false", "admin GET list 400, limit over 100", "admin GET list 400, page 0", "admin GET list 400, user has no company"]) expect(status(n), n).toBe(400);
    expect(names("admin GET list 200, company switched off: a read passes requireWritableCompany")).toEqual(["Other Company Type"]);
    expect(body("GET list 401 expired token").code).toBe("TOKEN_EXPIRED");
    expect(body("GET list 403 role MANAGER on the admin mount").code).toBe("INSUFFICIENT_PERMISSIONS");
    expect(status("HEAD list 200: Express answers HEAD from the GET route")).toBe(200);
    expect(gatewayAnswers[at("HEAD list 200: Express answers HEAD from the GET route")].answer.body.length).toBe(0);
    expect(status("HEAD list 401 no token: HEAD passes the guards too")).toBe(401);
    expect(names("manager GET list 200")).toEqual(["2+1", "3+1"]);
    expect(body("manager GET list 403 MANAGER_NO_BUILDING").code).toBe("MANAGER_NO_BUILDING");
    expect(body("manager GET list 404 BUILDING_NOT_FOUND").code).toBe("BUILDING_NOT_FOUND");
    expect(body("admin GET one 200").data).toMatchObject({ id: T_31, name: "3+1", serviceChargeRate: 30 });
    for (const n of ["admin GET one 404, soft-deleted", "admin GET one 404, another company's", "admin GET one 404, no such id"]) expect(body(n), n).toEqual({ success: false, error: "Unit type not found" });
    expect(status("manager GET one 200")).toBe(200);

    // #146 item 2 (ruled): "12.345" and true are refused; "" is still null and a form body's "7.5" still 7.5.
    expect(body("admin POST 201 every field, numbers as strings, allowed Origin")).toEqual(NOT_CENTS);
    expect(body("admin POST 201 name only: every number null, isActive true").data).toMatchObject({ rooms: null, serviceChargeRate: null, isActive: true });
    expect(body("admin POST 201 a rate of true is stored as 1 (Express behaviour, reproduced)")).toEqual(NOT_CENTS);
    expect(body("admin POST 201 an empty-string rate is stored as null").data.serviceChargeRate).toBeNull();
    expect(body("admin POST 201 sanitised text").data.name).toBe("A &amp; B&#x27;s &lt;Loft&gt;");
    expect(auditsAfter("admin POST 201 behind a proxy: X-Forwarded-For decides the audit row's ipAddress")[0].ipAddress).toBe("203.0.113.7");
    expect(body("admin POST 201 urlencoded body").data).toMatchObject({ name: "Form Type", serviceChargeRate: 7.5 });
    expect(body("admin POST 409 a stored name")).toEqual({ success: false, error: "A unit type with this name already exists for your company." });
    expect(body("admin POST 400 rate below 0")).toEqual({ success: false, error: { serviceChargeRate: ["Must be 0 or more"] } });
    for (const n of ["admin POST 400 name over 100", "admin POST 400 rooms not a whole number", "admin POST 400 body an array"]) expect(status(n), n).toBe(400);
    expect(body("admin POST 500 the audit write fails after the row")).toEqual({ success: false, error: "Failed to create unit type" });
    // #146 item 4 (ruled): one transaction - the failing audit write leaves no row.
    expect(typesAfter("admin POST 500 the audit write fails after the row").find((t) => t.name === "Half Written")).toBeUndefined();
    expect(body("admin POST 403 company switched off (COMPANY_DISABLED)")).toMatchObject({ code: "COMPANY_READ_ONLY", reason: "COMPANY_DISABLED" });
    expect(body("POST 403 role TENANT on the admin mount, before the invalid body's 400").code).toBe("INSUFFICIENT_PERMISSIONS");
    expect(status("manager POST 201")).toBe(201);
    expect(body("manager POST 403 MANAGER_NO_BUILDING, before the invalid body's 400").code).toBe("MANAGER_NO_BUILDING");

    // #146 item 2 (ruled): [5] is not a rate, so the batch is refused whole, as any item's bad field refuses it.
    expect(body("admin POST bulk 201 two rows")).toEqual({ success: false, error: { items: [STRICT_RATE] } });
    expect(body("admin POST bulk 207 one stored, one twice in the batch (case folded), one new")).toMatchObject({
      success: true,
      message: "Created 1 unit type; 2 failed",
      data: { errors: [{ index: 0, name: "shop", error: "A unit type with this name already exists for your company." }, { index: 2, name: "FRESH", error: "Duplicate name in this batch (same as row 2)" }] },
    });
    expect(status("admin POST bulk 207 one stored, one twice in the batch (case folded), one new")).toBe(207);
    // #146 item 3: the batch reads live names only now, but this fake's index is MongoDB's (every row), so the create
    // still meets P2002 here - see RULED's note. PostgreSQL's live-row index makes it 201 there.
    expect(status("admin POST bulk 409 only a soft-deleted type's name")).toBe(409);
    expect(body("admin POST bulk 409 only a soft-deleted type's name")).toMatchObject({ success: false, data: { created: [] }, error: "A unit type with this name already exists for your company." });
    // #146 item 5 (ruled): one transaction per item - the item whose audit write fails is listed once, as failed, with no row.
    const half = body("admin POST bulk 207 the audit write fails after the row: listed created AND failed");
    expect(status("admin POST bulk 207 the audit write fails after the row: listed created AND failed")).toBe(409);
    expect(half.data.created).toEqual([]);
    expect(half.data.errors).toEqual([{ index: 0, name: "Half Bulk", error: "Failed to create this unit type" }]);
    expect(typesAfter("admin POST bulk 207 the audit write fails after the row: listed created AND failed").find((t) => t.name === "Half Bulk")).toBeUndefined();
    expect(status("admin POST bulk 400 no items")).toBe(400);
    expect(status("admin POST bulk 400 an item's rate below 0")).toBe(400);
    expect(status("manager POST bulk 201")).toBe(201);
    expect(body("manager POST bulk 403 role ADMIN on the manager mount").code).toBe("INSUFFICIENT_PERMISSIONS");

    // THE MONEY TERM, READ BACK: each Unit's resolved Management Charge after the write.
    expect(charges("admin PUT 200 the 2+1 rate 20 -> 55.5, read back in the Owner's Units tab")).toEqual({
      A1: { amount: 55.5, source: "UNIT_TYPE", override: null, unitTypeRate: 55.5 },
      S1: { amount: 15, source: "UNIT_TYPE", override: null, unitTypeRate: 15 },
      B1: { amount: 99, source: "OVERRIDE", override: 99, unitTypeRate: 30 },
      X1: { amount: null, source: "NONE", override: null, unitTypeRate: null },
    });
    expect(charges("admin PUT 200 the Shop rate cleared with an empty string, read back as NONE").S1).toEqual({ amount: null, source: "NONE", override: null, unitTypeRate: null });
    expect(charges("admin PUT 200 the 3+1 rate changed: its Unit's own override still wins").B1).toEqual({ amount: 99, source: "OVERRIDE", override: 99, unitTypeRate: 0 });
    expect(charges("manager PUT 200 the 2+1 rate, read back in the manager's Units tab").A1).toEqual({ amount: 21.25, source: "UNIT_TYPE", override: null, unitTypeRate: 21.25 });
    // #146 item 1 (ruled): the Shop is not deleted while S1 uses it, so S1 still charges its rate - as a live type now.
    expect(charges("admin DELETE 200 the Shop type: its Units still charge its rate (T4), read back").S1).toEqual({ amount: 15, source: "UNIT_TYPE", override: null, unitTypeRate: 15 });

    expect(body("admin PUT 200 every field, nulls written").data).toMatchObject({ name: "Three Bed", rooms: null, bathrooms: 3, unitSizeSm: null, isActive: false, serviceChargeRate: 30 });
    expect(body("admin PUT 200 urlencoded body").data.name).toBe("Two Bed");
    expect(body("admin PUT 400 empty body")).toEqual({ success: false, error: {} });
    expect(status("admin PUT 400 rate not a number")).toBe(400);
    expect(body("admin PUT 409 rename onto another type's name")).toEqual({ success: false, error: "A unit type with this name already exists for your company." });
    expect(status("admin PUT 404 soft-deleted")).toBe(404);
    expect(status("admin PUT 404 another company's")).toBe(404);
    // #146 item 4 (ruled): one transaction - the failing audit write leaves the rate as it was.
    expect(body("admin PUT 500 the audit write fails after the change")).toEqual({ success: false, error: "Failed to update unit type" });
    expect(typesAfter("admin PUT 500 the audit write fails after the change").find((t) => t.id === T_21)?.serviceChargeRate).toBe(20);
    expect(auditsAfter("admin PUT 500 the audit write fails after the change")).toEqual([]);
    // #146 item 2 (ruled), F1: a sub-cent rate on PUT is refused and the 2+1 keeps 20.
    const subCent = "admin PUT 200 a sub-cent rate is stored as given (12.345), read back in the Owner's Units tab (#146 F1)";
    expect(body(subCent)).toEqual(NOT_CENTS);
    expect(typesAfter(subCent).find((t) => t.id === T_21)?.serviceChargeRate).toBe(20);
    expect(status("PUT 401 no token")).toBe(401);
    expect(body("PUT 403 role GLOBAL_ADMIN on the admin mount, before the invalid body's 400").code).toBe("INSUFFICIENT_PERMISSIONS");
    expect(body("manager PUT 403 company switched off").reason).toBe("COMPANY_DISABLED");

    // #146 item 1 (ruled): a type live Units use is refused 409 with their number, and nothing is written.
    expect(body("admin DELETE 200 the Shop type: its Units still charge its rate (T4), read back")).toEqual(inUse(1));
    expect(typesAfter("admin DELETE 200 the Shop type: its Units still charge its rate (T4), read back").find((t) => t.id === T_SHOP)).toMatchObject({ isDeleted: false, isActive: true, serviceChargeRate: 15 });
    expect(auditsAfter("admin DELETE 200 the Shop type: its Units still charge its rate (T4), read back")).toEqual([]);
    expect(status("admin DELETE 200, a body is ignored")).toBe(200);
    expect(status("admin DELETE 404 already deleted")).toBe(404);
    expect(status("admin DELETE 404 another company's")).toBe(404);
    expect(body("admin DELETE 500 the audit write fails after the row is marked deleted")).toEqual(inUse(1));
    expect(typesAfter("admin DELETE 500 the audit write fails after the row is marked deleted").find((t) => t.id === T_21)?.isDeleted).toBe(false);
    expect(status("admin DELETE 403 company switched off")).toBe(403);
    expect(body("DELETE 401 bad signature").code).toBe("INVALID_TOKEN");
    expect(body("manager DELETE 200")).toEqual(inUse(1));
    expect(body("manager DELETE 404 BUILDING_NOT_FOUND").code).toBe("BUILDING_NOT_FOUND");

    expect(status("trailing slash and upper case reach GET /unit-types")).toBe(200);
    expect(status("trailing slash and upper case reach POST /unit-types/bulk")).toBe(201);
    expect(body("query string on PUT is ignored").data).toMatchObject({ id: T_21, companyId: C, name: "Query" });
    expect(status("preflight OPTIONS on /unit-types/:unitTypeId, allowed Origin")).toBe(204);
    expect(body("neighbour: POST /unit-types/:unitTypeId answers the legacy 404 after the guards").error).toBe("Route not found");
    expect(status("neighbour still on Express: GET /units")).toBe(200);
  });
});

describe("#105: the routes left Express - nothing is live twice", () => {
  it.skipIf(RECORD)("the legacy app alone answers its 404 to every moved route on both mounts; the gateway's router holds the Nest routes", () => {
    for (const name of [
      "admin GET list 200, allowed Origin: helmet + CORS on the real request",
      "admin GET one 200",
      "admin POST 201 name only: every number null, isActive true",
      "admin POST bulk 201 two rows",
      "admin PUT 200 every field, nulls written",
      "admin DELETE 200, a body is ignored",
      "manager GET list 200",
      "manager GET one 200",
      "manager POST 201",
      "manager POST bulk 201",
      "manager DELETE 200",
    ]) {
      expect(legacyAnswers[at(name)].answer.status, name).toBe(404);
      expect(JSON.parse(legacyAnswers[at(name)].answer.body.toString("utf8")).error, name).toBe("Route not found");
    }
    const stack = (arms.gateway.getHttpAdapter().getInstance() as { router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> } }).router.stack;
    const routes = stack.filter((l) => l.route).map((l) => `${Object.keys(l.route!.methods).join(",")} ${l.route!.path}`);
    const want: string[] = [];
    for (const mount of ["admin", "manager"]) {
      want.push(`get /api/v1/${mount}/unit-types`, `post /api/v1/${mount}/unit-types`, `post /api/v1/${mount}/unit-types/bulk`);
      for (const verb of ["get", "put", "delete"]) want.push(`${verb} /api/v1/${mount}/unit-types/:unitTypeId`);
    }
    expect(routes).toEqual(expect.arrayContaining(want));
  });
});

describe("#105: the rate limiter counts Nest-routed and legacy requests in one window", () => {
  it("after the scenarios, list reads meet the 429 at the request number the recording met it", async () => {
    let n = SCENARIOS.length + SCENARIOS.filter((s) => s.readBack).length;
    let last: RawAnswer | null = null;
    for (;;) {
      n++;
      fresh();
      last = await send(arms.after, request({ name: "rate", actor: "admin", method: "GET", path: A }));
      if (last.status === 429) break;
      expect(n).toBeLessThan(150);
    }
    const answer = comparable(last);
    const recording = JSON.parse(fs.readFileSync(RECORDING, "utf8")) as { scenarios: Recorded[]; rateLimit?: { refusedAtRequest: number; answer: ReturnType<typeof comparable> } };
    if (RECORD) {
      recording.rateLimit = { refusedAtRequest: n, answer };
      fs.writeFileSync(RECORDING, JSON.stringify(recording, null, 2) + "\n");
    }
    expect({ refusedAtRequest: n, answer }).toEqual(recording.rateLimit);
    expect(last.body.toString("utf8")).toBe("Too many requests from this IP, please try again later.");
  }, 120_000);
});
