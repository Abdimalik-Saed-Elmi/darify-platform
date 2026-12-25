import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "fs";
import net from "net";
import path from "path";
import jwt from "jsonwebtoken";

/**
 * ISSUE #109 (P2-11, B1): POST /buildings ANSWERS EXACTLY WHAT EXPRESS ANSWERED - RAW BYTES - AND THE LEGACY
 * /branches DOOR IS RETIRED. The admin /buildings router served createBuilding, the manager /buildings router an
 * inline 403 (MANAGER_CREATE_BUILDING_FORBIDDEN), and the legacy admin /branches alias createBuilding again
 * (Building.Routes.ts buildCoreRoutes). The first two move to NestJS; the third - the ownerless registration door -
 * is retired by the owner's ruling of 6 Dec (RUN.md section 4) and is not served by anything after. The shape of
 * building-put-handover.test.ts.
 *
 * The reference is a RECORDING (ADR-057), not a live twin: `__recordings__/building-post.json` was written by THIS
 * file at the pinned ref - the last commit with the routes on Express - from the legacy app served directly
 * (`http.createServer(app)`), after checking that the gateway's fall-through answered the same bytes:
 *
 *   P2_RECORD_BUILDING_POST=1 npx vitest run src/gateway/building-post-handover.test.ts
 *
 * Without the variable the gateway's answer to every SCENARIO must equal its recording: status, status message,
 * every raw header IN WIRE ORDER (only `Date` masked), the body byte for byte, and the rows the request left - the
 * Buildings, their Properties and Addresses, the generated Units and their pm RentalProfiles (MONEY: the default
 * rent as given), and the audit rows. The RETIRED scenarios (POST /branches) are recorded at the pin as Express
 * answered them, and after it must answer the legacy app's own 404 and write nothing.
 *
 * It carries what the write comparator cannot: a 500 with no declared fault (a default floor beyond the floors,
 * thrown inside the unit generation AFTER the Building's transaction committed), the plan's unit cap (never
 * refused: units are never counted), and the Company's extra-building grants (CompanyOverride) in both spellings -
 * the MongoDB one and the PostgreSQL client's enum value - which the fixture of the comparator holds none of.
 *
 * Every scenario starts from a freshly seeded in-memory database (src/test-support/fake-prisma.ts) and runs in a
 * fixed order on ONE app instance per arm, so the rate limiter's counts are the same at each step on the recording
 * and on the replay. A real JWT is minted per actor, so the REAL authenticate runs.
 *
 * PHASE 3 (#155, the unit-type rulings of 7 Dec extended to units). A generated Unit's default rent is a rent: from
 * Phase 3 a default finer than a cent is refused before anything is written. The two scenarios that sent one answer
 * differently ON PURPOSE; they are listed in RULED with their ruling and hand-written answers and leave the byte
 * replay. Every other scenario still replays its recording unchanged.
 */
const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "building-post-handover-test-secret-32-chars";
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

const RECORDING = path.join(__dirname, "__recordings__", "building-post.json");
const RECORD = process.env.P2_RECORD_BUILDING_POST === "1";

const C = "665f0000000000000000c001";
const C_OFF = "665f0000000000000000c002";
const PLAN = "665f00000000000000000e01";
const B = "665f0000000000000000b001"; // the manager's
const B_GONE = "665f0000000000000000b002";
const B_HEAD = "665f0000000000000000b004"; // the Company's head office
const ORIGIN = "http://localhost:3000"; // on the legacy app's whitelist unconditionally
const MOGADISHU = { latitude: 2.0371, longitude: 45.3438, accuracyM: 8 };
const users = {
  admin: { id: "665f0000000000000000a001", email: "admin@x.test", name: "Ayan", role: "ADMIN", companyId: C },
  adminNoCompany: { id: "665f0000000000000000a002", email: "nocompany@x.test", name: "Nur", role: "ADMIN", companyId: null },
  adminOff: { id: "665f0000000000000000a003", email: "off@x.test", name: "Omar", role: "ADMIN", companyId: C_OFF },
  manager: { id: "665f0000000000000000a004", email: "manager@x.test", name: "Hassan", role: "MANAGER", companyId: C },
  managerUnassigned: { id: "665f0000000000000000a005", email: "unassigned@x.test", name: "Hodan", role: "MANAGER", companyId: C },
  managerGone: { id: "665f0000000000000000a006", email: "gone@x.test", name: "Guled", role: "MANAGER", companyId: C },
  tenant: { id: "665f0000000000000000a008", email: "tenant@x.test", name: "Tahliil", role: "TENANT", companyId: C },
  global: { id: "665f0000000000000000a009", email: "global@x.test", name: "Gacal", role: "GLOBAL_ADMIN", companyId: null },
};
type Actor = keyof typeof users;

/**
 * What a scenario's Company holds beyond the default: the default plan has room for ten Buildings and caps Units
 * at ONE (never refused). `full` fills the plan (3 Buildings allowed, 3 live); the grants are CompanyOverride rows.
 */
type Seed = "default" | "full" | "full+grant-mongo" | "full+grant-postgres" | "full+grant-revoked" | "full+grant-future";

