import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import crypto from "crypto";
import fs from "fs";
import net from "net";
import path from "path";
import jwt from "jsonwebtoken";

/**
 * ISSUE #108 (P2-10): EVERY UNIT ROUTE - the six building-unit routes on their three registrations
 * (/admin/buildings/:buildingId/units, /admin/branches/:branchId/units, /manager/buildings/:buildingId/units) and
 * GET /units, GET /units/:unitId, POST /units/bulk-assign-type and the two picture uploads on both mounts - ANSWERS
 * EXACTLY WHAT EXPRESS ANSWERED, RAW BYTES, AND LEAVES THE SAME ROWS.
 *
 * The shape of unit-types-handover.test.ts (#105). The reference is a RECORDING (ADR-057): `__recordings__/units.json`
 * was written by THIS file at the pinned ref - the last commit with these registrations on Express - from the legacy
 * app served directly, after checking that the gateway's fall-through answered the same bytes:
 *
 *   P2_RECORD_UNITS=1 npx vitest run src/gateway/units-handover.test.ts
 *
 * WHAT THIS FILE CARRIES THAT THE WRITE COMPARATOR CANNOT (docs/docs/findings/P2-10-units): the comparator sends a body
 * VERBATIM to both databases, and a PostgreSQL id is not the MongoDB id, so no body that names a Unit or a unit type
 * can match across its arms - every 2xx of POST /units/bulk-assign-type, and every create or edit that names a
 * unitTypeId. Here both arms share one database, so those are recorded: with the money term read back.
 *
 * THE MONEY TERM. A Unit's Management Charge is its own override (RentalProfile.serviceChargeOverride) or else its
 * unit type's rate. Every write scenario's rows include the Units and their rental profiles; the scenarios with a
 * `readBack` then read the Owner's Units tab (GET /owners/:ownerId/units, still Express) on the SAME database, so the
 * RESOLVED charge of each Unit - override, type rate, or none - after a bulk reassignment, an edit of the override or
 * an edit of the type is recorded and replayed too.
 *
 * Also recorded: the plan of the Company caps units at ONE and no create is refused (units are never counted, owner
 * ruling 4 of 16 November 2026 - the "plan-limit 403" of the brief is unreachable for units, and that is what is
 * pinned); a picture over 2 MB (400); a storage failure (500); the content check's 400; the role 403s BEFORE any
 * 400 (owner ruling 6 Dec). Date is frozen; a real JWT is minted per actor, so the REAL authenticate runs.
 *
 * PHASE 3 (#155, the unit-type rulings of 7 Dec extended to units). The recording was re-taken at the pin 675ea01e
 * (eec098de's scenario files) with ONE scenario appended (#155 F1, a sub-cent PUT: pin branch p3/155-pin); its
 * earlier entries are byte-identical. Five scenarios now answer differently ON PURPOSE - the strict money rule on the
 * rents and the override, and one transaction for a unit edit or reassignment and its audit row. They are listed
 * in RULED with their ruling and their hand-written answers and leave the byte replay; every other scenario still
 * replays its recording unchanged. #171 (owner ruling 13 Dec) adds a sixth: a create and its audit row are one
 * transaction too, so the create whose audit write fails leaves no Unit (the bulk create's and the delete's have no
 * scenario here; they are ruled in the comparator and on real PostgreSQL, unit-rulings.postgres.test.ts).
 */
const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "units-handover-secret-32chars-xxxxx";
  return {
    db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
    storageFails: false,
    stored: [] as Array<{ sha256: string; size: number; originalname: string; mimetype: string; category: string }>,
  };
});
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("@/lib/digitalocean-spaces", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/digitalocean-spaces")>();
  return {
    ...actual,
    uploadFile: async (file: Express.Multer.File, _owner: string, category: string) => {
      if (h.storageFails) return { success: false, error: "The object store refused the upload" };
      const sha256 = crypto.createHash("sha256").update(file.buffer).digest("hex");
      h.stored.push({ sha256, size: file.buffer.length, originalname: file.originalname, mimetype: file.mimetype, category });
      return { success: true, document: { fileUrl: `https://storage.example.invalid/${sha256.slice(0, 12)}-${file.originalname}` } };
    },
  };
});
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

const RECORDING = path.join(__dirname, "__recordings__", "units.json");
const RECORD = process.env.P2_RECORD_UNITS === "1";

const C = "665f0000000000000000c001";
const C_OFF = "665f0000000000000000c002";
const PLAN = "665f00000000000000000e01";
const B = "665f0000000000000000b001";
const B2 = "665f0000000000000000b004";
const B_GONE = "665f0000000000000000b002";
const B_OFF = "665f0000000000000000b003";
const T_21 = "665f00000000000000007001";
const T_SHOP = "665f00000000000000007003";
const T_DELETED = "665f00000000000000007004";
const T_OTHER = "665f00000000000000007006";
const U_A1 = "665f00000000000000009001";
const U_S1 = "665f00000000000000009002";
const U_B1 = "665f00000000000000009003";
const U_X1 = "665f00000000000000009004";
const U_V1 = "665f00000000000000009005";
const U_Z1 = "665f00000000000000009006";
const U_GONE = "665f00000000000000009007";
const U_OFF = "665f00000000000000009008";
const U_NONE = "665f000000000000000090ff";
const ORIGIN = "http://localhost:3000"; // on the legacy app's whitelist unconditionally
const users = {
  admin: { id: "665f0000000000000000a001", email: "admin@x.test", name: "Ayan", role: "ADMIN", companyId: C },
  adminNoCompany: { id: "665f0000000000000000a002", email: "nocompany@x.test", name: "Nur", role: "ADMIN", companyId: null },
  adminOff: { id: "665f0000000000000000a003", email: "off@x.test", name: "Omar", role: "ADMIN", companyId: C_OFF },
  manager: { id: "665f0000000000000000a004", email: "manager@x.test", name: "Hassan", role: "MANAGER", companyId: C },
  managerUnassigned: { id: "665f0000000000000000a005", email: "unassigned@x.test", name: "Hodan", role: "MANAGER", companyId: C },
  tenant: { id: "665f0000000000000000a008", email: "tenant@x.test", name: "Tahliil", role: "TENANT", companyId: C },
  global: { id: "665f0000000000000000a009", email: "global@x.test", name: "Gacal", role: "GLOBAL_ADMIN", companyId: null },
  owner: { id: "665f0000000000000000a00a", email: "owner@x.test", name: "Faadumo", role: "PROPERTY_OWNER", companyId: C },
};
type Actor = keyof typeof users;

