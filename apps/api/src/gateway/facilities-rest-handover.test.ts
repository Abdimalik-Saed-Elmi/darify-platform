import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "fs";
import net from "net";
import path from "path";
import jwt from "jsonwebtoken";

/**
 * ISSUE #104 (P2-06, the rest): GET /facilities, and GET, PUT and DELETE /facilities/:facilityId, ON BOTH
 * MOUNTS, ANSWER EXACTLY WHAT EXPRESS ANSWERED - RAW BYTES.
 *
 * The shape of post-facilities-bulk-handover.test.ts (#104, part 1). The reference is a RECORDING
 * (ADR-057): `__recordings__/facilities-rest.json` was written by THIS file at the pinned ref - the last
 * commit with these eight registrations on Express - from the legacy app served directly, after checking
 * that the gateway's fall-through answered the same bytes:
 *
 *   P2_RECORD_FACILITIES_REST=1 npx vitest run src/gateway/facilities-rest-handover.test.ts
 *
 * Without the variable the gateway's answer to every scenario must equal its recording: status, status
 * message, every raw header IN WIRE ORDER (only `Date` masked) and the body byte for byte - helmet, CORS on
 * a real request and a preflight, the shared rate limiter's headers and its 429, authenticate's 401s, the
 * writable-company 403 on a write and its pass-through on a read, the role 403s, the manager-scope 403/404,
 * the zod 400s, the 404s, the 409, the legacy body parser's and path decoder's errors, and HEAD (which
 * Express answers from the GET route, behind the same guards) - and leave the same rows, audit rows
 * included. Date is frozen; a real JWT is minted per actor, so the REAL authenticate runs.
 */
const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "facilities-rest-handover-secret-32chars";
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

const RECORDING = path.join(__dirname, "__recordings__", "facilities-rest.json");
const RECORD = process.env.P2_RECORD_FACILITIES_REST === "1";

const C = "665f0000000000000000c001";
const C_OFF = "665f0000000000000000c002";
const B = "665f0000000000000000b001";
const B_GONE = "665f0000000000000000b002";
const B_OFF = "665f0000000000000000b003";
const F_POOL = "665f0000000000000000f001";
const F_GYM = "665f0000000000000000f002";
const F_DELETED = "665f0000000000000000f003";
const F_LAUNDRY = "665f0000000000000000f004";
const F_OTHER = "665f0000000000000000f005";
const F_NONE = "665f0000000000000000f0ff";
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
};
type Actor = keyof typeof users;

function fresh() {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Demo", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  h.db.seed("company", { id: C_OFF, name: "Switched off", currency: "USD", timezone: "Africa/Mogadishu", isActive: false, isDeleted: false });
  for (const u of Object.values(users)) h.db.seed("user", { ...u, password: "x", isDeleted: false, isActive: true });
  h.db.seed("building", { id: B, companyId: C, name: "Waberi Heights", isDeleted: false, isActive: true });
  h.db.seed("building", { id: B_GONE, companyId: C, name: "Demolished", isDeleted: true, isActive: false });
  h.db.seed("building", { id: B_OFF, companyId: C_OFF, name: "Switched-off Tower", isDeleted: false, isActive: true });
  h.db.seed("staffAssignment", { id: "665f00000000000000005a01", companyId: C, userId: users.manager.id, buildingId: B, role: "MANAGER", isActive: true, isDeleted: false });
  h.db.seed("staffAssignment", { id: "665f00000000000000005a02", companyId: C, userId: users.managerGone.id, buildingId: B_GONE, role: "MANAGER", isActive: true, isDeleted: false });
  h.db.seed("staffAssignment", { id: "665f00000000000000005a03", companyId: C_OFF, userId: users.managerOff.id, buildingId: B_OFF, role: "MANAGER", isActive: true, isDeleted: false });
  h.db.seed("facility", { id: F_POOL, companyId: C, name: "Existing Pool", description: null, isActive: true, isDeleted: false });
  h.db.seed("facility", { id: F_GYM, companyId: C, name: "Rooftop Gym", description: "Open 6-22", isActive: true, isDeleted: false });
  h.db.seed("facility", { id: F_DELETED, companyId: C, name: "Old Sauna", description: null, isActive: true, isDeleted: true });
  h.db.seed("facility", { id: F_LAUNDRY, companyId: C, name: "Laundry", description: "basement", isActive: false, isDeleted: false });
  h.db.seed("facility", { id: F_OTHER, companyId: C_OFF, name: "Other Company Pool", description: null, isActive: true, isDeleted: false });
}

