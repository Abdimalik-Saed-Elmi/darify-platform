import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "fs";
import net from "net";
import path from "path";
import jwt from "jsonwebtoken";

/**
 * ISSUE #107 (P2-09, B5): PUT /buildings/:buildingId, ON ITS THREE REGISTRATIONS, ANSWERS EXACTLY WHAT
 * EXPRESS ANSWERED - RAW BYTES. The admin /buildings router, the manager /buildings router and the legacy
 * admin /branches alias (Building.Routes.ts buildCoreRoutes) all served updateBuilding; all three left
 * Express in one change, so no twin stays live. The shape of building-delete-handover.test.ts.
 *
 * The reference is a RECORDING (ADR-057), not a live twin: `__recordings__/building-put.json` was written
 * by THIS file at the pinned ref - the last commit with the Express route - from the legacy app served
 * directly (`http.createServer(app)`), after checking that the gateway's fall-through answered the same
 * bytes:
 *
 *   P2_RECORD_BUILDING_PUT=1 npx vitest run src/gateway/building-put-handover.test.ts
 *
 * Without the variable the gateway's answer to every scenario must equal its recording: status, status
 * message, every raw header IN WIRE ORDER (only `Date` masked), the body byte for byte, and the rows the
 * request left - the Building, its Address (synced from the edit, the pin on it) and the audit row.
 *
 * Every scenario starts from a freshly seeded in-memory database (src/test-support/fake-prisma.ts) and runs
 * in a fixed order on ONE app instance per arm, so the rate limiter's counts are the same at each step on
 * the recording and on the replay. A real JWT is minted per actor, so the REAL authenticate runs.
 */
const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "building-put-handover-test-secret-32-chars-x";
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

const RECORDING = path.join(__dirname, "__recordings__", "building-put.json");
const RECORD = process.env.P2_RECORD_BUILDING_PUT === "1";

const C = "665f0000000000000000c001";
const C_OFF = "665f0000000000000000c002";
const B = "665f0000000000000000b001"; // the manager's; its Address seeded, a pin on it
const B_GONE = "665f0000000000000000b002";
const B_OTHER = "665f0000000000000000b003"; // live, not the manager's, no Address yet (the sync creates one)
const B_HEAD = "665f0000000000000000b004"; // the Company's head office
const B_ELSEWHERE = "665f0000000000000000b005"; // another Company's
const B_KENYA = "665f0000000000000000b006"; // a Building in Kenya: only Somalia is boxed
const ADDRESS = "665f0000000000000000ad01";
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

function fresh() {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Demo", country: "Somalia", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  h.db.seed("company", { id: C_OFF, name: "Switched off", currency: "USD", timezone: "Africa/Mogadishu", isActive: false, isDeleted: false });
  for (const u of Object.values(users)) h.db.seed("user", { ...u, password: "x", isDeleted: false, isActive: true });
  h.db.seed("address", { id: ADDRESS, companyId: C, line: "KM4 Road", street: "KM4 Road", city: "Mogadishu", country: "Somalia", latitude: 2.04, longitude: 45.34, coordinateAccuracyM: 10, coordinateDecimals: 2, isDeleted: false });
  h.db.seed("building", { id: B, companyId: C, name: "Waberi Heights", address: "KM4 Road", streetAddress: "KM4 Road", city: "Mogadishu", country: "Somalia", addressId: ADDRESS, isDeleted: false, isActive: true, isHeadOffice: false });
  h.db.seed("building", { id: B_GONE, companyId: C, name: "Demolished", isDeleted: true, isActive: false });
  h.db.seed("building", { id: B_OTHER, companyId: C, name: "Bakara Plaza", city: "Hodan", country: "Somalia", isDeleted: false, isActive: true, isHeadOffice: false });
  h.db.seed("building", { id: B_HEAD, companyId: C, name: "Head Office", isDeleted: false, isActive: true, isHeadOffice: true });
  h.db.seed("building", { id: B_KENYA, companyId: C, name: "Westlands", country: "Kenya", isDeleted: false, isActive: true, isHeadOffice: false });
  h.db.seed("building", { id: B_ELSEWHERE, companyId: C_OFF, name: "Elsewhere", isDeleted: false, isActive: true });
  h.db.seed("staffAssignment", { id: "665f00000000000000005a01", companyId: C, userId: users.manager.id, buildingId: B, role: "MANAGER", isActive: true, isDeleted: false });
  h.db.seed("staffAssignment", { id: "665f00000000000000005a02", companyId: C, userId: users.managerGone.id, buildingId: B_GONE, role: "MANAGER", isActive: true, isDeleted: false });
}