function fresh(seed: Seed = "default") {
  h.db = new FakePrisma({ schema: true });
  const full = seed !== "default";
  h.db.seed("subscriptionPlan", { id: PLAN, name: "Growth", monthlyPrice: 10, setupPrice: 0, maxBuildings: full ? 3 : 10, maxUnits: 1, maxStaffUsers: 5, isActive: true, isDeleted: false });
  h.db.seed("company", { id: C, name: "Demo", country: "Somalia", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false, maxBuildings: 3, currentPlanId: PLAN });
  h.db.seed("company", { id: C_OFF, name: "Switched off", currency: "USD", timezone: "Africa/Mogadishu", isActive: false, isDeleted: false });
  for (const u of Object.values(users)) h.db.seed("user", { ...u, password: "x", isDeleted: false, isActive: true });
  h.db.seed("building", { id: B, companyId: C, name: "Waberi Heights", country: "Somalia", isDeleted: false, isActive: true, isHeadOffice: false });
  h.db.seed("building", { id: B_GONE, companyId: C, name: "Demolished", isDeleted: true, isActive: false });
  h.db.seed("building", { id: B_HEAD, companyId: C, name: "Head Office", isDeleted: false, isActive: true, isHeadOffice: true });
  if (full) h.db.seed("building", { id: "665f0000000000000000b005", companyId: C, name: "Bakara Plaza", isDeleted: false, isActive: true, isHeadOffice: false });
  h.db.seed("staffAssignment", { id: "665f00000000000000005a01", companyId: C, userId: users.manager.id, buildingId: B, role: "MANAGER", isActive: true, isDeleted: false });
  h.db.seed("staffAssignment", { id: "665f00000000000000005a02", companyId: C, userId: users.managerGone.id, buildingId: B_GONE, role: "MANAGER", isActive: true, isDeleted: false });
  const grant = (kind: string, extra: Record<string, unknown> = {}) =>
    h.db.seed("companyOverride", { id: "665f00000000000000000f01", companyId: C, kind, buildings: 2, startsOn: new Date("2026-11-01T00:00:00.000Z"), endsOn: null, reason: "two more buildings for the season", revokedAt: null, ...extra });
  if (seed === "full+grant-mongo") grant("extra_buildings");
  // The PostgreSQL client hands CompanyOverride.kind back as its enum VALUE (CompanyOverrideKind.EXTRA_BUILDINGS).
  if (seed === "full+grant-postgres") grant("EXTRA_BUILDINGS");
  if (seed === "full+grant-revoked") grant("extra_buildings", { revokedAt: new Date("2026-12-01T00:00:00.000Z") });
  if (seed === "full+grant-future") grant("EXTRA_BUILDINGS", { startsOn: new Date("2027-01-01T00:00:00.000Z") });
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
  method?: string;
  path: string;
  headers?: Record<string, string>;
  json?: unknown;
  raw?: string;
  contentType?: string;
  faultOn?: string;
  seed?: Seed;
};
const ADMIN = "/api/v1/admin/buildings";
const BRANCHES = "/api/v1/admin/branches";
const MANAGER = "/api/v1/manager/buildings";
const REGISTER = {
  name: "  Hodan Towers  ",
  code: "  HT-01  ",
  description: "Twelve floors",
  buildingKind: "MIXED_USE",
  streetAddress: "Maka Al Mukarama Road",
  city: "Hodan",
  country: "Somalia",
  phone: " +252 61 000 0000 ",
  email: "",
  managerEmail: "  ops@x.test ",
  floors: "12",
  yearBuilt: 2015,
  parkingSpaces: 0,
  amenities: ["Lift", "Generator"],
  notes: "registered",
  pin: MOGADISHU,
};
const UNITS = {
  name: "Dayax Residence",
  streetAddress: "Dayax Road",
  floors: 2,
  autoGenerate: { enabled: true, unitPrefix: "A-", numberingScheme: "floor_based", padLength: 2, unitsPerFloor: [2, 1, 4], defaultSizeSqft: "55.5", defaultMonthlyRent: "412.125" },
};

