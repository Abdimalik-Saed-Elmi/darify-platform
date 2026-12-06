import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "fs";
import net from "net";
import path from "path";
import jwt from "jsonwebtoken";

/**
 * ISSUE #104 (P2-06): POST /facilities/bulk, ON BOTH MOUNTS, ANSWERS EXACTLY WHAT EXPRESS ANSWERED - RAW BYTES.
 *
 * The shape of post-facilities-handover.test.ts (#103), for the bulk door. The reference is a RECORDING
 * (ADR-057): `__recordings__/post-facilities-bulk.json` was written by THIS file at the pinned ref - the last
 * commit with POST /facilities/bulk on Express - from the legacy app served directly, after checking that the
 * gateway's fall-through answered the same bytes:
 *
 *   P2_RECORD_POST_FACILITIES_BULK=1 npx vitest run src/gateway/post-facilities-bulk-handover.test.ts
 *
 * Without the variable the gateway's answer to every scenario must equal its recording: status, status
 * message, every raw header IN WIRE ORDER (only `Date` masked) and the body byte for byte - helmet, CORS on a
 * real request and a preflight, the shared rate limiter's headers and its 429, authenticate's 401s, the
 * writable-company and role 403s, the manager-scope 403/404, the zod 400s, the legacy body parser's and
 * CORS's 500s, the 409s and the 201 with its rows - and leave the same rows.
 *
 * The in-memory database (src/test-support/fake-prisma.ts) runs an array $transaction as Promise.all, so
 * this file does not judge atomicity: the write comparator does, on MongoDB and PostgreSQL
 * (scenarios-*-facilities-bulk.json: refuse-duplicate-within-the-batch). Date is frozen; a real JWT is
 * minted per actor, so the REAL authenticate runs.
 */
const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "post-facilities-bulk-handover-secret-32ch";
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

const RECORDING = path.join(__dirname, "__recordings__", "post-facilities-bulk.json");
const RECORD = process.env.P2_RECORD_POST_FACILITIES_BULK === "1";

const C = "665f0000000000000000c001";
const C_OFF = "665f0000000000000000c002";
const B = "665f0000000000000000b001";
const B_GONE = "665f0000000000000000b002";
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
  h.db.seed("staffAssignment", { id: "665f00000000000000005a01", companyId: C, userId: users.manager.id, buildingId: B, role: "MANAGER", isActive: true, isDeleted: false });
  h.db.seed("staffAssignment", { id: "665f00000000000000005a02", companyId: C, userId: users.managerGone.id, buildingId: B_GONE, role: "MANAGER", isActive: true, isDeleted: false });
  h.db.seed("staffAssignment", { id: "665f00000000000000005a03", companyId: C_OFF, userId: users.managerOff.id, buildingId: B, role: "MANAGER", isActive: true, isDeleted: false });
  h.db.seed("facility", { id: "665f0000000000000000f001", companyId: C, name: "Existing Pool", description: null, isActive: true, isDeleted: false });
}

const SECRET = () => process.env.JWT_SECRET_KEY as string;
function token(actor: Actor, kind: "valid" | "expired" | "bad-signature" = "valid"): string {
  const u = users[actor];
  const payload = { id: u.id, email: u.email, role: u.role, companyId: u.companyId ?? undefined };
  if (kind === "expired") return jwt.sign({ ...payload, exp: Math.floor(Date.now() / 1000) - 60 }, SECRET());
  return jwt.sign(payload, kind === "bad-signature" ? "another-secret-entirely-not-the-arms" : SECRET(), { expiresIn: "1h" });
}

type Scenario = { name: string; actor?: Actor | null; token?: "valid" | "expired" | "bad-signature"; method?: string; path?: string; headers?: Record<string, string>; json?: unknown; raw?: string; contentType?: string; faultOn?: string };
const ADMIN_PATH = "/api/v1/admin/facilities";
const ADMIN_BULK = `${ADMIN_PATH}/bulk`;
const MANAGER_BULK = "/api/v1/manager/facilities/bulk";
const long = (n: number) => "N".repeat(n);
const items = (...names: string[]) => ({ items: names.map((name) => ({ name })) });