const SECRET = () => process.env.JWT_SECRET_KEY as string;
function token(actor: Actor, kind: "valid" | "expired" | "bad-signature" = "valid"): string {
  const u = users[actor];
  const payload = { id: u.id, email: u.email, role: u.role, companyId: u.companyId ?? undefined };
  if (kind === "expired") return jwt.sign({ ...payload, exp: Math.floor(Date.now() / 1000) - 60 }, SECRET());
  return jwt.sign(payload, kind === "bad-signature" ? "another-secret-entirely-not-the-arms" : SECRET(), { expiresIn: "1h" });
}

type Scenario = { name: string; actor?: Actor | null; token?: "valid" | "expired" | "bad-signature"; method?: string; path: string; headers?: Record<string, string>; json?: unknown; raw?: string; contentType?: string; faultOn?: string };
const admin = (id: string) => `/api/v1/admin/buildings/${id}`;
const branch = (id: string) => `/api/v1/admin/branches/${id}`;
const manager = (id: string) => `/api/v1/manager/buildings/${id}`;
const EDIT = {
  code: "  WH-01  ",
  description: "Six floors",
  streetAddress: "Maka Al Mukarama Road",
  city: "Hodan",
  email: "",
  managerEmail: "  ops@x.test ",
  floors: "6",
  totalUnits: null,
  yearBuilt: 2015,
  parkingSpaces: 0,
  amenities: ["Lift", "Generator"],
  notes: "repainted",
  pin: MOGADISHU,
};