/** In order. Do not reorder: the rate limiter's headers count every request before each one. */
const SCENARIOS: Scenario[] = [
  { name: "admin 201 registered, allowed Origin: Property, Address with the pin, Building, audit row", actor: "admin", path: ADMIN, json: REGISTER, headers: { origin: ORIGIN } },
  { name: "admin 201 with generated Units floor_based: each with its RentalProfile, the sub-cent default rent as given", actor: "admin", path: ADMIN, json: UNITS },
  { name: "admin 201 totalUnits on a default floor, sequential from 7, a deliberate zero rent", actor: "admin", path: ADMIN, json: { name: "Totals", floors: 3, totalUnits: 2, autoGenerate: { enabled: true, defaultFloor: 2, startNumber: 7, defaultMonthlyRent: 0 } } },
  { name: "admin 201 floor_letter numbering, per-floor counts beyond the floors are cut", actor: "admin", path: ADMIN, json: { name: "Letters", floors: 2, autoGenerate: { enabled: true, numberingScheme: "floor_letter", unitsPerFloor: [1, 2, 9] } } },
  { name: "admin 201 autoGenerate disabled generates nothing", actor: "admin", path: ADMIN, json: { name: "Disabled", city: "Wadajir", autoGenerate: { enabled: false, unitsPerFloor: [5] } } },
  { name: "admin 201 a name only: floors default to 1, no Address fields", actor: "admin", path: ADMIN, json: { name: "Bare" } },
  { name: "admin 201 a form-encoded body (the urlencoded parser)", actor: "admin", path: ADMIN, raw: "name=From+a+form&city=Hamar&floors=2", contentType: "application/x-www-form-urlencoded" },
  { name: "admin 201 behind a proxy: X-Forwarded-For decides req.ip in the audit row", actor: "admin", path: ADMIN, json: { name: "Proxied" }, headers: { "x-forwarded-for": "203.0.113.7" } },
  { name: "admin 201 isHeadOffice false beside a head office", actor: "admin", path: ADMIN, json: { name: "Branch Two", isHeadOffice: false } },
  { name: "admin 201 a plan capping Units at one: two generated Units are not refused (units are never counted)", actor: "admin", path: ADMIN, json: { name: "Capped", floors: 1, totalUnits: 2, autoGenerate: { enabled: true } } },
  { name: "admin 403 the plan is full: PLAN_LIMIT_EXCEEDED before anything is written", actor: "admin", path: ADMIN, json: { name: "One Too Many" }, seed: "full" },
  { name: "admin 201 the plan is full but an extra_buildings grant (MongoDB spelling) makes room", actor: "admin", path: ADMIN, json: { name: "Granted Mongo" }, seed: "full+grant-mongo" },
  { name: "admin 201 the plan is full but an EXTRA_BUILDINGS grant (the PostgreSQL client's enum value) makes room", actor: "admin", path: ADMIN, json: { name: "Granted Postgres" }, seed: "full+grant-postgres" },
  { name: "admin 403 the plan is full and the grant is revoked: it counts for nothing", actor: "admin", path: ADMIN, json: { name: "Revoked Grant" }, seed: "full+grant-revoked" },
  { name: "admin 403 the plan is full and the grant starts next year: it counts for nothing yet", actor: "admin", path: ADMIN, json: { name: "Future Grant" }, seed: "full+grant-future" },
  { name: "admin 400 a second head office", actor: "admin", path: ADMIN, json: { name: "Second Head", isHeadOffice: true } },
  { name: "admin 400 a pin outside the country, nothing saved", actor: "admin", path: ADMIN, json: { name: "Abroad", country: "Somalia", pin: { latitude: 45.3438, longitude: 2.0371 } } },
  { name: "admin 400 a malformed pin: the field-errors shape", actor: "admin", path: ADMIN, json: { name: "Bad Pin", pin: { latitude: 120, longitude: 45 } } },
  { name: "admin 400 autoGenerate without unit counts", actor: "admin", path: ADMIN, json: { name: "No Counts", floors: 2, autoGenerate: { enabled: true } } },
  { name: "admin 400 autoGenerate with counts but no floors", actor: "admin", path: ADMIN, json: { name: "No Floors", totalUnits: 4, autoGenerate: { enabled: true } } },
  { name: "admin 400 autoGenerate over 500 Units", actor: "admin", path: ADMIN, json: { name: "Too Many", floors: 1, totalUnits: 501, autoGenerate: { enabled: true } } },
  { name: "admin 400 autoGenerate over 500 per-floor Units", actor: "admin", path: ADMIN, json: { name: "Too Many Floors", floors: 2, autoGenerate: { enabled: true, unitsPerFloor: [300, 201] } } },
  { name: "admin 400 a negative default rent", actor: "admin", path: ADMIN, json: { name: "Negative", floors: 1, totalUnits: 1, autoGenerate: { enabled: true, defaultMonthlyRent: -1 } } },
  { name: "admin 400 an empty body", actor: "admin", path: ADMIN, json: {} },
  { name: "admin 400 no body at all", actor: "admin", path: ADMIN },
  { name: "admin 400 a JSON array body", actor: "admin", path: ADMIN, json: ["x"] },
  { name: "admin 400 several fields wrong at once", actor: "admin", path: ADMIN, json: { name: "   ", floors: 0, email: "not-an-email", isHeadOffice: "yes", buildingKind: "CASTLE" } },
  { name: "admin 400, user has no company", actor: "adminNoCompany", path: ADMIN, json: { name: "x" } },
  { name: "admin 500 a default floor beyond the floors: the Building stays, no Unit, no audit row", actor: "admin", path: ADMIN, json: { name: "Floor Beyond", streetAddress: "Beyond Road", floors: 2, totalUnits: 3, autoGenerate: { enabled: true, defaultFloor: 5 } } },
  { name: "admin 500 the unit generation fails at a RentalProfile: its Units roll back, the Building stays", actor: "admin", path: ADMIN, json: { name: "Half Units", floors: 1, totalUnits: 2, autoGenerate: { enabled: true, defaultMonthlyRent: 300 } }, faultOn: "rentalProfile" },
  { name: "admin 500 the audit write fails after both transactions: the Building and its Units stay", actor: "admin", path: ADMIN, json: { name: "Half Audit", floors: 1, totalUnits: 1, autoGenerate: { enabled: true, defaultMonthlyRent: "99.995" } }, faultOn: "auditLog" },
  { name: "admin 500 the Building's own transaction fails at the Address: nothing is written", actor: "admin", path: ADMIN, json: { name: "No Address", streetAddress: "Nowhere Road" }, faultOn: "address" },
  { name: "admin 500, malformed JSON answered by the legacy error middleware", actor: "admin", path: ADMIN, raw: '{"name": ', contentType: "application/json" },
  { name: "admin 500, disallowed Origin answered by the legacy error middleware", actor: "admin", path: ADMIN, json: { name: "x" }, headers: { origin: "https://not-allowed.example" } },
  { name: "a /buildings path whose query names /branches is labelled Branch (resourceLabel reads originalUrl)", actor: "admin", path: `${ADMIN}?from=/branches`, json: { name: "Labelled" } },
  { name: "401 no token, allowed Origin", actor: null, path: ADMIN, json: { name: "x" }, headers: { origin: ORIGIN } },
  { name: "401 no token and an invalid body: the guard first", actor: null, path: ADMIN, json: { name: 5 } },
  { name: "401 invalid token", actor: "admin", token: "bad-signature", path: ADMIN, json: { name: "x" } },
  { name: "401 expired token", actor: "admin", token: "expired", path: ADMIN, json: { name: "x" } },
  { name: "403 company switched off (COMPANY_DISABLED), admin mount", actor: "adminOff", path: ADMIN, json: { name: "x" } },
  { name: "403 role MANAGER on the admin mount", actor: "manager", path: ADMIN, json: { name: "x" } },
  { name: "403 role TENANT on the admin mount", actor: "tenant", path: ADMIN, json: { name: "x" } },
  { name: "403 role GLOBAL_ADMIN on the admin mount", actor: "global", path: ADMIN, json: { name: "x" } },
  { name: "manager 403 MANAGER_CREATE_BUILDING_FORBIDDEN, allowed Origin", actor: "manager", path: MANAGER, json: { name: "Manager's" }, headers: { origin: ORIGIN } },
  { name: "manager 403 MANAGER_CREATE_BUILDING_FORBIDDEN with an invalid body: the stub reads none", actor: "manager", path: MANAGER, json: { name: 5 } },
  { name: "manager 403 MANAGER_CREATE_BUILDING_FORBIDDEN with no body", actor: "manager", path: MANAGER },
  { name: "manager 403 MANAGER_NO_BUILDING", actor: "managerUnassigned", path: MANAGER, json: { name: "x" } },
  { name: "manager 404 BUILDING_NOT_FOUND (assigned building deleted)", actor: "managerGone", path: MANAGER, json: { name: "x" } },
  { name: "manager 403 role ADMIN on the manager mount", actor: "admin", path: MANAGER, json: { name: "x" } },
  { name: "manager 401 no token", actor: null, path: MANAGER, json: { name: "x" } },
  { name: "trailing slash and upper case reach the same route", actor: "admin", path: "/API/v1/admin/Buildings/", json: { name: "Cased" } },
  { name: "manager: trailing slash and upper case reach the same route", actor: "manager", path: "/api/v1/MANAGER/buildings/", json: { name: "Cased" } },
  { name: "preflight OPTIONS, allowed Origin", method: "OPTIONS", actor: null, path: ADMIN, headers: { origin: ORIGIN, "access-control-request-method": "POST", "access-control-request-headers": "content-type,authorization" } },
  { name: "neighbour still on Express: GET /buildings", method: "GET", actor: "admin", path: ADMIN },
  { name: "neighbour still on Express: GET /buildings/:id", method: "GET", actor: "admin", path: `${ADMIN}/${B}` },
  { name: "neighbour still on Express: GET /branches", method: "GET", actor: "admin", path: BRANCHES },
  { name: "neighbour: POST under an id answers the legacy 404", actor: "admin", path: `${ADMIN}/${B}`, json: { name: "x" } },
];