/** In order. Do not reorder: the rate limiter's headers count every request before each one. */
const SCENARIOS: Scenario[] = [
  { name: "admin 201, allowed Origin: helmet + CORS on the real request", actor: "admin", headers: { origin: ORIGIN }, json: items("P2 Pool", "P2 Gym") },
  { name: "admin 201, trimmed, descriptions, sanitised text", actor: "admin", json: { items: [{ name: "  A & B's <Gym>  ", description: "  \"open\" 6-22  " }, { name: " Laundry ", description: "   " }] } },
  { name: "admin 201 behind a proxy: X-Forwarded-For decides req.ip (trust proxy 1) - the audit row and the limiter's bucket", actor: "admin", headers: { "x-forwarded-for": "203.0.113.7" }, json: items("Proxied") },
  { name: "admin 201, urlencoded body", actor: "admin", raw: "items%5B0%5D%5Bname%5D=Form%20Sauna&items%5B0%5D%5Bdescription%5D=by%20form", contentType: "application/x-www-form-urlencoded" },
  { name: "admin 201, fifty items", actor: "admin", json: { items: Array.from({ length: 50 }, (_, i) => ({ name: `Bulk ${String(i).padStart(2, "0")}` })) } },
  { name: "admin 201, an item name exactly at the 200 cap", actor: "admin", json: items(long(200)) },
  { name: "admin 400, an item name over the 200 cap (#117)", actor: "admin", json: items("Fine", long(201)) },
  { name: "admin 409, a stored name in the batch", actor: "admin", json: items("Fresh", "Existing Pool") },
  { name: "admin 400, items empty", actor: "admin", json: { items: [] } },
  { name: "admin 400, fifty-one items", actor: "admin", json: { items: Array.from({ length: 51 }, (_, i) => ({ name: `Over ${i}` })) } },
  { name: "admin 400, items missing", actor: "admin", json: { name: "not a batch" } },
  { name: "admin 400, items not an array", actor: "admin", json: { items: 5 } },
  { name: "admin 400, an item without a name", actor: "admin", json: { items: [{ description: "no name" }] } },
  { name: "admin 400, body an array", actor: "admin", json: ["P2 Array"] },
  { name: "admin 400, no body at all", actor: "admin" },
  { name: "admin 400, user has no company", actor: "adminNoCompany", json: items("Nowhere") },
  { name: "admin 500, malformed JSON answered by the legacy error middleware", actor: "admin", raw: '{"items": [', contentType: "application/json" },
  { name: "admin 500, disallowed Origin answered by the legacy error middleware", actor: "admin", headers: { origin: "https://not-allowed.example" }, json: items("Blocked") },
  { name: "admin 500, the audit write fails after the rows", actor: "admin", json: items("Half Written"), faultOn: "auditLog" },
  { name: "admin 500, the facility write fails", actor: "admin", json: items("Never Written"), faultOn: "facility" },
  { name: "401 no token, allowed Origin", actor: null, headers: { origin: ORIGIN }, json: items("No Token") },
  { name: "401 invalid token", actor: "admin", token: "bad-signature", json: items("Bad Token") },
  { name: "401 expired token", actor: "admin", token: "expired", json: items("Expired") },
  { name: "403 company switched off (COMPANY_DISABLED), admin mount", actor: "adminOff", json: items("Off") },
  { name: "403 role MANAGER on the admin mount", actor: "manager", json: items("Wrong Mount") },
  { name: "403 role TENANT on the admin mount", actor: "tenant", json: items("Tenant") },
  { name: "403 role GLOBAL_ADMIN on the admin mount", actor: "global", json: items("Global") },
  { name: "manager 201, assigned building", actor: "manager", path: MANAGER_BULK, headers: { origin: ORIGIN }, json: items("Manager Gym", "Manager Pool") },
  { name: "manager 400, over the cap", actor: "manager", path: MANAGER_BULK, json: items(long(201)) },
  { name: "manager 409, a stored name", actor: "manager", path: MANAGER_BULK, json: items("Existing Pool") },
  { name: "manager 403 MANAGER_NO_BUILDING", actor: "managerUnassigned", path: MANAGER_BULK, json: items("Unassigned") },
  { name: "manager 404 BUILDING_NOT_FOUND (assigned building deleted)", actor: "managerGone", path: MANAGER_BULK, json: items("Gone") },
  { name: "manager 403 company switched off", actor: "managerOff", path: MANAGER_BULK, json: items("Off") },
  { name: "manager 403 role ADMIN on the manager mount", actor: "admin", path: MANAGER_BULK, json: items("Wrong Mount") },
  { name: "manager 401 no token", actor: null, path: MANAGER_BULK, json: items("No Token") },
  { name: "trailing slash and upper case reach the same route", actor: "admin", path: "/API/v1/admin/Facilities/BULK/", json: items("Odd Path") },
  { name: "query string is ignored", actor: "admin", path: `${ADMIN_BULK}?companyId=665f0000000000000000c002`, json: items("Query") },
  { name: "preflight OPTIONS, allowed Origin", method: "OPTIONS", actor: null, headers: { origin: ORIGIN, "access-control-request-method": "POST", "access-control-request-headers": "content-type,authorization" } },
  { name: "neighbour still on Express: GET /facilities", method: "GET", actor: "admin", path: `${ADMIN_PATH}?search=pool` },
  { name: "neighbour still on Express: PUT /facilities/:facilityId", method: "PUT", actor: "admin", path: `${ADMIN_PATH}/665f0000000000000000f001`, json: { description: "renamed" } },
  { name: "neighbour: POST under the bulk path answers the legacy 404", actor: "admin", path: `${ADMIN_BULK}/more`, json: items("x") },
  { name: "neighbour: GET on the bulk path is Express's GET /:facilityId", method: "GET", actor: "admin", path: ADMIN_BULK },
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
  return { method: s.method ?? "POST", path: s.path ?? ADMIN_BULK, headers, body };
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
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-06T09:00:00.000Z") });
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

const status = (i: number) => gatewayAnswers[i].answer.status;
const body = (i: number) => JSON.parse(gatewayAnswers[i].answer.body.toString("utf8") || "null");

describe("#104: POST /facilities/bulk through the gateway answers its Express recording, byte for byte", () => {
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
    fs.writeFileSync(RECORDING, JSON.stringify({ $comment: "Written by post-facilities-bulk-handover.test.ts with P2_RECORD_POST_FACILITIES_BULK=1 at the pinned ref (the last commit with POST /facilities/bulk on Express). Raw answers of the legacy app served directly; Date masked; bodies base64.", scenarios: recorded }, null, 2) + "\n");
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
    const at = (name: string) => {
      const i = SCENARIOS.findIndex((s) => s.name === name);
      if (i < 0) throw new Error(`no scenario ${name}`);
      return i;
    };
    expect(status(at("admin 201, allowed Origin: helmet + CORS on the real request"))).toBe(201);
    expect(body(at("admin 201, allowed Origin: helmet + CORS on the real request")).message).toBe("2 facilities created");
    expect(body(at("admin 201, trimmed, descriptions, sanitised text")).data).toMatchObject([{ name: "A &amp; B&#x27;s &lt;Gym&gt;", description: "&quot;open&quot; 6-22" }, { name: "Laundry", description: null }]);
    expect(body(at("admin 201, urlencoded body")).data).toMatchObject([{ name: "Form Sauna", description: "by form" }]);
    expect(body(at("admin 201, fifty items")).data).toHaveLength(50);
    expect(status(at("admin 201, an item name exactly at the 200 cap"))).toBe(201);
    expect(status(at("admin 400, an item name over the 200 cap (#117)"))).toBe(400);
    expect(body(at("admin 409, a stored name in the batch"))).toEqual({ success: false, error: "One or more facility names already exist for your company. Remove duplicates and try again." });
    for (const n of ["admin 400, items empty", "admin 400, fifty-one items", "admin 400, items missing", "admin 400, items not an array", "admin 400, an item without a name", "admin 400, body an array", "admin 400, no body at all", "admin 400, user has no company"]) expect(status(at(n)), n).toBe(400);
    expect(status(at("admin 500, malformed JSON answered by the legacy error middleware"))).toBe(500);
    expect(body(at("admin 500, disallowed Origin answered by the legacy error middleware"))).toEqual({ success: false, error: "Not allowed by CORS" });
    expect(body(at("admin 500, the audit write fails after the rows"))).toEqual({ success: false, error: "Failed to create facilities" });
    expect(body(at("admin 500, the facility write fails"))).toEqual({ success: false, error: "Failed to create facilities" });
    expect(body(at("401 expired token")).code).toBe("TOKEN_EXPIRED");
    expect(body(at("403 company switched off (COMPANY_DISABLED), admin mount"))).toMatchObject({ code: "COMPANY_READ_ONLY", reason: "COMPANY_DISABLED" });
    expect(body(at("403 role MANAGER on the admin mount")).code).toBe("INSUFFICIENT_PERMISSIONS");
    expect(status(at("manager 201, assigned building"))).toBe(201);
    expect(status(at("manager 409, a stored name"))).toBe(409);
    expect(body(at("manager 403 MANAGER_NO_BUILDING")).code).toBe("MANAGER_NO_BUILDING");
    expect(body(at("manager 404 BUILDING_NOT_FOUND (assigned building deleted)")).code).toBe("BUILDING_NOT_FOUND");
    expect(status(at("trailing slash and upper case reach the same route"))).toBe(201);
    expect(status(at("preflight OPTIONS, allowed Origin"))).toBe(204);
    expect(status(at("neighbour still on Express: PUT /facilities/:facilityId"))).toBe(200);
  });
});