/** In order. Do not reorder: the rate limiter's headers count every request before each one. */
const SCENARIOS: Scenario[] = [
  { name: "admin 200 edited, allowed Origin: fields, the Address re-synced, the pin replaced", actor: "admin", path: admin(B), json: EDIT, headers: { origin: ORIGIN } },
  { name: "admin 200 no Address yet: the sync creates it, then the pin is set on it", actor: "admin", path: admin(B_OTHER), json: { streetAddress: "Wadnaha Road", pin: { latitude: "2.05", longitude: "45.35" } } },
  { name: "admin 200 the pin cleared by null", actor: "admin", path: admin(B), json: { pin: null } },
  { name: "admin 200 address only: streetAddress wins over address, both columns written", actor: "admin", path: admin(B_OTHER), json: { address: "Old Road", streetAddress: "New Road" } },
  { name: "admin 200 the head office itself may say isHeadOffice true", actor: "admin", path: admin(B_HEAD), json: { isHeadOffice: true, name: "  Head Office East  " } },
  { name: "admin 200 a form-encoded body (the urlencoded parser)", actor: "admin", path: admin(B), raw: "notes=from+a+form&city=Hamar", contentType: "application/x-www-form-urlencoded" },
  { name: "admin 200 behind a proxy: X-Forwarded-For decides req.ip in the audit row", actor: "admin", path: admin(B), json: { notes: "proxied" }, headers: { "x-forwarded-for": "203.0.113.7" } },
  { name: "admin 200 an edit that changes the country checks the pin against the new one", actor: "admin", path: admin(B_KENYA), json: { country: "Kenya", pin: { latitude: -1.2921, longitude: 36.8219 } } },
  { name: "admin 400 a second head office", actor: "admin", path: admin(B_OTHER), json: { isHeadOffice: true } },
  { name: "admin 400 a pin outside the country, nothing saved", actor: "admin", path: admin(B), json: { notes: "not saved", pin: { latitude: 45.3438, longitude: 2.0371 } } },
  { name: "admin 400 the country changed to Somalia in the same edit: the Somalia box applies", actor: "admin", path: admin(B_KENYA), json: { country: "Somalia", pin: { latitude: -1.2921, longitude: 36.8219 } } },
  { name: "admin 400 a malformed pin: the field-errors shape", actor: "admin", path: admin(B), json: { pin: { latitude: 120, longitude: 45 } } },
  { name: "admin 400 an empty body", actor: "admin", path: admin(B), json: {} },
  { name: "admin 400 no body at all", actor: "admin", path: admin(B) },
  { name: "admin 400 a JSON array body", actor: "admin", path: admin(B), json: ["x"] },
  { name: "admin 400 several fields wrong at once", actor: "admin", path: admin(B), json: { name: "   ", floors: 0, email: "not-an-email", isActive: "yes", buildingKind: "CASTLE" } },
  { name: "admin 404 soft-deleted Building (the body is valid)", actor: "admin", path: admin(B_GONE), json: { notes: "x" } },
  { name: "admin 400 soft-deleted Building with an invalid body: the schema before the lookup", actor: "admin", path: admin(B_GONE), json: { name: 5 } },
  { name: "admin 404 another Company's Building", actor: "admin", path: admin(B_ELSEWHERE), json: { notes: "x" } },
  { name: "admin 404 an id no row has", actor: "admin", path: admin("665f0000000000000000beef"), json: { notes: "x" } },
  { name: "admin 404 an id that is not an ObjectId", actor: "admin", path: admin("not-an-id"), json: { notes: "x" } },
  { name: "admin 400, user has no company", actor: "adminNoCompany", path: admin(B), json: { notes: "x" } },
  { name: "admin 500, the audit write fails after the edit (no transaction)", actor: "admin", path: admin(B), json: { notes: "half" }, faultOn: "auditLog" },
  { name: "admin 500, malformed JSON answered by the legacy error middleware", actor: "admin", path: admin(B), raw: '{"notes": ', contentType: "application/json" },
  { name: "admin 500, disallowed Origin answered by the legacy error middleware", actor: "admin", path: admin(B), json: { notes: "x" }, headers: { origin: "https://not-allowed.example" } },
  { name: "branch 200 edited: the alias's own word, Branch", actor: "admin", path: branch(B), json: { notes: "branch edit" }, headers: { origin: ORIGIN } },
  { name: "branch 404 soft-deleted: Branch not found", actor: "admin", path: branch(B_GONE), json: { notes: "x" } },
  { name: "branch 400 the schema refuses", actor: "admin", path: branch(B), json: { floors: "many" } },
  { name: "branch 400 a second head office", actor: "admin", path: branch(B), json: { isHeadOffice: true } },
  { name: "branch 500, the audit write fails", actor: "admin", path: branch(B), json: { notes: "half" }, faultOn: "auditLog" },
  { name: "branch 403 role MANAGER on the admin mount", actor: "manager", path: branch(B), json: { notes: "x" } },
  { name: "branch 401 no token", actor: null, path: branch(B), json: { notes: "x" } },
  { name: "a /buildings path whose query names /branches is labelled Branch (resourceLabel reads originalUrl)", actor: "admin", path: `${admin(B)}?from=/branches`, json: { notes: "q" } },
  { name: "401 no token, allowed Origin", actor: null, path: admin(B), json: { notes: "x" }, headers: { origin: ORIGIN } },
  { name: "401 no token and an invalid body: the guard first", actor: null, path: admin(B), json: { name: 5 } },
  { name: "401 invalid token", actor: "admin", token: "bad-signature", path: admin(B), json: { notes: "x" } },
  { name: "401 expired token", actor: "admin", token: "expired", path: admin(B), json: { notes: "x" } },
  { name: "403 company switched off (COMPANY_DISABLED), admin mount", actor: "adminOff", path: admin(B_ELSEWHERE), json: { notes: "x" } },
  { name: "403 role MANAGER on the admin mount", actor: "manager", path: admin(B), json: { notes: "x" } },
  { name: "403 role TENANT on the admin mount", actor: "tenant", path: admin(B), json: { notes: "x" } },
  { name: "403 role GLOBAL_ADMIN on the admin mount", actor: "global", path: admin(B), json: { notes: "x" } },
  { name: "manager 200, assigned building with a pin, allowed Origin", actor: "manager", path: manager(B), json: EDIT, headers: { origin: ORIGIN } },
  { name: "manager 403 BUILDING_ACCESS_DENIED: a Building not assigned, with an invalid body (403 before 400)", actor: "manager", path: manager(B_OTHER), json: { name: 5 } },
  { name: "manager 403 BUILDING_ACCESS_DENIED: a soft-deleted Building", actor: "manager", path: manager(B_GONE), json: { notes: "x" } },
  { name: "manager 400 the schema refuses on an assigned Building", actor: "manager", path: manager(B), json: { pin: "2,45" } },
  { name: "manager 400 a second head office", actor: "manager", path: manager(B), json: { isHeadOffice: true } },
  { name: "manager 500, the audit write fails", actor: "manager", path: manager(B), json: { notes: "half" }, faultOn: "auditLog" },
  { name: "manager 403 MANAGER_NO_BUILDING", actor: "managerUnassigned", path: manager(B), json: { notes: "x" } },
  { name: "manager 404 BUILDING_NOT_FOUND (assigned building deleted)", actor: "managerGone", path: manager(B), json: { notes: "x" } },
  { name: "manager 403 role ADMIN on the manager mount", actor: "admin", path: manager(B), json: { notes: "x" } },
  { name: "manager 401 no token", actor: null, path: manager(B), json: { notes: "x" } },
  { name: "trailing slash and upper case reach the same route", actor: "admin", path: `/API/v1/admin/Buildings/${B}/`, json: { notes: "case" } },
  { name: "branch: trailing slash and upper case reach the same route", actor: "admin", path: `/api/v1/ADMIN/Branches/${B}/`, json: { notes: "case" } },
  { name: "malformed param: a bad percent-escape as the id, allowed Origin", actor: "admin", path: admin("%E0%A4%A"), json: { notes: "x" }, headers: { origin: ORIGIN } },
  { name: "malformed param, no token: the legacy app authenticated first", actor: null, path: admin("%E0%A4%A"), json: { notes: "x" } },
  { name: "malformed param on the manager mount", actor: "manager", path: manager("%E0%A4%A"), json: { notes: "x" } },
  { name: "malformed param on the branch alias", actor: "admin", path: branch("%E0%A4%A"), json: { notes: "x" } },
  { name: "an encoded id is decoded before the lookup", actor: "admin", path: admin(encodeURIComponent(B).replace("b", "%62")), json: { notes: "encoded" } },
  { name: "preflight OPTIONS, allowed Origin", method: "OPTIONS", actor: null, path: admin(B), headers: { origin: ORIGIN, "access-control-request-method": "PUT", "access-control-request-headers": "content-type,authorization" } },
  { name: "neighbour still on Express: GET /buildings/:id", method: "GET", actor: "admin", path: admin(B) },
  { name: "neighbour still on Express: GET /branches/:id", method: "GET", actor: "admin", path: branch(B) },
  { name: "neighbour: PUT under the id answers the legacy 404", actor: "admin", path: `${admin(B)}/more`, json: { notes: "x" } },
  { name: "neighbour: PUT on the collection answers the legacy 404", actor: "admin", path: "/api/v1/admin/buildings", json: { notes: "x" } },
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
  return { method: s.method ?? "PUT", path: s.path, headers, body };
}