/**
 * THE RETIRED DOOR (owner ruling, 6 Dec): POST /admin/branches, the ownerless registration. Recorded at the pin as
 * Express answered it (createBuilding, the alias's own word "Branch"); after it, no route answers it: the
 * legacy app's 404, whoever asks (ADR-060: the Express router whose guards refused first is gone).
 */
const RETIRED: Scenario[] = [
  { name: "branches 201 registered at the pin: the alias's own word, Branch", actor: "admin", path: BRANCHES, json: { name: "Branch Door", streetAddress: "Door Road" }, headers: { origin: ORIGIN } },
  { name: "branches 201 with generated Units at the pin", actor: "admin", path: BRANCHES, json: { name: "Branch Units", floors: 1, totalUnits: 2, autoGenerate: { enabled: true, defaultMonthlyRent: 250 } } },
  { name: "branches 400 the schema refuses at the pin", actor: "admin", path: BRANCHES, json: { name: 5 } },
  { name: "branches 401 no token", actor: null, path: BRANCHES, json: { name: "x" } },
  { name: "branches 403 role MANAGER on the admin mount", actor: "manager", path: BRANCHES, json: { name: "x" } },
  { name: "branches: trailing slash and upper case", actor: "admin", path: "/api/v1/ADMIN/Branches/", json: { name: "Cased Branch" } },
];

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
  return { method: s.method ?? "POST", path: s.path, headers, body };
}