function fresh() {
  h.db = new FakePrisma({ schema: true });
  h.stored = [];
  h.storageFails = false;
  const at = new Date("2026-11-02T00:00:00.000Z");
  // A plan that caps units at ONE: no create below is refused, because units are never counted.
  h.db.seed("subscriptionPlan", { id: PLAN, name: "Starter", monthlyPrice: 10, setupPrice: 0, maxBuildings: 5, maxUnits: 1, maxStaffUsers: 5, isActive: true, isDeleted: false });
  h.db.seed("company", { id: C, name: "Demo", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false, maxBuildings: 5, currentPlanId: PLAN });
  h.db.seed("company", { id: C_OFF, name: "Switched off", currency: "USD", timezone: "Africa/Mogadishu", isActive: false, isDeleted: false });
  for (const u of Object.values(users)) h.db.seed("user", { ...u, phone: null, password: "x", isDeleted: false, isActive: true, createdAt: new Date("2026-11-01T00:00:00.000Z") });
  h.db.seed("building", { id: B, companyId: C, name: "Waberi Heights", floors: 4, propertyId: null, isDeleted: false, isActive: true, createdAt: at });
  h.db.seed("building", { id: B2, companyId: C, name: "Bakara Plaza", floors: 3, propertyId: null, isDeleted: false, isActive: true, createdAt: at });
  h.db.seed("building", { id: B_GONE, companyId: C, name: "Demolished", floors: 2, isDeleted: true, isActive: false, createdAt: at });
  h.db.seed("building", { id: B_OFF, companyId: C_OFF, name: "Switched-off Tower", floors: 2, isDeleted: false, isActive: true, createdAt: at });
  h.db.seed("staffAssignment", { id: "665f00000000000000005a01", companyId: C, userId: users.manager.id, buildingId: B, role: "MANAGER", isActive: true, isDeleted: false });
  const type = (id: string, companyId: string, name: string, rate: number | null, extra: Record<string, unknown> = {}) =>
    h.db.seed("unitType", { id, companyId, name, rooms: null, bathrooms: null, laundryRooms: null, kitchens: null, unitSizeSm: null, serviceChargeRate: rate, isActive: true, isDeleted: false, createdAt: at, updatedAt: at, ...extra });
  type(T_21, C, "2+1", 20, { rooms: 2, bathrooms: 1, kitchens: 1, unitSizeSm: 80 });
  type(T_SHOP, C, "Shop", 15);
  type(T_DELETED, C, "Old Type", 9, { isDeleted: true, isActive: false });
  type(T_OTHER, C_OFF, "Other Company Type", 50);
  // The Owner's four Units in Waberi: a 2+1, a Shop, a 2+1 with its own override (OVERRIDE wins), and one with no
  // catalogue type (NONE). V1 is unowned in Waberi; Z1 is unowned in Bakara (outside the manager's scope).
  const units: Array<[string, string, string, number, string | null, number | null, boolean]> = [
    [U_A1, B, "A1", 1, T_21, null, true],
    [U_S1, B, "S1", 1, T_SHOP, null, true],
    [U_B1, B, "B1", 2, T_21, 99, true],
    [U_X1, B, "X1", 2, null, null, true],
    [U_V1, B, "V1", 3, null, null, false],
    [U_Z1, B2, "Z1", 1, T_SHOP, null, false],
  ];
  let n = 0;
  for (const [id, buildingId, unitNumber, floorNumber, unitTypeId, override, owned] of units) {
    const created = new Date(at.getTime() + ++n * 1000);
    h.db.seed("unit", { id, companyId: C, buildingId, unitNumber, floorNumber, unitType: unitTypeId ? (unitTypeId === T_SHOP ? "Shop" : "2+1") : "Other", unitTypeId, imageUrl: null, isDeleted: false, createdAt: created, updatedAt: created });
    h.db.seed("rentalProfile", { companyId: C, unitId: id, status: "AVAILABLE", monthlyRent: 400, serviceChargeOverride: override });
    if (owned) h.db.seed("ownership", { companyId: C, unitId: id, ownerId: users.owner.id, startDate: new Date("2026-08-10T00:00:00.000Z"), endDate: null, isActive: true, isDeleted: false });
  }
  h.db.seed("unit", { id: U_GONE, companyId: C, buildingId: B, unitNumber: "G1", floorNumber: 1, unitType: "Other", unitTypeId: null, isDeleted: true, createdAt: at, updatedAt: at });
  h.db.seed("unit", { id: U_OFF, companyId: C_OFF, buildingId: B_OFF, unitNumber: "O1", floorNumber: 1, unitType: "Other", unitTypeId: null, isDeleted: false, createdAt: at, updatedAt: at });
}

const SECRET = () => process.env.JWT_SECRET_KEY as string;
function token(actor: Actor, kind: "valid" | "expired" | "bad-signature" = "valid"): string {
  const u = users[actor];
  const payload = { id: u.id, email: u.email, role: u.role, companyId: u.companyId ?? undefined };
  if (kind === "expired") return jwt.sign({ ...payload, exp: Math.floor(Date.now() / 1000) - 60 }, SECRET());
  return jwt.sign(payload, kind === "bad-signature" ? "another-secret-entirely-not-the-arms" : SECRET(), { expiresIn: "1h" });
}