const SECRET = () => process.env.JWT_SECRET_KEY as string;
function token(actor: Actor, kind: "valid" | "expired" | "bad-signature" = "valid"): string {
  const u = users[actor];
  const payload = { id: u.id, email: u.email, role: u.role, companyId: u.companyId ?? undefined };
  if (kind === "expired") return jwt.sign({ ...payload, exp: Math.floor(Date.now() / 1000) - 60 }, SECRET());
  return jwt.sign(payload, kind === "bad-signature" ? "another-secret-entirely-not-the-arms" : SECRET(), { expiresIn: "1h" });
}

type Scenario = { name: string; actor?: Actor | null; token?: "valid" | "expired" | "bad-signature"; method: string; path: string; headers?: Record<string, string>; json?: unknown; raw?: string; contentType?: string; faultOn?: string };
const A = "/api/v1/admin/facilities";
const M = "/api/v1/manager/facilities";
const long = (n: number) => "N".repeat(n);

/** In order. Do not reorder: the rate limiter's headers count every request before each one. */
const SCENARIOS: Scenario[] = [
  // ---- GET /facilities
  { name: "admin GET list 200, allowed Origin: helmet + CORS on the real request", actor: "admin", method: "GET", path: A, headers: { origin: ORIGIN } },
  { name: "admin GET list 200, search in the name, case-insensitive", actor: "admin", method: "GET", path: `${A}?search=POOL` },
  { name: "admin GET list 200, search in the description", actor: "admin", method: "GET", path: `${A}?search=6-22` },
  { name: "admin GET list 200, a blank search is no search", actor: "admin", method: "GET", path: `${A}?search=%20%20` },
  { name: "admin GET list 200, page 2 of 2", actor: "admin", method: "GET", path: `${A}?page=2&limit=2` },
  { name: "admin GET list 200, a page past the end is empty", actor: "admin", method: "GET", path: `${A}?page=9&limit=100` },
  { name: "admin GET list 400, limit over 100", actor: "admin", method: "GET", path: `${A}?limit=101` },
  { name: "admin GET list 400, page 0", actor: "admin", method: "GET", path: `${A}?page=0` },
  { name: "admin GET list 400, limit not a number", actor: "admin", method: "GET", path: `${A}?limit=ten` },
  { name: "admin GET list 400, search given twice (an array)", actor: "admin", method: "GET", path: `${A}?search=a&search=b` },
  { name: "admin GET list, a bracketed query key: the legacy app's qs parser makes it an object", actor: "admin", method: "GET", path: `${A}?search[$ne]=x` },
  { name: "admin GET list 400, user has no company", actor: "adminNoCompany", method: "GET", path: A },
  { name: "admin GET list 200, company switched off: a read passes requireWritableCompany", actor: "adminOff", method: "GET", path: A },
  { name: "GET list 401 no token, allowed Origin", actor: null, method: "GET", path: A, headers: { origin: ORIGIN } },
  { name: "GET list 401 invalid token", actor: "admin", token: "bad-signature", method: "GET", path: A },
  { name: "GET list 401 expired token", actor: "admin", token: "expired", method: "GET", path: A },
  { name: "GET list 403 role MANAGER on the admin mount", actor: "manager", method: "GET", path: A },
  { name: "GET list 403 role TENANT on the admin mount", actor: "tenant", method: "GET", path: A },
  { name: "GET list 403 role GLOBAL_ADMIN on the admin mount", actor: "global", method: "GET", path: A },
  { name: "HEAD list 200: Express answers HEAD from the GET route", actor: "admin", method: "HEAD", path: A },
  { name: "HEAD list 401 no token: HEAD passes the guards too", actor: null, method: "HEAD", path: A },
  { name: "manager GET list 200", actor: "manager", method: "GET", path: `${M}?search=gym` },
  { name: "manager GET list 403 MANAGER_NO_BUILDING", actor: "managerUnassigned", method: "GET", path: M },
  { name: "manager GET list 404 BUILDING_NOT_FOUND", actor: "managerGone", method: "GET", path: M },
  { name: "manager GET list 200, company switched off", actor: "managerOff", method: "GET", path: M },
  { name: "manager GET list 403 role ADMIN on the manager mount", actor: "admin", method: "GET", path: M },
  { name: "manager HEAD list 401 no token", actor: null, method: "HEAD", path: M },
  // ---- GET /facilities/:facilityId
  { name: "admin GET one 200", actor: "admin", method: "GET", path: `${A}/${F_GYM}`, headers: { origin: ORIGIN } },
  { name: "admin GET one 200, an inactive one", actor: "admin", method: "GET", path: `${A}/${F_LAUNDRY}` },
  { name: "admin GET one 404, soft-deleted", actor: "admin", method: "GET", path: `${A}/${F_DELETED}` },
  { name: "admin GET one 404, another company's", actor: "admin", method: "GET", path: `${A}/${F_OTHER}` },
  { name: "admin GET one 404, no such id", actor: "admin", method: "GET", path: `${A}/${F_NONE}` },
  { name: "admin GET one, an id that is not an ObjectId", actor: "admin", method: "GET", path: `${A}/not-an-id` },
  { name: "admin GET one, a malformed percent-escape in the id: the path decoder's error", actor: "admin", method: "GET", path: `${A}/%E0%A4%A` },
  { name: "GET one 401 no token", actor: null, method: "GET", path: `${A}/${F_POOL}` },
  { name: "GET one 403 role TENANT on the admin mount", actor: "tenant", method: "GET", path: `${A}/${F_POOL}` },
  { name: "HEAD one 200", actor: "admin", method: "HEAD", path: `${A}/${F_POOL}` },
  { name: "HEAD one 401 no token", actor: null, method: "HEAD", path: `${A}/${F_POOL}` },
  { name: "manager GET one 200", actor: "manager", method: "GET", path: `${M}/${F_POOL}` },
  { name: "manager GET one 404, another company's", actor: "manager", method: "GET", path: `${M}/${F_OTHER}` },
  { name: "manager GET one 403 MANAGER_NO_BUILDING", actor: "managerUnassigned", method: "GET", path: `${M}/${F_POOL}` },
  // ---- PUT /facilities/:facilityId
  { name: "admin PUT 200 rename, trimmed, allowed Origin", actor: "admin", method: "PUT", path: `${A}/${F_POOL}`, headers: { origin: ORIGIN }, json: { name: "  Steam Room  " } },
  { name: "admin PUT 200 description and deactivate", actor: "admin", method: "PUT", path: `${A}/${F_POOL}`, json: { description: "  closed for works  ", isActive: false } },
  { name: "admin PUT 200 a blank description is not written", actor: "admin", method: "PUT", path: `${A}/${F_GYM}`, json: { description: "   ", isActive: true } },
  { name: "admin PUT 200 sanitised text", actor: "admin", method: "PUT", path: `${A}/${F_POOL}`, json: { name: "A & B's <Pool>", description: "\"quoted\"" } },
  { name: "admin PUT 200 behind a proxy: X-Forwarded-For decides the audit row's ipAddress", actor: "admin", method: "PUT", path: `${A}/${F_POOL}`, headers: { "x-forwarded-for": "203.0.113.7" }, json: { isActive: false } },
  { name: "admin PUT 200 urlencoded body", actor: "admin", method: "PUT", path: `${A}/${F_POOL}`, raw: "name=Form%20Pool", contentType: "application/x-www-form-urlencoded" },
  { name: "admin PUT 200 a name exactly at the 200 cap", actor: "admin", method: "PUT", path: `${A}/${F_POOL}`, json: { name: long(200) } },
  { name: "admin PUT 400 a name over the 200 cap (#117)", actor: "admin", method: "PUT", path: `${A}/${F_POOL}`, json: { name: long(201) } },
  { name: "admin PUT 400 empty body", actor: "admin", method: "PUT", path: `${A}/${F_POOL}`, json: {} },
  { name: "admin PUT 400 name blank after trim", actor: "admin", method: "PUT", path: `${A}/${F_POOL}`, json: { name: "   " } },
  { name: "admin PUT 400 name not a string", actor: "admin", method: "PUT", path: `${A}/${F_POOL}`, json: { name: 42 } },
  { name: "admin PUT 400 isActive not a boolean", actor: "admin", method: "PUT", path: `${A}/${F_POOL}`, json: { isActive: "no" } },
  { name: "admin PUT 400 body an array", actor: "admin", method: "PUT", path: `${A}/${F_POOL}`, json: ["Pool"] },
  { name: "admin PUT 400 no body at all", actor: "admin", method: "PUT", path: `${A}/${F_POOL}` },
  { name: "admin PUT 409 rename onto another facility's name", actor: "admin", method: "PUT", path: `${A}/${F_POOL}`, json: { name: "Rooftop Gym" } },
  { name: "admin PUT 404 soft-deleted", actor: "admin", method: "PUT", path: `${A}/${F_DELETED}`, json: { name: "Revived" } },
  { name: "admin PUT 404 another company's", actor: "admin", method: "PUT", path: `${A}/${F_OTHER}`, json: { name: "Taken Over" } },
  { name: "admin PUT 500 malformed JSON answered by the legacy error middleware", actor: "admin", method: "PUT", path: `${A}/${F_POOL}`, raw: '{"name": ', contentType: "application/json" },
  { name: "admin PUT 500 the audit write fails after the change", actor: "admin", method: "PUT", path: `${A}/${F_POOL}`, json: { name: "Half Written" }, faultOn: "auditLog" },
  { name: "admin PUT 403 company switched off (COMPANY_DISABLED)", actor: "adminOff", method: "PUT", path: `${A}/${F_OTHER}`, json: { name: "Off" } },
  { name: "PUT 401 no token", actor: null, method: "PUT", path: `${A}/${F_POOL}`, json: { name: "No Token" } },
  { name: "PUT 403 role MANAGER on the admin mount", actor: "manager", method: "PUT", path: `${A}/${F_POOL}`, json: { name: "Wrong Mount" } },
  { name: "manager PUT 200", actor: "manager", method: "PUT", path: `${M}/${F_POOL}`, json: { name: "Manager Pool", description: "by the manager" } },
  { name: "manager PUT 409", actor: "manager", method: "PUT", path: `${M}/${F_POOL}`, json: { name: "Laundry" } },
  { name: "manager PUT 403 MANAGER_NO_BUILDING", actor: "managerUnassigned", method: "PUT", path: `${M}/${F_POOL}`, json: { name: "x" } },
  { name: "manager PUT 403 company switched off", actor: "managerOff", method: "PUT", path: `${M}/${F_OTHER}`, json: { name: "x" } },
  // ---- DELETE /facilities/:facilityId
  { name: "admin DELETE 200, allowed Origin", actor: "admin", method: "DELETE", path: `${A}/${F_POOL}`, headers: { origin: ORIGIN } },
  { name: "admin DELETE 200, a body is ignored", actor: "admin", method: "DELETE", path: `${A}/${F_LAUNDRY}`, json: { name: "ignored" } },
  { name: "admin DELETE 404 already deleted", actor: "admin", method: "DELETE", path: `${A}/${F_DELETED}` },
  { name: "admin DELETE 404 another company's", actor: "admin", method: "DELETE", path: `${A}/${F_OTHER}` },
  { name: "admin DELETE 500 the audit write fails after the row is marked deleted", actor: "admin", method: "DELETE", path: `${A}/${F_GYM}`, faultOn: "auditLog" },
  { name: "admin DELETE 403 company switched off", actor: "adminOff", method: "DELETE", path: `${A}/${F_OTHER}` },
  { name: "DELETE 401 expired token", actor: "admin", token: "expired", method: "DELETE", path: `${A}/${F_POOL}` },
  { name: "DELETE 403 role GLOBAL_ADMIN on the admin mount", actor: "global", method: "DELETE", path: `${A}/${F_POOL}` },
  { name: "manager DELETE 200", actor: "manager", method: "DELETE", path: `${M}/${F_GYM}` },
  { name: "manager DELETE 404 BUILDING_NOT_FOUND", actor: "managerGone", method: "DELETE", path: `${M}/${F_GYM}` },
  // ---- the edges of the paths
  { name: "trailing slash and upper case reach GET /facilities", actor: "admin", method: "GET", path: "/API/v1/admin/Facilities/" },
  { name: "trailing slash and upper case reach PUT /facilities/:facilityId", actor: "admin", method: "PUT", path: `/api/v1/ADMIN/facilities/${F_POOL}/`, json: { name: "Odd Path" } },
  { name: "query string on PUT is ignored", actor: "admin", method: "PUT", path: `${A}/${F_POOL}?companyId=${C_OFF}`, json: { name: "Query" } },
  { name: "preflight OPTIONS on /facilities/:facilityId, allowed Origin", actor: null, method: "OPTIONS", path: `${A}/${F_POOL}`, headers: { origin: ORIGIN, "access-control-request-method": "PUT", "access-control-request-headers": "content-type,authorization" } },
  { name: "neighbour: POST /facilities/:facilityId answers the legacy 404 after the guards", actor: "admin", method: "POST", path: `${A}/${F_POOL}`, json: { name: "x" } },
  { name: "neighbour: POST /facilities/:facilityId without a token answers 401 (the mount's guards run first)", actor: null, method: "POST", path: `${A}/${F_POOL}`, json: { name: "x" } },
  { name: "neighbour: PATCH /facilities/:facilityId answers the legacy 404", actor: "admin", method: "PATCH", path: `${A}/${F_POOL}`, json: { name: "x" } },
  { name: "neighbour: GET under /facilities/:facilityId answers the legacy 404", actor: "admin", method: "GET", path: `${A}/${F_POOL}/units` },
  { name: "neighbour still on Express: GET /unit-types", actor: "admin", method: "GET", path: "/api/v1/admin/unit-types" },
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
  return { method: s.method, path: s.path, headers, body };
}