/**
 * THE OWNER-RULED SCENARIOS (#155: RUN.md backlog row 15 extended to the Unit's rents, on the recommendation;
 * docs plans/phase-3/01-first-money-write.md slice 3-3: "POST /buildings unit generation"). Judged as
 * units-handover.test.ts judges its own: an entry that no longer differs from its recording fails; an answer that
 * is not exactly the hand-written one fails (status, every body byte as JSON, every recorded header but Content-Length
 * and ETag); an entry with no ruling fails. `rows: "fixture"` = nothing was written: every row exactly as the
 * scenario's own seed left it.
 * NOTE what this costs: "admin 500 the audit write fails after both transactions" sent "99.995", so it no longer
 * reaches the audit write; that branch's order is held by create-building.test.ts (the service, on its ports).
 */
const NOT_CENTS = { success: false, error: { autoGenerate: ["Must be a number from 0 with at most two decimals"] } };
const RULED: Record<string, { ruling: string; status: number; body: unknown; rows: "fixture" }> = {
  "admin 201 with generated Units floor_based: each with its RentalProfile, the sub-cent default rent as given": { ruling: "7 Dec, #155 item 1, backlog 15: a default rent of \"412.125\" is finer than a cent", status: 400, body: NOT_CENTS, rows: "fixture" },
  "admin 500 the audit write fails after both transactions: the Building and its Units stay": { ruling: "7 Dec, #155 item 1, backlog 15: a default rent of \"99.995\" is finer than a cent, refused before anything is written", status: 400, body: NOT_CENTS, rows: "fixture" },
};
const BODY_DERIVED_HEADERS = new Set(["content-length", "etag"]);
const headersBut = (headers: unknown) => (headers as Array<[string, string]>).filter(([n]) => !BODY_DERIVED_HEADERS.has(n.toLowerCase()));
/** Each ruled scenario's rows exactly as its own seed leaves them: what a ruled write that writes nothing leaves. */
const fixtureRows = new Map<string, unknown>();

type Recorded = { name: string; request: { method: string; path: string }; answer: ReturnType<typeof comparable>; rows: unknown };
const rowsOf = async () => ({
  buildings: await h.db.asGlobalClient.building.findMany({ orderBy: { id: "asc" } }),
  properties: await h.db.asGlobalClient.property.findMany({ orderBy: { id: "asc" } }),
  addresses: await h.db.asGlobalClient.address.findMany({ orderBy: { id: "asc" } }),
  units: await h.db.asGlobalClient.unit.findMany({ orderBy: { id: "asc" } }),
  rentalProfiles: await h.db.asGlobalClient.rentalProfile.findMany({ orderBy: { id: "asc" } }),
  auditLogs: await h.db.asGlobalClient.auditLog.findMany({ orderBy: { id: "asc" } }),
});

async function run(base: string, s: Scenario): Promise<{ answer: RawAnswer; rows: unknown }> {
  fresh(s.seed);
  if (s.faultOn) h.db.failOn.add(s.faultOn);
  const answer = await send(base, request(s));
  return { answer, rows: await rowsOf() };
}

let arms: Arms;
const realConnect = net.Socket.prototype.connect;
const gatewayAnswers: Array<{ answer: RawAnswer; rows: unknown }> = [];
const legacyAnswers: Array<{ answer: RawAnswer; rows: unknown }> = [];
const retiredGateway: Array<{ answer: RawAnswer; rows: unknown }> = [];
const retiredLegacy: Array<{ answer: RawAnswer; rows: unknown }> = [];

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
  for (const s of [...SCENARIOS, ...RETIRED]) (SCENARIOS.includes(s) ? gatewayAnswers : retiredGateway).push(await run(arms.after, s));
  for (const s of [...SCENARIOS, ...RETIRED]) (SCENARIOS.includes(s) ? legacyAnswers : retiredLegacy).push(await run(arms.before, s));
  for (const s of SCENARIOS.filter((x) => RULED[x.name])) {
    fresh(s.seed);
    fixtureRows.set(s.name, JSON.parse(JSON.stringify(await rowsOf())));
  }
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
type Row = Record<string, unknown>;
type Rows = { buildings: Row[]; properties: Row[]; addresses: Row[]; units: Row[]; rentalProfiles: Row[]; auditLogs: Row[] };
const rows = (name: string) => gatewayAnswers[at(name)].rows as Rows;
/** The seeded Buildings: 3 by default (a 4th when the plan is full). A scenario's own are the rest. */
const added = (name: string) => rows(name).buildings.filter((b) => ![B, B_GONE, B_HEAD, "665f0000000000000000b005"].includes(b.id as string));