// ---- the pictures: real PNG bytes (the content check reads the magic number)
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const png = (seed: string, size: number) => Buffer.concat([PNG_SIG, crypto.createHash("sha512").update(seed).digest(), Buffer.alloc(Math.max(0, size - 72), 7)]);
const SMALL = png("cover", 2048);
const SMALL_2 = png("gallery-2", 1024);
const OVER_2MB = png("big", 2 * 1024 * 1024 + 1);
const NOT_PNG = Buffer.from("this is not a picture at all, only words");
type Part = { field: string; filename: string; type: string; data: Buffer };
const BOUNDARY = "----units-handover-boundary";
function multipart(parts: Part[]): Buffer {
  return Buffer.concat([
    ...parts.flatMap((p) => [Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="${p.field}"; filename="${p.filename}"\r\nContent-Type: ${p.type}\r\n\r\n`), p.data, Buffer.from("\r\n")]),
    Buffer.from(`--${BOUNDARY}--\r\n`),
  ]);
}

type Scenario = {
  name: string;
  actor?: Actor | null;
  token?: "valid" | "expired" | "bad-signature";
  method: string;
  path: string;
  headers?: Record<string, string>;
  json?: unknown;
  parts?: Part[];
  faultOn?: string;
  storageFails?: boolean;
  /** After the request, on the same database: the Owner's Units tab on this mount, as the scenario's actor (the resolved Management Charge). */
  readBack?: boolean;
};
const AB = `/api/v1/admin/buildings/${B}/units`;
const AB2 = `/api/v1/admin/buildings/${B2}/units`;
const AR = `/api/v1/admin/branches/${B}/units`;
const MB = `/api/v1/manager/buildings/${B}/units`;
const MB2 = `/api/v1/manager/buildings/${B2}/units`;
const AU = "/api/v1/admin/units";
const MU = "/api/v1/manager/units";

/** In order. Do not reorder: the rate limiter's headers count every request before each one (a read-back counts too). Keep the total under 100. */
const SCENARIOS: Scenario[] = [
  // ---- GET .../units on the three registrations
  { name: "admin GET building units 200, allowed Origin", actor: "admin", method: "GET", path: AB, headers: { origin: ORIGIN } },
  { name: "admin GET building units 200, search", actor: "admin", method: "GET", path: `${AB}?search=a` },
  { name: "admin GET building units 200, by unit type", actor: "admin", method: "GET", path: `${AB}?unitTypeId=${T_21}` },
  { name: "admin GET building units 400, limit not a number", actor: "admin", method: "GET", path: `${AB}?limit=lots` },
  { name: "admin GET building units 404, a deleted building", actor: "admin", method: "GET", path: `/api/v1/admin/buildings/${B_GONE}/units` },
  { name: "admin GET branch units 200", actor: "admin", method: "GET", path: AR },
  { name: "manager GET building units 200", actor: "manager", method: "GET", path: MB },
  { name: "manager GET building units 403, a building outside his scope", actor: "manager", method: "GET", path: MB2 },
  { name: "GET building units 401 expired token", actor: "admin", token: "expired", method: "GET", path: AB },
  // ---- GET .../units/:unitId on the three registrations
  { name: "admin GET building unit 200", actor: "admin", method: "GET", path: `${AB}/${U_B1}` },
  { name: "admin GET building unit 404, the unit is in another building", actor: "admin", method: "GET", path: `${AB}/${U_Z1}` },
  { name: "admin GET branch unit 200", actor: "admin", method: "GET", path: `${AR}/${U_A1}` },
  { name: "manager GET building unit 200", actor: "manager", method: "GET", path: `${MB}/${U_A1}` },
  // ---- GET /units and /units/:unitId on both mounts
  { name: "admin GET units 200, allowed Origin", actor: "admin", method: "GET", path: AU, headers: { origin: ORIGIN } },
  { name: "admin GET units 200, one building", actor: "admin", method: "GET", path: `${AU}?buildingId=${B2}` },
  { name: "admin GET units 404, a deleted building", actor: "admin", method: "GET", path: `${AU}?buildingId=${B_GONE}` },
  { name: "admin GET units 200, company switched off: a read passes requireWritableCompany", actor: "adminOff", method: "GET", path: AU },
  { name: "admin GET units 400, user has no company", actor: "adminNoCompany", method: "GET", path: AU },
  { name: "GET units 401 no token, allowed Origin", actor: null, method: "GET", path: AU, headers: { origin: ORIGIN } },
  { name: "GET units 403 role MANAGER on the admin mount", actor: "manager", method: "GET", path: AU },
  { name: "HEAD units 200: Express answers HEAD from the GET route", actor: "admin", method: "HEAD", path: AU },
  { name: "manager GET units 200: his building only", actor: "manager", method: "GET", path: MU },
  { name: "manager GET units 403, a building outside his scope", actor: "manager", method: "GET", path: `${MU}?buildingId=${B2}` },
  { name: "manager GET units 403 MANAGER_NO_BUILDING", actor: "managerUnassigned", method: "GET", path: MU },
  { name: "admin GET unit 200: the Unit page", actor: "admin", method: "GET", path: `${AU}/${U_B1}` },
  { name: "admin GET unit 404, another company's", actor: "admin", method: "GET", path: `${AU}/${U_OFF}` },
  { name: "admin GET unit, a malformed percent-escape in the id: the path decoder's error", actor: "admin", method: "GET", path: `${AU}/%E0%A4%A` },
  { name: "manager GET unit 200", actor: "manager", method: "GET", path: `${MU}/${U_A1}` },
  { name: "manager GET unit 403, a unit outside his scope", actor: "manager", method: "GET", path: `${MU}/${U_Z1}` },
  // ---- POST .../units
  { name: "admin POST unit 201 with a type and rents as strings: the plan's one-unit cap refuses nothing", actor: "admin", method: "POST", path: AB, headers: { origin: ORIGIN }, json: { unitNumber: " N1 ", floorNumber: "3", unitTypeId: T_21, monthlyRent: "450.555", serviceChargeOverride: "" } },
  { name: "admin POST unit 201 an override of true is stored as 1 (Express behaviour, reproduced)", actor: "admin", method: "POST", path: AB, json: { unitNumber: "N2", floorNumber: 1, serviceChargeOverride: true } },
  { name: "admin POST unit 201 an override of 12.345 is stored unrounded", actor: "admin", method: "POST", path: AB, json: { unitNumber: "N3", floorNumber: 1, unitTypeId: T_SHOP, serviceChargeOverride: 12.345 } },
  { name: "admin POST unit, a deleted unit type", actor: "admin", method: "POST", path: AB, json: { unitNumber: "N4", floorNumber: 1, unitTypeId: T_DELETED } },
  { name: "admin POST unit 409, a stored number", actor: "admin", method: "POST", path: AB, json: { unitNumber: "A1", floorNumber: 1 } },
  { name: "admin POST unit 400, floor 0", actor: "admin", method: "POST", path: AB, json: { unitNumber: "N5", floorNumber: 0 } },
  { name: "admin POST unit 500, the audit write fails after the row", actor: "admin", method: "POST", path: AB, json: { unitNumber: "N6", floorNumber: 1, monthlyRent: 300 }, faultOn: "auditLog" },
  { name: "admin POST unit 403 company switched off", actor: "adminOff", method: "POST", path: `/api/v1/admin/buildings/${B_OFF}/units`, json: { unitNumber: "N7", floorNumber: 1 } },
  { name: "POST unit 403 role TENANT, before the invalid body's 400", actor: "tenant", method: "POST", path: AB, json: { floorNumber: "x" } },
  { name: "admin POST branch unit 201", actor: "admin", method: "POST", path: AR, json: { unitNumber: "R1", floorNumber: 2, unitTypeId: T_SHOP } },
  { name: "manager POST unit 201", actor: "manager", method: "POST", path: MB, json: { unitNumber: "M1", floorNumber: 2, serviceChargeOverride: 7.5 } },
  { name: "manager POST unit 403 out of scope, before the invalid body's 400", actor: "manager", method: "POST", path: MB2, json: { floorNumber: "x" } },
  // ---- POST .../units/bulk
  { name: "admin POST bulk 201 two units", actor: "admin", method: "POST", path: `${AB}/bulk`, json: { units: [{ unitNumber: "K1", floorNumber: 1, unitTypeId: T_21 }, { unitNumber: "K2", floorNumber: 2, monthlyRent: 250 }] } },
  { name: "admin POST bulk, one stored number and one new", actor: "admin", method: "POST", path: `${AB}/bulk`, json: { units: [{ unitNumber: "A1", floorNumber: 1 }, { unitNumber: "K3", floorNumber: 1 }] } },
  { name: "admin POST bulk 400, no units", actor: "admin", method: "POST", path: `${AB}/bulk`, json: { units: [] } },
  { name: "admin POST branch bulk 201", actor: "admin", method: "POST", path: `${AR}/bulk`, json: { units: [{ unitNumber: "K4", floorNumber: 1 }] } },
  { name: "manager POST bulk 201", actor: "manager", method: "POST", path: `${MB}/bulk`, json: { units: [{ unitNumber: "K5", floorNumber: 1, serviceChargeOverride: 3 }] } },
  // ---- PUT .../units/:unitId
  { name: "admin PUT 200 A1's override set to 12.5, read back", actor: "admin", method: "PUT", path: `${AB}/${U_A1}`, headers: { origin: ORIGIN }, json: { serviceChargeOverride: 12.5 }, readBack: true },
  { name: "admin PUT 200 B1's override cleared with an empty string: its type's rate, read back", actor: "admin", method: "PUT", path: `${AB}/${U_B1}`, json: { serviceChargeOverride: "" }, readBack: true },
  { name: "admin PUT 200 A1 moved to the Shop type, read back", actor: "admin", method: "PUT", path: `${AB}/${U_A1}`, json: { unitTypeId: T_SHOP }, readBack: true },
  { name: "admin PUT 200 S1's type cleared with null: NONE, read back", actor: "admin", method: "PUT", path: `${AB}/${U_S1}`, json: { unitTypeId: null }, readBack: true },
  { name: "admin PUT 409 renumber onto a stored number", actor: "admin", method: "PUT", path: `${AB}/${U_A1}`, json: { unitNumber: "S1" } },
  { name: "admin PUT 404 a unit of another building", actor: "admin", method: "PUT", path: `${AB}/${U_Z1}`, json: { unitNumber: "Z9" } },
  { name: "admin PUT 400 rent below 0", actor: "admin", method: "PUT", path: `${AB}/${U_A1}`, json: { monthlyRent: -1 } },
  { name: "admin PUT 500 the audit write fails after the change", actor: "admin", method: "PUT", path: `${AB}/${U_A1}`, json: { monthlyRent: 999 }, faultOn: "auditLog" },
  { name: "PUT 403 role GLOBAL_ADMIN, before the invalid body's 400", actor: "global", method: "PUT", path: `${AB}/${U_A1}`, json: { monthlyRent: -1 } },
  { name: "admin PUT branch unit 200", actor: "admin", method: "PUT", path: `${AR}/${U_X1}`, json: { monthlyRent: 410.25 } },
  { name: "manager PUT 200 A1's override, read back in the manager's Units tab", actor: "manager", method: "PUT", path: `${MB}/${U_A1}`, json: { serviceChargeOverride: 21.25 }, readBack: true },
  // ---- DELETE .../units/:unitId
  { name: "admin DELETE an owned unit", actor: "admin", method: "DELETE", path: `${AB}/${U_X1}` },
  { name: "admin DELETE 200 an unowned unit", actor: "admin", method: "DELETE", path: `${AB}/${U_V1}`, headers: { origin: ORIGIN } },
  { name: "admin DELETE 404 already deleted", actor: "admin", method: "DELETE", path: `${AB}/${U_GONE}` },
  { name: "admin DELETE branch unit 200", actor: "admin", method: "DELETE", path: `/api/v1/admin/branches/${B2}/units/${U_Z1}` },
  { name: "manager DELETE 200", actor: "manager", method: "DELETE", path: `${MB}/${U_V1}` },
  { name: "DELETE 401 bad signature", actor: "admin", token: "bad-signature", method: "DELETE", path: `${AB}/${U_V1}` },
  // ---- POST /units/bulk-assign-type (the comparator cannot send these ids)
  { name: "admin bulk-assign 200 A1 and X1 to the Shop type, read back", actor: "admin", method: "POST", path: `${AU}/bulk-assign-type`, headers: { origin: ORIGIN }, json: { unitIds: [U_A1, U_X1, U_A1], unitTypeId: T_SHOP }, readBack: true },
  { name: "admin bulk-assign 200 B1 to the Shop type: its own override still wins, read back", actor: "admin", method: "POST", path: `${AU}/bulk-assign-type`, json: { unitIds: [U_B1], unitTypeId: T_SHOP }, readBack: true },
  { name: "admin bulk-assign 404 a deleted unit type", actor: "admin", method: "POST", path: `${AU}/bulk-assign-type`, json: { unitIds: [U_A1], unitTypeId: T_DELETED } },
  { name: "admin bulk-assign 400 one unit not in the company", actor: "admin", method: "POST", path: `${AU}/bulk-assign-type`, json: { unitIds: [U_A1, U_OFF], unitTypeId: T_SHOP } },
  { name: "admin bulk-assign 404 no matching units", actor: "admin", method: "POST", path: `${AU}/bulk-assign-type`, json: { unitIds: [U_NONE], unitTypeId: T_SHOP } },
  { name: "admin bulk-assign 400 no units", actor: "admin", method: "POST", path: `${AU}/bulk-assign-type`, json: { unitIds: [], unitTypeId: T_SHOP } },
  { name: "admin bulk-assign 500 the audit write fails after the reassignment", actor: "admin", method: "POST", path: `${AU}/bulk-assign-type`, json: { unitIds: [U_S1], unitTypeId: T_21 }, faultOn: "auditLog" },
  { name: "manager bulk-assign 200 A1 to the Shop type, read back", actor: "manager", method: "POST", path: `${MU}/bulk-assign-type`, json: { unitIds: [U_A1], unitTypeId: T_SHOP }, readBack: true },
  { name: "manager bulk-assign 403 a unit outside his scope", actor: "manager", method: "POST", path: `${MU}/bulk-assign-type`, json: { unitIds: [U_Z1], unitTypeId: T_21 } },
  { name: "manager bulk-assign 403 MANAGER_NO_BUILDING, before the invalid body's 400", actor: "managerUnassigned", method: "POST", path: `${MU}/bulk-assign-type`, json: { unitIds: [] } },
  // ---- the pictures
  { name: "admin cover 200", actor: "admin", method: "POST", path: `${AU}/upload/${U_A1}/image`, headers: { origin: ORIGIN }, parts: [{ field: "image", filename: "cover.png", type: "image/png", data: SMALL }] },
  { name: "admin cover 400 no picture", actor: "admin", method: "POST", path: `${AU}/upload/${U_A1}/image`, parts: [{ field: "other", filename: "cover.png", type: "image/png", data: SMALL }] },
  { name: "admin cover 400 over 2 MB", actor: "admin", method: "POST", path: `${AU}/upload/${U_A1}/image`, parts: [{ field: "image", filename: "big.png", type: "image/png", data: OVER_2MB }] },
  { name: "admin cover 500 the object store fails", actor: "admin", method: "POST", path: `${AU}/upload/${U_A1}/image`, parts: [{ field: "image", filename: "cover.png", type: "image/png", data: SMALL }], storageFails: true },
  { name: "admin cover 200: bytes that are not a PNG pass the content check (Express behaviour, reproduced)", actor: "admin", method: "POST", path: `${AU}/upload/${U_A1}/image`, parts: [{ field: "image", filename: "fake.png", type: "image/png", data: NOT_PNG }] },
  { name: "admin cover 404 another company's unit", actor: "admin", method: "POST", path: `${AU}/upload/${U_OFF}/image`, parts: [{ field: "image", filename: "cover.png", type: "image/png", data: SMALL }] },
  { name: "cover 403 role TENANT", actor: "tenant", method: "POST", path: `${AU}/upload/${U_A1}/image`, parts: [{ field: "image", filename: "cover.png", type: "image/png", data: SMALL }] },
  { name: "manager cover 200", actor: "manager", method: "POST", path: `${MU}/upload/${U_A1}/image`, parts: [{ field: "file", filename: "cover.png", type: "image/png", data: SMALL }] },
  { name: "manager cover 403 a unit outside his scope", actor: "manager", method: "POST", path: `${MU}/upload/${U_Z1}/image`, parts: [{ field: "image", filename: "cover.png", type: "image/png", data: SMALL }] },
  { name: "admin gallery 200 two pictures", actor: "admin", method: "POST", path: `${AU}/upload/${U_A1}/gallery`, parts: [{ field: "gallery", filename: "one.png", type: "image/png", data: SMALL }, { field: "gallery_2", filename: "two.png", type: "image/png", data: SMALL_2 }] },
  { name: "admin gallery 400 one picture over 2 MB", actor: "admin", method: "POST", path: `${AU}/upload/${U_A1}/gallery`, parts: [{ field: "gallery", filename: "one.png", type: "image/png", data: SMALL }, { field: "gallery", filename: "big.png", type: "image/png", data: OVER_2MB }] },
  { name: "admin gallery 500 the object store fails", actor: "admin", method: "POST", path: `${AU}/upload/${U_A1}/gallery`, parts: [{ field: "gallery", filename: "one.png", type: "image/png", data: SMALL }], storageFails: true },
  { name: "manager gallery 200", actor: "manager", method: "POST", path: `${MU}/upload/${U_B1}/gallery`, parts: [{ field: "file", filename: "one.png", type: "image/png", data: SMALL }] },
  // ---- the edges
  { name: "preflight OPTIONS on /units/bulk-assign-type, allowed Origin", actor: null, method: "OPTIONS", path: `${AU}/bulk-assign-type`, headers: { origin: ORIGIN, "access-control-request-method": "POST", "access-control-request-headers": "content-type,authorization" } },
  { name: "neighbour: PATCH /units/:unitId answers the legacy 404 after the guards", actor: "admin", method: "PATCH", path: `${AU}/${U_A1}`, json: { unitNumber: "x" } },
  { name: "neighbour still on Express: GET /units/:unitId/history", actor: "admin", method: "GET", path: `${AU}/${U_A1}/history` },
  // #155 F1: a SUB-CENT rent and override on the update path, pinned on Express before Phase 3 refuses them - every
  // PUT above sends at most two decimals, so a change to cent handling on PUT would otherwise pass. LAST, so every
  // earlier scenario's recording (the rate limiter's counters included) is unchanged.
  { name: "admin PUT 200 a sub-cent rent and override are stored as given (512.345, 12.125), read back in the Owner's Units tab (#155 F1)", actor: "admin", method: "PUT", path: `${AB}/${U_A1}`, json: { monthlyRent: 512.345, serviceChargeOverride: 12.125 }, readBack: true },
];

/**
 * THE OWNER-RULED SCENARIOS (#155: the unit-type rulings of 7 Dec - RUN.md section 4, backlog rows 15 and 16 -
 * extended to units, on the recommendation; docs plans/phase-3/01-first-money-write.md slice 3-3). On PostgreSQL,
 * from Phase 3, these answer differently from the Express recording ON PURPOSE. They leave the byte-for-byte replay
 * and are judged as unit-types-handover.test.ts judges its ruled scenarios:
 *   - an entry whose scenario no longer differs from its recording FAILS (a revert must remove its entry);
 *   - an entry whose answer is not exactly the hand-written one FAILS (status, every body byte as JSON, the headers
 *     the recording has except the two computed from the body bytes, Content-Length and ETag);
 *   - an entry with no ruling FAILS; a name that is not a scenario FAILS.
 * `rows: "fixture"` = the write left NOTHING: every unit, rental profile and audit row exactly as fresh() seeded them
 * (the plant for backlog row 16: with the audit write failing, no rent and no type has changed). `readBack` = the
 * Owner's Units tab the ruled write leaves. Every scenario NOT named here still replays its recording unchanged.
 * "item 1" and "item 2" are the two parts of #155's owner ruling: cents (backlog 15), one transaction (backlog 16).
 * "13 Dec, #171 item 1" is the owner's ruling that extends item 2 to every unit write: create, bulk create and delete.
 * `rows: "recorded, no unit written"` = every row the Express recording left EXCEPT the units, rental profiles and
 * audit rows, which are exactly the fixture's: the create's Building gains its Property before the transaction
 * opens (Phase 0 step 3, unchanged by any ruling), so a failing audit write still leaves that, and only that.
 */
const STRICT_MONEY = "Must be a number from 0 with at most two decimals";
const notCents = (...fields: string[]) => ({ success: false, error: Object.fromEntries(fields.map((f) => [f, [STRICT_MONEY]])) });
type Ruled = { ruling: string; status: number; body: unknown; rows: "fixture" | "recorded, no unit written"; readBack?: Record<string, Charge> };
const RULED: Record<string, Ruled> = {
  "admin POST unit 201 with a type and rents as strings: the plan's one-unit cap refuses nothing": { ruling: "7 Dec, #155 item 1, backlog 15: \"450.555\" is finer than a cent", status: 400, body: notCents("monthlyRent"), rows: "fixture" },
  "admin POST unit 201 an override of true is stored as 1 (Express behaviour, reproduced)": { ruling: "7 Dec, #155 item 1, backlog 15: true is not an amount", status: 400, body: notCents("serviceChargeOverride"), rows: "fixture" },
  "admin POST unit 201 an override of 12.345 is stored unrounded": { ruling: "7 Dec, #155 item 1, backlog 15: 12.345 is finer than a cent", status: 400, body: notCents("serviceChargeOverride"), rows: "fixture" },
  "admin POST unit 500, the audit write fails after the row": { ruling: "13 Dec, #171 item 1: no Unit is created without its audit row", status: 500, body: { success: false, error: "Failed to create unit" }, rows: "recorded, no unit written" },
  "admin PUT 500 the audit write fails after the change": { ruling: "7 Dec, #155 item 2, backlog 16: no rent changes without its audit row", status: 500, body: { success: false, error: "Failed to update unit" }, rows: "fixture" },
  "admin bulk-assign 500 the audit write fails after the reassignment": { ruling: "7 Dec, #155 item 2, backlog 16: no type is reassigned without its audit row", status: 500, body: { success: false, error: "Failed to assign unit type" }, rows: "fixture" },
  "admin PUT 200 a sub-cent rent and override are stored as given (512.345, 12.125), read back in the Owner's Units tab (#155 F1)": {
    ruling: "7 Dec, #155 item 1, backlog 15: 512.345 and 12.125 are finer than a cent; A1 keeps its rent and its type's rate",
    status: 400,
    body: notCents("monthlyRent", "serviceChargeOverride"),
    rows: "fixture",
    readBack: {
      A1: { amount: 20, source: "UNIT_TYPE", override: null, unitTypeRate: 20 },
      S1: { amount: 15, source: "UNIT_TYPE", override: null, unitTypeRate: 15 },
      B1: { amount: 99, source: "OVERRIDE", override: 99, unitTypeRate: 20 },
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
  let body: Buffer | string | undefined;
  if (s.json !== undefined) {
    body = JSON.stringify(s.json);
    headers["content-type"] = "application/json";
  } else if (s.parts) {
    body = multipart(s.parts);
    headers["content-type"] = `multipart/form-data; boundary=${BOUNDARY}`;
  }
  if (body !== undefined) headers["content-length"] = Buffer.byteLength(body);
  return { method: s.method, path: s.path, headers, body };
}
/** The Owner's Units tab on the scenario's mount, as its actor: each Unit's resolved Management Charge. */
function readBackRequest(s: Scenario): RawRequest {
  const mount = s.path.startsWith("/api/v1/manager") ? "manager" : "admin";
  return { method: "GET", path: `/api/v1/${mount}/owners/${users.owner.id}/units?limit=50`, headers: { authorization: `Bearer ${token(s.actor as Actor)}` } };
}

type Recorded = { name: string; request: { method: string; path: string }; answer: ReturnType<typeof comparable>; readBack?: ReturnType<typeof comparable>; rows: unknown };
const rowsOf = async () => ({
  units: await h.db.asGlobalClient.unit.findMany({ orderBy: { id: "asc" } }),
  rentalProfiles: await h.db.asGlobalClient.rentalProfile.findMany({ orderBy: { id: "asc" } }),
  buildings: await h.db.asGlobalClient.building.findMany({ orderBy: { id: "asc" } }),
  properties: await h.db.asGlobalClient.property.findMany({ orderBy: { id: "asc" } }),
  documents: await h.db.asGlobalClient.document.findMany({ orderBy: { id: "asc" } }),
  auditLogs: await h.db.asGlobalClient.auditLog.findMany({ orderBy: { id: "asc" } }),
  stored: [...h.stored],
});

type Run = { answer: RawAnswer; readBack?: RawAnswer; rows: unknown };
async function run(base: string, s: Scenario): Promise<Run> {
  fresh();
  if (s.faultOn) h.db.failOn.add(s.faultOn);
  h.storageFails = !!s.storageFails;
  const answer = await send(base, request(s));
  h.db.failOn.clear();
  h.storageFails = false;
  const readBack = s.readBack ? await send(base, readBackRequest(s)) : undefined;
  return { answer, readBack, rows: await rowsOf() };
}

let arms: Arms;
const realConnect = net.Socket.prototype.connect;
const gatewayAnswers: Run[] = [];
const legacyAnswers: Run[] = [];
/** The units, rental profiles and audit rows exactly as fresh() seeds them: what a ruled write that writes nothing leaves. */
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
}, 300_000);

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
const numbers = (name: string) => (body(name).data as Array<{ unitNumber: string }>).map((u) => u.unitNumber).sort();
type Rows = {
  units: Array<{ id: string; unitNumber: string; unitTypeId: string | null; isDeleted: boolean; imageUrl?: string | null; rooms?: number | null; unitType?: string }>;
  rentalProfiles: Array<{ unitId: string; serviceChargeOverride: number | null; monthlyRent: number | null }>;
  documents: Array<{ type: string; unitId: string }>;
  auditLogs: Array<{ action: string; entityId: string }>;
  stored: Array<{ originalname: string; category: string }>;
};
const rowsAfter = (name: string) => gatewayAnswers[at(name)].rows as Rows;
const unitRow = (name: string, unitNumber: string) => rowsAfter(name).units.find((u) => u.unitNumber === unitNumber);
const profileOf = (name: string, unitNumber: string) => rowsAfter(name).rentalProfiles.find((p) => p.unitId === unitRow(name, unitNumber)?.id);
type Charge = { amount: number | null; source: string; override: number | null; unitTypeRate: number | null };
const charges = (name: string) => {
  const rb = gatewayAnswers[at(name)].readBack;
  if (!rb) throw new Error(`${name} has no read-back`);
  const data = JSON.parse(rb.body.toString("utf8")).data as Array<{ unit: { unitNumber: string }; serviceCharge: Charge }>;
  return Object.fromEntries(data.map((d) => [d.unit.unitNumber, d.serviceCharge]));
};

describe("#108: every unit route through the gateway answers its Express recording, byte for byte", () => {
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
    fs.writeFileSync(RECORDING, JSON.stringify({ $comment: "Written by units-handover.test.ts with P2_RECORD_UNITS=1 at the pinned ref (the last commit with every unit route on Express: the three building-unit registrations, and /units on both mounts). Raw answers of the legacy app served directly - and, after a write marked readBack, the Owner's Units tab on the same database; Date masked; bodies base64.", scenarios: recorded }, null, 2) + "\n");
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

  it.skipIf(RECORD)("every OWNER-RULED scenario (#155, #171): still differs from its recording, and answers exactly its hand-written answer", () => {
    const recording = JSON.parse(fs.readFileSync(RECORDING, "utf8")) as { scenarios: Recorded[] };
    const names = SCENARIOS.map((s) => s.name);
    for (const [name, ruled] of Object.entries(RULED)) {
      expect(names, `ruled entry "${name}" names no scenario`).toContain(name);
      expect(ruled.ruling, `ruled entry "${name}" has no ruling`).toMatch(/^(7 Dec, #155 item [12], backlog 1[56]|13 Dec, #171 item 1): /);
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
      if (ruled.readBack) expect(charges(name), `${name} (read-back)`).toEqual(ruled.readBack);
      // Nothing written: no unit, no rent, no type, no audit row changed (backlog row 16's plant reads here).
      const fixture = JSON.parse(JSON.stringify(fixtureRows)) as Record<string, unknown>;
      const expected =
        ruled.rows === "fixture"
          ? fixture
          : { ...(rec.rows as Record<string, unknown>), units: fixture.units, rentalProfiles: fixture.rentalProfiles, auditLogs: fixture.auditLogs };
      expect(JSON.parse(JSON.stringify(gatewayAnswers[i].rows)), `${name} (rows)`).toEqual(expected);
    }
  });

  it("the scenarios answer what they are named for (so a recording of the wrong thing cannot pass)", () => {
    // reads
    expect(numbers("admin GET building units 200, allowed Origin")).toEqual(["A1", "B1", "S1", "V1", "X1"]);
    expect(numbers("admin GET building units 200, by unit type")).toEqual(["A1", "B1"]);
    expect(status("admin GET building units 400, limit not a number")).toBe(400);
    expect(status("admin GET building units 404, a deleted building")).toBe(404);
    expect(numbers("admin GET branch units 200")).toEqual(["A1", "B1", "S1", "V1", "X1"]);
    expect(numbers("manager GET building units 200")).toEqual(["A1", "B1", "S1", "V1", "X1"]);
    expect(status("manager GET building units 403, a building outside his scope")).toBe(403);
    expect(body("GET building units 401 expired token").code).toBe("TOKEN_EXPIRED");
    expect(body("admin GET building unit 200").data).toMatchObject({ id: U_B1, unitNumber: "B1" });
    expect(status("admin GET building unit 404, the unit is in another building")).toBe(404);
    expect(body("admin GET branch unit 200").data.id).toBe(U_A1);
    expect(body("manager GET building unit 200").data.id).toBe(U_A1);
    expect(numbers("admin GET units 200, allowed Origin")).toEqual(["A1", "B1", "S1", "V1", "X1", "Z1"]);
    expect(numbers("admin GET units 200, one building")).toEqual(["Z1"]);
    expect(status("admin GET units 404, a deleted building")).toBe(404);
    expect(numbers("admin GET units 200, company switched off: a read passes requireWritableCompany")).toEqual(["O1"]);
    expect(status("admin GET units 400, user has no company")).toBe(400);
    expect(status("GET units 401 no token, allowed Origin")).toBe(401);
    expect(body("GET units 403 role MANAGER on the admin mount").code).toBe("INSUFFICIENT_PERMISSIONS");
    expect(status("HEAD units 200: Express answers HEAD from the GET route")).toBe(200);
    expect(gatewayAnswers[at("HEAD units 200: Express answers HEAD from the GET route")].answer.body.length).toBe(0);
    expect(numbers("manager GET units 200: his building only")).toEqual(["A1", "B1", "S1", "V1", "X1"]);
    expect(status("manager GET units 403, a building outside his scope")).toBe(403);
    expect(body("manager GET units 403 MANAGER_NO_BUILDING").code).toBe("MANAGER_NO_BUILDING");
    expect(body("admin GET unit 200: the Unit page").data).toMatchObject({ id: U_B1, unitNumber: "B1", currency: "USD" });
    expect(status("admin GET unit 404, another company's")).toBe(404);
    expect(body("manager GET unit 200").data.id).toBe(U_A1);
    expect(status("manager GET unit 403, a unit outside his scope")).toBe(403);

    // creates: the plan caps units at one and refuses nothing
    // #155 item 1 (ruled): "450.555", true and 12.345 are refused, and nothing is written. (The plan's one-unit cap
    // still refuses nothing: "admin POST branch unit 201" and "manager POST unit 201" below are creates past it.)
    const first = "admin POST unit 201 with a type and rents as strings: the plan's one-unit cap refuses nothing";
    expect(body(first)).toEqual(notCents("monthlyRent"));
    expect(unitRow(first, "N1")).toBeUndefined();
    expect(body("admin POST unit 201 an override of true is stored as 1 (Express behaviour, reproduced)")).toEqual(notCents("serviceChargeOverride"));
    expect(body("admin POST unit 201 an override of 12.345 is stored unrounded")).toEqual(notCents("serviceChargeOverride"));
    expect(status("admin POST unit 409, a stored number")).toBe(409);
    expect(status("admin POST unit 400, floor 0")).toBe(400);
    expect(status("admin POST unit 500, the audit write fails after the row")).toBe(500);
    // #171 (ruled): one transaction - the failing audit write leaves no Unit N6.
    expect(unitRow("admin POST unit 500, the audit write fails after the row", "N6")).toBeUndefined();
    expect(body("admin POST unit 403 company switched off").reason).toBe("COMPANY_DISABLED");
    expect(body("POST unit 403 role TENANT, before the invalid body's 400").code).toBe("INSUFFICIENT_PERMISSIONS");
    expect(status("admin POST branch unit 201")).toBe(201);
    expect(status("manager POST unit 201")).toBe(201);
    expect(status("manager POST unit 403 out of scope, before the invalid body's 400")).toBe(403);
    expect(status("admin POST bulk 201 two units")).toBe(201);
    expect(status("admin POST bulk 400, no units")).toBe(400);
    expect(status("admin POST branch bulk 201")).toBe(201);
    expect(status("manager POST bulk 201")).toBe(201);

    // THE MONEY TERM, READ BACK: each Unit's resolved Management Charge after the write.
    expect(charges("admin PUT 200 A1's override set to 12.5, read back")).toEqual({
      A1: { amount: 12.5, source: "OVERRIDE", override: 12.5, unitTypeRate: 20 },
      S1: { amount: 15, source: "UNIT_TYPE", override: null, unitTypeRate: 15 },
      B1: { amount: 99, source: "OVERRIDE", override: 99, unitTypeRate: 20 },
      X1: { amount: null, source: "NONE", override: null, unitTypeRate: null },
    });
    expect(charges("admin PUT 200 B1's override cleared with an empty string: its type's rate, read back").B1).toEqual({ amount: 20, source: "UNIT_TYPE", override: null, unitTypeRate: 20 });
    expect(charges("admin PUT 200 A1 moved to the Shop type, read back").A1).toEqual({ amount: 15, source: "UNIT_TYPE", override: null, unitTypeRate: 15 });
    expect(charges("admin PUT 200 S1's type cleared with null: NONE, read back").S1).toEqual({ amount: null, source: "NONE", override: null, unitTypeRate: null });
    expect(charges("manager PUT 200 A1's override, read back in the manager's Units tab").A1).toEqual({ amount: 21.25, source: "OVERRIDE", override: 21.25, unitTypeRate: 20 });
    expect(charges("admin bulk-assign 200 A1 and X1 to the Shop type, read back")).toMatchObject({
      A1: { amount: 15, source: "UNIT_TYPE", unitTypeRate: 15 },
      X1: { amount: 15, source: "UNIT_TYPE", unitTypeRate: 15 },
      B1: { amount: 99, source: "OVERRIDE" },
    });
    expect(charges("admin bulk-assign 200 B1 to the Shop type: its own override still wins, read back").B1).toEqual({ amount: 99, source: "OVERRIDE", override: 99, unitTypeRate: 15 });
    expect(charges("manager bulk-assign 200 A1 to the Shop type, read back").A1).toMatchObject({ amount: 15, source: "UNIT_TYPE" });
    expect(body("admin bulk-assign 200 A1 and X1 to the Shop type, read back").data).toMatchObject({ updatedCount: 2, unitTypeId: T_SHOP, unitTypeName: "Shop" });

    expect(status("admin PUT 409 renumber onto a stored number")).toBe(409);
    expect(status("admin PUT 404 a unit of another building")).toBe(404);
    expect(status("admin PUT 400 rent below 0")).toBe(400);
    expect(status("admin PUT 500 the audit write fails after the change")).toBe(500);
    // #155 item 2 (ruled): one transaction - the failing audit write leaves A1's rent as it was.
    expect(profileOf("admin PUT 500 the audit write fails after the change", "A1")?.monthlyRent).not.toBe(999);
    expect(body("admin PUT 200 a sub-cent rent and override are stored as given (512.345, 12.125), read back in the Owner's Units tab (#155 F1)")).toEqual(notCents("monthlyRent", "serviceChargeOverride"));
    expect(body("PUT 403 role GLOBAL_ADMIN, before the invalid body's 400").code).toBe("INSUFFICIENT_PERMISSIONS");
    expect(status("admin PUT branch unit 200")).toBe(200);

    expect(status("admin DELETE 200 an unowned unit")).toBe(200);
    expect(unitRow("admin DELETE 200 an unowned unit", "V1")?.isDeleted).toBe(true);
    expect(status("admin DELETE 404 already deleted")).toBe(404);
    expect(status("admin DELETE branch unit 200")).toBe(200);
    expect(status("manager DELETE 200")).toBe(200);
    expect(body("DELETE 401 bad signature").code).toBe("INVALID_TOKEN");

    expect(status("admin bulk-assign 404 a deleted unit type")).toBe(404);
    expect(status("admin bulk-assign 400 one unit not in the company")).toBe(400);
    expect(status("admin bulk-assign 404 no matching units")).toBe(404);
    expect(status("admin bulk-assign 400 no units")).toBe(400);
    expect(status("admin bulk-assign 500 the audit write fails after the reassignment")).toBe(500);
    // #155 item 2 (ruled): one transaction - the failing audit write leaves S1 on the Shop type it had.
    expect(unitRow("admin bulk-assign 500 the audit write fails after the reassignment", "S1")?.unitTypeId).toBe(T_SHOP);
    expect(status("manager bulk-assign 403 a unit outside his scope")).toBe(403);
    expect(body("manager bulk-assign 403 MANAGER_NO_BUILDING, before the invalid body's 400").code).toBe("MANAGER_NO_BUILDING");

    // pictures
    expect(status("admin cover 200")).toBe(200);
    expect(rowsAfter("admin cover 200").stored).toMatchObject([{ originalname: "cover.png", category: "LOGO" }]);
    expect(rowsAfter("admin cover 200").documents.map((d) => d.type)).toEqual(["UNIT_COVER"]);
    expect(status("admin cover 400 no picture")).toBe(400);
    expect(status("admin cover 400 over 2 MB")).toBe(400);
    expect(rowsAfter("admin cover 400 over 2 MB").stored).toEqual([]);
    expect(status("admin cover 500 the object store fails")).toBe(500);
    expect(rowsAfter("admin cover 500 the object store fails").documents).toEqual([]);
    // FINDING, reproduced: validateUploadedFileContent passes bytes whose signature it does not know - text sent as image/png is stored.
    expect(status("admin cover 200: bytes that are not a PNG pass the content check (Express behaviour, reproduced)")).toBe(200);
    expect(rowsAfter("admin cover 200: bytes that are not a PNG pass the content check (Express behaviour, reproduced)").stored).toMatchObject([{ originalname: "fake.png" }]);
    expect(status("admin cover 404 another company's unit")).toBe(404);
    expect(body("cover 403 role TENANT").code).toBe("INSUFFICIENT_PERMISSIONS");
    expect(status("manager cover 200")).toBe(200);
    expect(status("manager cover 403 a unit outside his scope")).toBe(403);
    expect(status("admin gallery 200 two pictures")).toBe(200);
    expect(rowsAfter("admin gallery 200 two pictures").documents.map((d) => d.type)).toEqual(["UNIT_GALLERY", "UNIT_GALLERY"]);
    expect(status("admin gallery 400 one picture over 2 MB")).toBe(400);
    expect(status("admin gallery 500 the object store fails")).toBe(500);
    expect(status("manager gallery 200")).toBe(200);

    expect(status("preflight OPTIONS on /units/bulk-assign-type, allowed Origin")).toBe(204);
    expect(body("neighbour: PATCH /units/:unitId answers the legacy 404 after the guards").error).toBe("Route not found");
  });
});

describe("#108: the routes left Express - nothing is live twice", () => {
  it.skipIf(RECORD)("the legacy app alone answers its 404 to every moved route on every registration; the gateway's router holds the Nest routes", () => {
    for (const name of [
      "admin GET building units 200, allowed Origin",
      "admin GET building unit 200",
      "admin GET branch units 200",
      "manager GET building units 200",
      "admin GET units 200, allowed Origin",
      "admin GET unit 200: the Unit page",
      "manager GET units 200: his building only",
      "admin POST unit 201 an override of true is stored as 1 (Express behaviour, reproduced)",
      "admin POST bulk 201 two units",
      "admin PUT branch unit 200",
      "admin DELETE 200 an unowned unit",
      "manager DELETE 200",
      "admin bulk-assign 200 A1 and X1 to the Shop type, read back",
      "manager bulk-assign 200 A1 to the Shop type, read back",
      "admin cover 200",
      "admin gallery 200 two pictures",
      "manager gallery 200",
    ]) {
      expect(legacyAnswers[at(name)].answer.status, name).toBe(404);
      expect(JSON.parse(legacyAnswers[at(name)].answer.body.toString("utf8")).error, name).toBe("Route not found");
    }
    const stack = (arms.gateway.getHttpAdapter().getInstance() as { router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> } }).router.stack;
    const routes = stack.filter((l) => l.route).map((l) => `${Object.keys(l.route!.methods).join(",")} ${l.route!.path}`);
    const want: string[] = [];
    for (const base of ["/api/v1/admin/buildings/:buildingId/units", "/api/v1/admin/branches/:branchId/units", "/api/v1/manager/buildings/:buildingId/units"]) {
      want.push(`get ${base}`, `post ${base}`, `post ${base}/bulk`, `get ${base}/:unitId`, `put ${base}/:unitId`, `delete ${base}/:unitId`);
    }
    for (const mount of ["admin", "manager"]) {
      const b = `/api/v1/${mount}/units`;
      want.push(`get ${b}`, `post ${b}/bulk-assign-type`, `get ${b}/:unitId`, `post ${b}/upload/:unitId/image`, `post ${b}/upload/:unitId/gallery`);
    }
    expect(routes).toEqual(expect.arrayContaining(want));
  });
});

describe("#108: the rate limiter counts Nest-routed and legacy requests in one window", () => {
  it("after the scenarios, list reads meet the 429 at the request number the recording met it", async () => {
    let n = SCENARIOS.length + SCENARIOS.filter((s) => s.readBack).length;
    let last: RawAnswer | null = null;
    for (;;) {
      n++;
      fresh();
      last = await send(arms.after, request({ name: "rate", actor: "admin", method: "GET", path: AU }));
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