describe("#104: the route left Express - nothing is live twice", () => {
  it.skipIf(RECORD)("the legacy app alone answers its 404 to POST /facilities/bulk on both mounts; the gateway's router holds the Nest routes", () => {
    const at = (name: string) => SCENARIOS.findIndex((s) => s.name === name);
    for (const name of ["admin 201, allowed Origin: helmet + CORS on the real request", "manager 201, assigned building"]) {
      expect(legacyAnswers[at(name)].answer.status, name).toBe(404);
      expect(JSON.parse(legacyAnswers[at(name)].answer.body.toString("utf8")).error, name).toBe("Route not found");
    }
    const stack = (arms.gateway.getHttpAdapter().getInstance() as { router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> } }).router.stack;
    const routes = stack.filter((l) => l.route).map((l) => `${Object.keys(l.route!.methods).join(",")} ${l.route!.path}`);
    expect(routes.filter((r) => r.startsWith("post /api/v1/"))).toEqual(expect.arrayContaining(["post /api/v1/admin/facilities/bulk", "post /api/v1/manager/facilities/bulk"]));
  });
});

describe("#104: the rate limiter counts Nest-routed and legacy requests in one window", () => {
  it("after the scenarios, bulk requests meet the 429 at the request number the recording met it", async () => {
    let n = SCENARIOS.length;
    let last: RawAnswer | null = null;
    for (;;) {
      n++;
      fresh();
      last = await send(arms.after, request({ name: "rate", actor: "admin", json: items(`Rate ${n}`) }));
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