describe("#109: POST /buildings through the gateway answers its Express recording, byte for byte", () => {
  it.runIf(RECORD)("RECORDING at the pinned ref: the legacy app answers, and the gateway's fall-through answered the same bytes", () => {
    for (let i = 0; i < SCENARIOS.length; i++) {
      expect(comparable(gatewayAnswers[i].answer), SCENARIOS[i].name).toEqual(comparable(legacyAnswers[i].answer));
      expect(gatewayAnswers[i].rows, SCENARIOS[i].name).toEqual(legacyAnswers[i].rows);
    }
    for (let i = 0; i < RETIRED.length; i++) {
      expect(comparable(retiredGateway[i].answer), RETIRED[i].name).toEqual(comparable(retiredLegacy[i].answer));
      expect(retiredGateway[i].rows, RETIRED[i].name).toEqual(retiredLegacy[i].rows);
    }
    const recordOf = (list: Scenario[], answers: Array<{ answer: RawAnswer; rows: unknown }>): Recorded[] =>
      list.map((s, i) => {
        const r = request(s);
        return { name: s.name, request: { method: r.method, path: r.path }, answer: comparable(answers[i].answer), rows: JSON.parse(JSON.stringify(answers[i].rows)) };
      });
    fs.mkdirSync(path.dirname(RECORDING), { recursive: true });
    fs.writeFileSync(
      RECORDING,
      JSON.stringify(
        {
          $comment:
            "Written by building-post-handover.test.ts with P2_RECORD_BUILDING_POST=1 at the pinned ref (the last commit with POST /buildings and POST /branches on Express). Raw answers of the legacy app served directly; Date masked; bodies base64. `retired` is the /branches door as Express answered it before the owner's ruling of 6 Dec retired it.",
          scenarios: recordOf(SCENARIOS, legacyAnswers),
          retired: recordOf(RETIRED, retiredLegacy),
        },
        null,
        2,
      ) + "\n",
    );
  });

  it.skipIf(RECORD)("every scenario NOT owner-ruled: the gateway's raw answer and the rows it left equal the recording", () => {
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
      expect(JSON.parse(JSON.stringify(gatewayAnswers[i].rows)), rec.name).toEqual(rec.rows);
    }
  });

  it.skipIf(RECORD)("every OWNER-RULED scenario (#155): still differs from its recording, and answers exactly its hand-written answer", () => {
    const recording = JSON.parse(fs.readFileSync(RECORDING, "utf8")) as { scenarios: Recorded[] };
    const names = SCENARIOS.map((s) => s.name);
    for (const [name, ruled] of Object.entries(RULED)) {
      expect(names, `ruled entry "${name}" names no scenario`).toContain(name);
      expect(ruled.ruling, `ruled entry "${name}" has no ruling`).toMatch(/^7 Dec, #155 item 1, backlog 15: /);
      const i = at(name);
      const rec = recording.scenarios[i];
      const got = comparable(gatewayAnswers[i].answer);
      const differs = got.status !== rec.answer.status || got.body !== rec.answer.body || JSON.stringify(JSON.parse(JSON.stringify(gatewayAnswers[i].rows))) !== JSON.stringify(rec.rows);
      expect(differs, `${name}: no longer differs from the Express recording`).toBe(true);
      expect(got.status, name).toBe(ruled.status);
      expect(JSON.parse(Buffer.from(got.body, "base64").toString("utf8")), name).toEqual(ruled.body);
      expect(headersBut(got.headers), `${name} (headers but Content-Length and ETag)`).toEqual(headersBut(rec.answer.headers));
      expect(JSON.parse(JSON.stringify(gatewayAnswers[i].rows)), `${name} (rows)`).toEqual(fixtureRows.get(name));
    }
  });

  it("the scenarios answer what they are named for (so a recording of the wrong thing cannot pass)", () => {
    const okName = "admin 201 registered, allowed Origin: Property, Address with the pin, Building, audit row";
    const ok = body(okName);
    expect(ok).toMatchObject({ success: true, message: "Building created successfully", unitsCreated: 0, data: { name: "Hodan Towers", code: "HT-01", city: "Hodan", streetAddress: "Maka Al Mukarama Road", address: "Maka Al Mukarama Road", floors: 12, email: null, managerEmail: "ops@x.test", isActive: true, companyId: C } });
    expect(ok.data).not.toHaveProperty("addressId");
    expect(ok.data).not.toHaveProperty("pin");
    const okRows = rows(okName);
    expect(added(okName)).toHaveLength(1);
    expect(okRows.properties).toHaveLength(1);
    expect(okRows.properties[0]).toMatchObject({ companyId: C, name: "Hodan Towers" });
    expect(added(okName)[0]).toMatchObject({ propertyId: okRows.properties[0].id, addressId: okRows.addresses[0].id });
    expect(okRows.addresses[0]).toMatchObject({ latitude: 2.0371, longitude: 45.3438, coordinateAccuracyM: 8 });
    expect(okRows.auditLogs).toHaveLength(1);
    expect(okRows.auditLogs[0]).toMatchObject({ action: "CREATE", entityType: "BUILDING", description: "Created building: Hodan Towers", metadata: { buildingName: "Hodan Towers", isHeadOffice: false, unitsAutoGenerated: 0 } });

    // MONEY (#155 item 1, ruled): a default rent finer than a cent ("412.125") is refused, and nothing is written.
    const units = "admin 201 with generated Units floor_based: each with its RentalProfile, the sub-cent default rent as given";
    expect(body(units)).toEqual(NOT_CENTS);
    expect(added(units)).toHaveLength(0);
    expect(rows(units).units).toHaveLength(0);
    const totals = "admin 201 totalUnits on a default floor, sequential from 7, a deliberate zero rent";
    expect(rows(totals).units.map((u) => [u.unitNumber, u.floorNumber, u.monthlyRent])).toEqual([["7", 2, 0], ["8", 2, 0]]);
    expect(rows(totals).rentalProfiles.map((p) => p.monthlyRent)).toEqual([0, 0]);
    expect(body("admin 201 autoGenerate disabled generates nothing").unitsCreated).toBe(0);
    expect(body("admin 201 a form-encoded body (the urlencoded parser)").data).toMatchObject({ name: "From a form", city: "Hamar", floors: 2 });
    expect(body("admin 201 a plan capping Units at one: two generated Units are not refused (units are never counted)").unitsCreated).toBe(2);

    expect(body("admin 403 the plan is full: PLAN_LIMIT_EXCEEDED before anything is written")).toMatchObject({ success: false, code: "PLAN_LIMIT_EXCEEDED", limit: 3, current: 3, planName: "Growth", requested: 1 });
    expect(added("admin 403 the plan is full: PLAN_LIMIT_EXCEEDED before anything is written")).toHaveLength(0);
    // #155 F-D: the Company's extra-building grant counts in the PostgreSQL client's spelling as in MongoDB's.
    expect(status("admin 201 the plan is full but an extra_buildings grant (MongoDB spelling) makes room")).toBe(201);
    expect(status("admin 201 the plan is full but an EXTRA_BUILDINGS grant (the PostgreSQL client's enum value) makes room")).toBe(201);
    expect(body("admin 403 the plan is full and the grant is revoked: it counts for nothing")).toMatchObject({ code: "PLAN_LIMIT_EXCEEDED", limit: 3 });
    expect(body("admin 403 the plan is full and the grant starts next year: it counts for nothing yet")).toMatchObject({ code: "PLAN_LIMIT_EXCEEDED", limit: 3 });

    expect(body("admin 400 a second head office")).toEqual({ success: false, error: "Company already has a head office building" });
    expect(body("admin 400 a pin outside the country, nothing saved")).toMatchObject({ success: false, code: "PIN_OUT_OF_COUNTRY" });
    expect(added("admin 400 a pin outside the country, nothing saved")).toHaveLength(0);
    expect(Object.keys(body("admin 400 a malformed pin: the field-errors shape").error)).toEqual(["pin"]);
    expect(body("admin 400 autoGenerate without unit counts").error).toBe("Total units or per-floor unit counts are required to auto-generate apartments");
    expect(body("admin 400 autoGenerate with counts but no floors").error).toBe("Building floor count is required for auto-generation");
    expect(body("admin 400 autoGenerate over 500 Units").error).toBe("Maximum 500 units per auto-generation batch");
    expect(body("admin 400 autoGenerate over 500 per-floor Units").error).toBe("Maximum 500 units per auto-generation batch");
    expect(Object.keys(body("admin 400 a negative default rent").error)).toEqual(["autoGenerate"]);
    expect(Object.keys(body("admin 400 an empty body").error)).toEqual(["name"]);
    expect(Object.keys(body("admin 400 several fields wrong at once").error).sort()).toEqual(["buildingKind", "email", "floors", "isHeadOffice", "name"]);
    expect(body("admin 400, user has no company")).toEqual({ success: false, error: "Company ID required" });

    // THE PARTIAL FAILURES: what each leaves is the state the port must reproduce.
    const beyond = "admin 500 a default floor beyond the floors: the Building stays, no Unit, no audit row";
    expect(body(beyond)).toEqual({ success: false, error: "Failed to create building" });
    expect(added(beyond).map((b) => b.name)).toEqual(["Floor Beyond"]);
    expect(rows(beyond).properties).toHaveLength(1);
    expect(rows(beyond).addresses).toHaveLength(1);
    expect(rows(beyond).units).toHaveLength(0);
    expect(rows(beyond).auditLogs).toHaveLength(0);
    const halfUnits = "admin 500 the unit generation fails at a RentalProfile: its Units roll back, the Building stays";
    expect(added(halfUnits)).toHaveLength(1);
    expect(rows(halfUnits).units).toHaveLength(0);
    expect(rows(halfUnits).rentalProfiles).toHaveLength(0);
    expect(rows(halfUnits).auditLogs).toHaveLength(0);
    // #155 item 1 (ruled): its default rent "99.995" is refused before anything is written (see RULED's note).
    const halfAudit = "admin 500 the audit write fails after both transactions: the Building and its Units stay";
    expect(body(halfAudit)).toEqual(NOT_CENTS);
    expect(added(halfAudit)).toHaveLength(0);
    expect(rows(halfAudit).units).toHaveLength(0);
    const noAddress = "admin 500 the Building's own transaction fails at the Address: nothing is written";
    expect(added(noAddress)).toHaveLength(0);
    expect(rows(noAddress).properties).toHaveLength(0);

    expect(body("a /buildings path whose query names /branches is labelled Branch (resourceLabel reads originalUrl)").message).toBe("Branch created successfully");
    expect(status("401 no token and an invalid body: the guard first")).toBe(401);
    expect(body("401 expired token").code).toBe("TOKEN_EXPIRED");
    expect(body("403 company switched off (COMPANY_DISABLED), admin mount")).toMatchObject({ code: "COMPANY_READ_ONLY", reason: "COMPANY_DISABLED" });
    expect(body("403 role MANAGER on the admin mount").code).toBe("INSUFFICIENT_PERMISSIONS");
    for (const name of [
      "manager 403 MANAGER_CREATE_BUILDING_FORBIDDEN, allowed Origin",
      "manager 403 MANAGER_CREATE_BUILDING_FORBIDDEN with an invalid body: the stub reads none",
      "manager 403 MANAGER_CREATE_BUILDING_FORBIDDEN with no body",
    ]) {
      expect(body(name), name).toEqual({ success: false, error: "Building managers cannot create buildings", code: "MANAGER_CREATE_BUILDING_FORBIDDEN" });
      expect(added(name), name).toHaveLength(0);
    }
    expect(body("manager 403 MANAGER_NO_BUILDING").code).toBe("MANAGER_NO_BUILDING");
    expect(body("manager 404 BUILDING_NOT_FOUND (assigned building deleted)").code).toBe("BUILDING_NOT_FOUND");
    expect(status("trailing slash and upper case reach the same route")).toBe(201);
    expect(status("manager: trailing slash and upper case reach the same route")).toBe(403);
    expect(status("preflight OPTIONS, allowed Origin")).toBe(204);
    expect(status("neighbour still on Express: GET /buildings")).toBe(200);
    expect(status("neighbour still on Express: GET /buildings/:id")).toBe(200);
    expect(status("neighbour still on Express: GET /branches")).toBe(200);
    expect(status("neighbour: POST under an id answers the legacy 404")).toBe(404);
  });
});