type Recorded = { name: string; request: { method: string; path: string }; answer: ReturnType<typeof comparable>; rows: unknown };
const rowsOf = async () => ({
  buildings: await h.db.asGlobalClient.building.findMany({ orderBy: { id: "asc" } }),
  addresses: await h.db.asGlobalClient.address.findMany({ orderBy: { id: "asc" } }),
  auditLogs: await h.db.asGlobalClient.auditLog.findMany({ orderBy: { id: "asc" } }),
});

async function run(base: string, s: Scenario): Promise<{ answer: RawAnswer; rows: unknown }> {
  fresh();
  if (s.faultOn) h.db.failOn.add(s.faultOn);
  const answer = await send(base, request(s));
  return { answer, rows: await rowsOf() };
}

let arms: Arms;
const realConnect = net.Socket.prototype.connect;
const gatewayAnswers: Array<{ answer: RawAnswer; rows: unknown }> = [];
const legacyAnswers: Array<{ answer: RawAnswer; rows: unknown }> = [];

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
type Rows = { buildings: Array<Record<string, unknown>>; addresses: Array<Record<string, unknown>>; auditLogs: Array<Record<string, unknown>> };
const rows = (name: string) => gatewayAnswers[at(name)].rows as Rows;

describe("#107: PUT /buildings/:buildingId through the gateway answers its Express recording, byte for byte", () => {
  it.runIf(RECORD)("RECORDING at the pinned ref: the legacy app answers, and the gateway's fall-through answered the same bytes", () => {
    for (let i = 0; i < SCENARIOS.length; i++) {
      expect(comparable(gatewayAnswers[i].answer), SCENARIOS[i].name).toEqual(comparable(legacyAnswers[i].answer));
      expect(gatewayAnswers[i].rows, SCENARIOS[i].name).toEqual(legacyAnswers[i].rows);
    }
    const recorded: Recorded[] = SCENARIOS.map((s, i) => {
      const r = request(s);
      return { name: s.name, request: { method: r.method, path: r.path }, answer: comparable(legacyAnswers[i].answer), rows: JSON.parse(JSON.stringify(legacyAnswers[i].rows)) };
    });
    fs.mkdirSync(path.dirname(RECORDING), { recursive: true });
    fs.writeFileSync(RECORDING, JSON.stringify({ $comment: "Written by building-put-handover.test.ts with P2_RECORD_BUILDING_PUT=1 at the pinned ref (the last commit with PUT /buildings/:buildingId on Express). Raw answers of the legacy app served directly; Date masked; bodies base64.", scenarios: recorded }, null, 2) + "\n");
  });

  it.skipIf(RECORD)("every scenario: the gateway's raw answer and the rows it left equal the recording", () => {
    const recording = JSON.parse(fs.readFileSync(RECORDING, "utf8")) as { scenarios: Recorded[] };
    expect(recording.scenarios.map((r) => r.name)).toEqual(SCENARIOS.map((s) => s.name));
    for (let i = 0; i < SCENARIOS.length; i++) {
      const rec = recording.scenarios[i];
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

  it("the scenarios answer what they are named for (so a recording of the wrong thing cannot pass)", () => {
    const okName = "admin 200 edited, allowed Origin: fields, the Address re-synced, the pin replaced";
    const ok = body(okName);
    expect(ok).toMatchObject({ success: true, message: "Building updated successfully", data: { id: B, code: "WH-01", city: "Hodan", streetAddress: "Maka Al Mukarama Road", floors: 6, managerEmail: "ops@x.test" } });
    expect(ok.data).not.toHaveProperty("addressId");
    expect(ok.data).not.toHaveProperty("pin");
    const okRows = rows(okName);
    expect(okRows.addresses.find((a) => a.id === ADDRESS)).toMatchObject({ latitude: 2.0371, longitude: 45.3438, coordinateAccuracyM: 8 });
    expect(okRows.auditLogs).toHaveLength(1);
    expect(okRows.auditLogs[0]).toMatchObject({ action: "UPDATE", entityType: "BUILDING", entityId: B, description: "Updated building: Waberi Heights" });
    expect((okRows.auditLogs[0].metadata as { updatedFields: string[]; pin: unknown }).updatedFields).toEqual(Object.keys(EDIT));
    expect((okRows.auditLogs[0].metadata as { pin: unknown }).pin).toEqual({ before: { latitude: 2.04, longitude: 45.34, accuracyM: 10 }, after: MOGADISHU });
    expect(rows("admin 200 no Address yet: the sync creates it, then the pin is set on it").addresses).toHaveLength(2);
    expect(rows("admin 200 the pin cleared by null").addresses.find((a) => a.id === ADDRESS)).toMatchObject({ latitude: null, longitude: null });
    expect(body("admin 200 a form-encoded body (the urlencoded parser)").data).toMatchObject({ notes: "from a form", city: "Hamar" });
    expect(status("admin 200 an edit that changes the country checks the pin against the new one")).toBe(200);
    expect(body("admin 400 a second head office")).toEqual({ success: false, error: "Company already has a head office building" });
    expect(body("admin 400 a pin outside the country, nothing saved")).toMatchObject({ success: false, code: "PIN_OUT_OF_COUNTRY" });
    expect(rows("admin 400 a pin outside the country, nothing saved").auditLogs).toHaveLength(0);
    expect(body("admin 400 the country changed to Somalia in the same edit: the Somalia box applies").code).toBe("PIN_OUT_OF_COUNTRY");
    expect(Object.keys(body("admin 400 a malformed pin: the field-errors shape").error)).toEqual(["pin"]);
    expect(body("admin 400 an empty body")).toEqual({ success: false, error: {} });
    expect(Object.keys(body("admin 400 several fields wrong at once").error).sort()).toEqual(["buildingKind", "email", "floors", "isActive", "name"]);
    expect(body("admin 404 soft-deleted Building (the body is valid)")).toEqual({ success: false, error: "Building not found" });
    expect(status("admin 400 soft-deleted Building with an invalid body: the schema before the lookup")).toBe(400);
    expect(body("admin 400, user has no company")).toEqual({ success: false, error: "Company ID required" });
    expect(body("admin 500, the audit write fails after the edit (no transaction)")).toEqual({ success: false, error: "Failed to update building" });
    const half = rows("admin 500, the audit write fails after the edit (no transaction)");
    expect(half.auditLogs).toHaveLength(0);
    expect(half.buildings.find((b) => b.id === B)?.notes).toBe("half");
    expect(body("branch 200 edited: the alias's own word, Branch").message).toBe("Branch updated successfully");
    expect(body("branch 404 soft-deleted: Branch not found")).toEqual({ success: false, error: "Branch not found" });
    expect(body("a /buildings path whose query names /branches is labelled Branch (resourceLabel reads originalUrl)").message).toBe("Branch updated successfully");
    expect(status("401 no token and an invalid body: the guard first")).toBe(401);
    expect(body("401 expired token").code).toBe("TOKEN_EXPIRED");
    expect(body("403 company switched off (COMPANY_DISABLED), admin mount")).toMatchObject({ code: "COMPANY_READ_ONLY", reason: "COMPANY_DISABLED" });
    expect(body("403 role MANAGER on the admin mount").code).toBe("INSUFFICIENT_PERMISSIONS");
    expect(status("manager 200, assigned building with a pin, allowed Origin")).toBe(200);
    expect(body("manager 403 BUILDING_ACCESS_DENIED: a Building not assigned, with an invalid body (403 before 400)")).toEqual({ success: false, error: "Building not in your assignments", code: "BUILDING_ACCESS_DENIED" });
    expect(status("manager 400 the schema refuses on an assigned Building")).toBe(400);
    expect(body("manager 403 MANAGER_NO_BUILDING").code).toBe("MANAGER_NO_BUILDING");
    expect(body("manager 404 BUILDING_NOT_FOUND (assigned building deleted)").code).toBe("BUILDING_NOT_FOUND");
    expect(status("trailing slash and upper case reach the same route")).toBe(200);
    expect(status("malformed param, no token: the legacy app authenticated first")).toBe(401);
    expect(status("malformed param: a bad percent-escape as the id, allowed Origin")).toBe(500);
    expect(status("an encoded id is decoded before the lookup")).toBe(200);
    expect(status("preflight OPTIONS, allowed Origin")).toBe(204);
    expect(status("neighbour still on Express: GET /buildings/:id")).toBe(200);
    expect(status("neighbour: PUT on the collection answers the legacy 404")).toBe(404);
  });
});

describe("#107: the route left Express on all three registrations - nothing is live twice", () => {
  it.skipIf(RECORD)("the legacy app alone answers its 404 to each; the gateway's router holds the Nest routes", () => {
    for (const name of ["admin 200 edited, allowed Origin: fields, the Address re-synced, the pin replaced", "branch 200 edited: the alias's own word, Branch", "manager 200, assigned building with a pin, allowed Origin"]) {
      expect(legacyAnswers[at(name)].answer.status, name).toBe(404);
      expect(JSON.parse(legacyAnswers[at(name)].answer.body.toString("utf8")).error, name).toBe("Route not found");
    }
    const stack = (arms.gateway.getHttpAdapter().getInstance() as { router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> } }).router.stack;
    const routes = stack.filter((l) => l.route).map((l) => `${Object.keys(l.route!.methods).join(",")} ${l.route!.path}`);
    expect(routes).toEqual(
      expect.arrayContaining(["put /api/v1/admin/buildings/:buildingId", "put /api/v1/manager/buildings/:buildingId", "put /api/v1/admin/branches/:branchId"]),
    );
  });
});

describe("#107: the rate limiter counts Nest-routed and legacy requests in one window", () => {
  it("after the scenarios, ported-route requests meet the 429 at the request number the recording met it", async () => {
    let n = SCENARIOS.length;
    let last: RawAnswer | null = null;
    for (;;) {
      n++;
      fresh();
      last = await send(arms.after, request({ name: "rate", actor: "admin", path: admin(B), json: { notes: "rate" } }));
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