type Recorded = { name: string; request: { method: string; path: string }; answer: ReturnType<typeof comparable>; rows: unknown };
const rowsOf = async () => ({
  facilities: await h.db.asGlobalClient.facility.findMany({ orderBy: { id: "asc" } }),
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
const names = (name: string) => (body(name).data as Array<{ name: string }>).map((f) => f.name);
type FacilityRow = { id: string; name: string; isDeleted: boolean; isActive: boolean; description: string | null };
const facilitiesAfter = (name: string) => (gatewayAnswers[at(name)].rows as { facilities: FacilityRow[] }).facilities;
const auditsAfter = (name: string) => (gatewayAnswers[at(name)].rows as { auditLogs: Array<{ action: string; entityId: string; ipAddress?: string }> }).auditLogs;

describe("#104: GET, PUT and DELETE /facilities through the gateway answer their Express recording, byte for byte", () => {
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
    fs.writeFileSync(RECORDING, JSON.stringify({ $comment: "Written by facilities-rest-handover.test.ts with P2_RECORD_FACILITIES_REST=1 at the pinned ref (the last commit with GET /facilities and GET, PUT, DELETE /facilities/:facilityId on Express, both mounts). Raw answers of the legacy app served directly; Date masked; bodies base64.", scenarios: recorded }, null, 2) + "\n");
  });

  /**
   * ADR-060: no route serves this address, and the Express router whose guards refused it first is gone. Without a token it
   * answers, byte for byte, what the same request was recorded to answer an administrator: the legacy 404. What the general limit
   * has left (RateLimit-Remaining) counts every request, so that one header stays this scenario's own recorded one.
   */
  const UNKNOWN_WITHOUT_TOKEN = "neighbour: POST /facilities/:facilityId without a token answers 401 (the mount's guards run first)";
  const UNKNOWN_AS_ADMIN = "neighbour: POST /facilities/:facilityId answers the legacy 404 after the guards";

  it.skipIf(RECORD)("every scenario: the gateway's raw answer and the rows it left equal the recording", () => {
    const recording = JSON.parse(fs.readFileSync(RECORDING, "utf8")) as { scenarios: Recorded[] };
    expect(recording.scenarios.map((r) => r.name)).toEqual(SCENARIOS.map((s) => s.name));
    const recordedAs = (name: string) => recording.scenarios.find((r) => r.name === name)!;
    expect([recordedAs(UNKNOWN_WITHOUT_TOKEN).answer.status, recordedAs(UNKNOWN_AS_ADMIN).answer.status]).toEqual([401, 404]);
    const unknownAnswer = (own: Recorded): Recorded["answer"] => {
      const asAdmin = recordedAs(UNKNOWN_AS_ADMIN).answer;
      const left = own.answer.headers.find(([k]) => k === "RateLimit-Remaining")!;
      return { ...asAdmin, headers: asAdmin.headers.map((h) => (h[0] === "RateLimit-Remaining" ? left : h)) };
    };
    for (let i = 0; i < SCENARIOS.length; i++) {
      const own = recording.scenarios[i];
      const rec = own.name === UNKNOWN_WITHOUT_TOKEN ? { ...own, answer: unknownAnswer(own) } : own;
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
    expect(names("admin GET list 200, allowed Origin: helmet + CORS on the real request")).toEqual(["Existing Pool", "Laundry", "Rooftop Gym"]);
    expect(names("admin GET list 200, search in the name, case-insensitive")).toEqual(["Existing Pool"]);
    expect(names("admin GET list 200, search in the description")).toEqual(["Rooftop Gym"]);
    expect(names("admin GET list 200, a blank search is no search")).toHaveLength(3);
    expect(names("admin GET list 200, page 2 of 2")).toEqual(["Rooftop Gym"]);
    expect(names("admin GET list 200, a page past the end is empty")).toEqual([]);
    for (const n of ["admin GET list 400, limit over 100", "admin GET list 400, page 0", "admin GET list 400, limit not a number", "admin GET list 400, search given twice (an array)", "admin GET list 400, user has no company"]) expect(status(n), n).toBe(400);
    expect(names("admin GET list 200, company switched off: a read passes requireWritableCompany")).toEqual(["Other Company Pool"]);
    expect(body("GET list 401 expired token").code).toBe("TOKEN_EXPIRED");
    expect(body("GET list 403 role MANAGER on the admin mount").code).toBe("INSUFFICIENT_PERMISSIONS");
    expect(status("HEAD list 200: Express answers HEAD from the GET route")).toBe(200);
    expect(gatewayAnswers[at("HEAD list 200: Express answers HEAD from the GET route")].answer.body.length).toBe(0);
    expect(status("HEAD list 401 no token: HEAD passes the guards too")).toBe(401);
    expect(status("manager HEAD list 401 no token")).toBe(401);
    expect(names("manager GET list 200")).toEqual(["Rooftop Gym"]);
    expect(body("manager GET list 403 MANAGER_NO_BUILDING").code).toBe("MANAGER_NO_BUILDING");
    expect(body("manager GET list 404 BUILDING_NOT_FOUND").code).toBe("BUILDING_NOT_FOUND");
    expect(status("manager GET list 200, company switched off")).toBe(200);
    expect(body("admin GET one 200").data).toMatchObject({ id: F_GYM, name: "Rooftop Gym" });
    for (const n of ["admin GET one 404, soft-deleted", "admin GET one 404, another company's", "admin GET one 404, no such id", "manager GET one 404, another company's"]) expect(body(n), n).toEqual({ success: false, error: "Facility not found" });
    expect(status("HEAD one 401 no token")).toBe(401);
    expect(body("admin PUT 200 rename, trimmed, allowed Origin")).toMatchObject({ success: true, data: { name: "Steam Room" }, message: "Facility updated successfully" });
    expect(facilitiesAfter("admin PUT 200 a blank description is not written").find((f) => f.id === F_GYM)?.description).toBe("Open 6-22");
    expect(body("admin PUT 200 sanitised text").data.name).toBe("A &amp; B&#x27;s &lt;Pool&gt;");
    expect(auditsAfter("admin PUT 200 behind a proxy: X-Forwarded-For decides the audit row's ipAddress")[0].ipAddress).toBe("203.0.113.7");
    expect(body("admin PUT 200 urlencoded body").data.name).toBe("Form Pool");
    expect(status("admin PUT 200 a name exactly at the 200 cap")).toBe(200);
    expect(body("admin PUT 400 a name over the 200 cap (#117)")).toEqual({ success: false, error: { name: ["Name must be 200 characters or fewer"] } });
    for (const n of ["admin PUT 400 empty body", "admin PUT 400 name blank after trim", "admin PUT 400 name not a string", "admin PUT 400 isActive not a boolean", "admin PUT 400 body an array", "admin PUT 400 no body at all"]) expect(status(n), n).toBe(400);
    expect(body("admin PUT 409 rename onto another facility's name")).toEqual({ success: false, error: "A facility with this name already exists for your company." });
    expect(status("admin PUT 404 soft-deleted")).toBe(404);
    expect(status("admin PUT 404 another company's")).toBe(404);
    expect(body("admin PUT 500 the audit write fails after the change")).toEqual({ success: false, error: "Failed to update facility" });
    expect(facilitiesAfter("admin PUT 500 the audit write fails after the change").find((f) => f.id === F_POOL)?.name).toBe("Half Written");
    expect(body("admin PUT 403 company switched off (COMPANY_DISABLED)")).toMatchObject({ code: "COMPANY_READ_ONLY", reason: "COMPANY_DISABLED" });
    expect(status("manager PUT 200")).toBe(200);
    expect(status("manager PUT 409")).toBe(409);
    expect(body("admin DELETE 200, allowed Origin")).toEqual({ success: true, message: "Facility deleted successfully" });
    expect(facilitiesAfter("admin DELETE 200, allowed Origin").find((f) => f.id === F_POOL)?.isDeleted).toBe(true);
    expect(facilitiesAfter("admin DELETE 200, allowed Origin")).toHaveLength(5);
    expect(auditsAfter("admin DELETE 200, allowed Origin").map((a) => [a.action, a.entityId])).toEqual([["DELETE", F_POOL]]);
    expect(status("admin DELETE 404 already deleted")).toBe(404);
    expect(body("admin DELETE 500 the audit write fails after the row is marked deleted")).toEqual({ success: false, error: "Failed to delete facility" });
    expect(facilitiesAfter("admin DELETE 500 the audit write fails after the row is marked deleted").find((f) => f.id === F_GYM)?.isDeleted).toBe(true);
    expect(status("admin DELETE 403 company switched off")).toBe(403);
    expect(status("manager DELETE 200")).toBe(200);
    expect(body("manager DELETE 404 BUILDING_NOT_FOUND").code).toBe("BUILDING_NOT_FOUND");
    expect(status("trailing slash and upper case reach GET /facilities")).toBe(200);
    expect(status("trailing slash and upper case reach PUT /facilities/:facilityId")).toBe(200);
    expect(body("query string on PUT is ignored").data).toMatchObject({ id: F_POOL, companyId: C, name: "Query" });
    expect(status("preflight OPTIONS on /facilities/:facilityId, allowed Origin")).toBe(204);
    expect(body("neighbour: POST /facilities/:facilityId answers the legacy 404 after the guards").error).toBe("Route not found");
    expect(status(UNKNOWN_WITHOUT_TOKEN)).toBe(404);
    expect(body(UNKNOWN_WITHOUT_TOKEN)).toEqual(body(UNKNOWN_AS_ADMIN));
    expect(status("neighbour still on Express: GET /unit-types")).toBe(200);
  });
});

describe("#104: the routes left Express - nothing is live twice", () => {
  it.skipIf(RECORD)("the legacy app alone answers its 404 to every moved route on both mounts; the gateway's router holds the Nest routes", () => {
    for (const name of ["admin GET list 200, allowed Origin: helmet + CORS on the real request", "admin GET one 200", "admin PUT 200 rename, trimmed, allowed Origin", "admin DELETE 200, allowed Origin", "manager GET list 200", "manager GET one 200", "manager PUT 200", "manager DELETE 200"]) {
      expect(legacyAnswers[at(name)].answer.status, name).toBe(404);
      expect(JSON.parse(legacyAnswers[at(name)].answer.body.toString("utf8")).error, name).toBe("Route not found");
    }
    const stack = (arms.gateway.getHttpAdapter().getInstance() as { router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> } }).router.stack;
    const routes = stack.filter((l) => l.route).map((l) => `${Object.keys(l.route!.methods).join(",")} ${l.route!.path}`);
    expect(routes).toEqual(
      expect.arrayContaining([
        "get /api/v1/admin/facilities",
        "get /api/v1/manager/facilities",
        "get /api/v1/admin/facilities/:facilityId",
        "get /api/v1/manager/facilities/:facilityId",
        "put /api/v1/admin/facilities/:facilityId",
        "put /api/v1/manager/facilities/:facilityId",
        "delete /api/v1/admin/facilities/:facilityId",
        "delete /api/v1/manager/facilities/:facilityId",
      ]),
    );
  });
});

describe("#104: the rate limiter counts Nest-routed and legacy requests in one window", () => {
  it("after the scenarios, list reads meet the 429 at the request number the recording met it", async () => {
    let n = SCENARIOS.length;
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