describe("#109: POST /branches is retired - the ownerless registration door answers the legacy 404 and writes nothing", () => {
  it.skipIf(RECORD)("at the pin it registered a Branch; now the gateway and the legacy app alike answer what the legacy app answers an unknown route", () => {
    const recording = JSON.parse(fs.readFileSync(RECORDING, "utf8")) as { retired: Recorded[] };
    expect(recording.retired.map((r) => r.name)).toEqual(RETIRED.map((s) => s.name));
    const recorded = (i: number) => JSON.parse(Buffer.from(recording.retired[i].answer.body, "base64").toString("utf8") || "null");
    expect(recording.retired[0].answer.status).toBe(201);
    expect(recorded(0).message).toBe("Branch created successfully");
    expect(recorded(1).unitsCreated).toBe(2);
    for (let i = 0; i < RETIRED.length; i++) {
      const name = RETIRED[i].name;
      // Nothing serves it but the legacy app's own fall-through: the gateway answers exactly what Express now answers.
      expect(comparable(retiredGateway[i].answer), name).toEqual(comparable(retiredLegacy[i].answer));
      const r = retiredGateway[i].rows as Rows;
      expect(r.buildings.filter((b) => ![B, B_GONE, B_HEAD].includes(b.id as string)), name).toHaveLength(0);
      expect(r.properties, name).toHaveLength(0);
      expect(r.auditLogs, name).toHaveLength(0);
    }
    const now = (i: number) => ({ status: retiredGateway[i].answer.status, body: JSON.parse(retiredGateway[i].answer.body.toString("utf8") || "null") });
    // Everybody meets the legacy 404, signed in or not; at the pin the admin mount's guards refused the fourth and the fifth.
    expect([3, 4].map((i) => recording.retired[i].answer.status)).toEqual([401, 403]);
    for (let i = 0; i < RETIRED.length; i++) expect(now(i), RETIRED[i].name).toEqual({ status: 404, body: { error: "Route not found", path: RETIRED[i].path } });
  });
});

describe("#109: the route left Express on both registrations - nothing is live twice", () => {
  it.skipIf(RECORD)("the legacy app alone answers its 404 to each; the gateway's router holds the Nest routes", () => {
    for (const name of ["admin 201 registered, allowed Origin: Property, Address with the pin, Building, audit row", "manager 403 MANAGER_CREATE_BUILDING_FORBIDDEN, allowed Origin"]) {
      expect(legacyAnswers[at(name)].answer.status, name).toBe(404);
      expect(JSON.parse(legacyAnswers[at(name)].answer.body.toString("utf8")).error, name).toBe("Route not found");
    }
    const stack = (arms.gateway.getHttpAdapter().getInstance() as { router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> } }).router.stack;
    const routes = stack.filter((l) => l.route).map((l) => `${Object.keys(l.route!.methods).join(",")} ${l.route!.path}`);
    expect(routes).toEqual(expect.arrayContaining(["post /api/v1/admin/buildings", "post /api/v1/manager/buildings"]));
    expect(routes).not.toContain("post /api/v1/admin/branches");
  });
});

describe("#109: the rate limiter counts Nest-routed and legacy requests in one window", () => {
  it("after the scenarios, ported-route requests meet the 429 at the request number the recording met it", async () => {
    let n = SCENARIOS.length + RETIRED.length;
    let last: RawAnswer | null = null;
    for (;;) {
      n++;
      fresh();
      last = await send(arms.after, request({ name: "rate", actor: "admin", path: ADMIN, json: { name: `Rate ${n}` } }));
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
