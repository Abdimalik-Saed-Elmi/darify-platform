import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "fs";
import net from "net";
import path from "path";
import jwt from "jsonwebtoken";

/**
 * ISSUE #103 (P2-05): POST /facilities, ON BOTH MOUNTS, ANSWERS EXACTLY WHAT EXPRESS ANSWERED - RAW BYTES.
 *
 * The reference is a RECORDING (ADR-057), not a live twin: the Express registration is deleted in the
 * same PR, so nothing is ever live twice. `__recordings__/post-facilities.json` was written by THIS file
 * at the pinned ref - the last commit with the Express route - from the legacy app served directly
 * (`http.createServer(app)`), after checking that the gateway's fall-through answered the same bytes:
 *
 *   P2_RECORD_POST_FACILITIES=1 npx vitest run src/gateway/post-facilities-handover.test.ts
 *
 * Without the variable the gateway's answer to every scenario must equal its recording: status, status
 * message, every raw header IN WIRE ORDER (only `Date` masked) and the body byte for byte. That is the
 * #103 entry condition proven on the wire: helmet's headers, CORS on a real request and on a preflight,
 * the rate limiter's headers and its 429, authenticate's 401s, the writable-company and role 403s, the
 * manager-scope 403/404, the zod 400s, the legacy body parser's and CORS's 500s, and the 2xx with its row.
 *
 * Every scenario starts from a freshly seeded in-memory database (src/test-support/fake-prisma.ts) and
 * runs in a fixed order on ONE app instance per arm, so the rate limiter's counts - which the
 * RateLimit-* headers carry - are the same at each step on the recording and on the replay. A real JWT
 * is minted per actor, so the REAL authenticate runs (blacklist, jwt.verify, the user and company reads,
 * the staff-assignment read). Date is frozen.
 */
const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "post-facilities-handover-test-secret-32-chars";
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

const RECORDING = path.join(__dirname, "__recordings__", "post-facilities.json");
const RECORD = process.env.P2_RECORD_POST_FACILITIES === "1";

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
const MANAGER_PATH = "/api/v1/manager/facilities";
const long = (n: number) => "N".repeat(n);

/** In order. Do not reorder: the rate limiter's headers count every request before each one. */
const SCENARIOS: Scenario[] = [
  { name: "admin 201, allowed Origin: helmet + CORS on the real request", actor: "admin", headers: { origin: ORIGIN }, json: { name: "P2 Pool" } },
  { name: "admin 201, trimmed, description, sanitised text", actor: "admin", json: { name: "  A & B's <Gym>  ", description: "  \"open\" 6-22  " } },
  { name: "admin 201, blank description stored null", actor: "admin", json: { name: "Laundry", description: "   " } },
  { name: "admin 201 behind a proxy: X-Forwarded-For decides req.ip (trust proxy 1) - the audit row and the limiter's bucket", actor: "admin", headers: { "x-forwarded-for": "203.0.113.7" }, json: { name: "Proxied" } },
  { name: "admin 201, urlencoded body", actor: "admin", raw: "name=Form%20Sauna&description=by%20form", contentType: "application/x-www-form-urlencoded" },
  { name: "admin 201, name exactly at the 200 cap", actor: "admin", json: { name: long(200) } },
  { name: "admin 400, name over the 200 cap (#117)", actor: "admin", json: { name: long(201) } },
  { name: "admin 409, duplicate name", actor: "admin", json: { name: "Existing Pool", description: "again" } },
  { name: "admin 400, name missing", actor: "admin", json: { description: "no name" } },
  { name: "admin 400, name not a string", actor: "admin", json: { name: 42 } },
  { name: "admin 400, name blank after trim", actor: "admin", json: { name: "   " } },
  { name: "admin 400, description not a string", actor: "admin", json: { name: "Typed", description: 7 } },
  { name: "admin 400, body an array", actor: "admin", json: ["P2 Array"] },
  { name: "admin 400, no body at all", actor: "admin" },
  { name: "admin 400, user has no company", actor: "adminNoCompany", json: { name: "Nowhere" } },
  { name: "admin 500, malformed JSON answered by the legacy error middleware", actor: "admin", raw: '{"name": "Broken"', contentType: "application/json" },
  { name: "admin 500, disallowed Origin answered by the legacy error middleware", actor: "admin", headers: { origin: "https://not-allowed.example" }, json: { name: "Blocked" } },
  { name: "admin 500, the audit write fails after the row (no transaction)", actor: "admin", json: { name: "Half Written" }, faultOn: "auditLog" },
  { name: "admin 500, the facility write fails", actor: "admin", json: { name: "Never Written" }, faultOn: "facility" },
  { name: "401 no token, allowed Origin", actor: null, headers: { origin: ORIGIN }, json: { name: "No Token" } },
  { name: "401 invalid token", actor: "admin", token: "bad-signature", json: { name: "Bad Token" } },
  { name: "401 expired token", actor: "admin", token: "expired", json: { name: "Expired" } },
  { name: "403 company switched off (COMPANY_DISABLED), admin mount", actor: "adminOff", json: { name: "Off" } },
  { name: "403 role MANAGER on the admin mount", actor: "manager", json: { name: "Wrong Mount" } },
  { name: "403 role TENANT on the admin mount", actor: "tenant", json: { name: "Tenant" } },
  { name: "403 role GLOBAL_ADMIN on the admin mount", actor: "global", json: { name: "Global" } },
  { name: "manager 201, assigned building", actor: "manager", path: MANAGER_PATH, headers: { origin: ORIGIN }, json: { name: "Manager Gym" } },
  { name: "manager 400, over the cap", actor: "manager", path: MANAGER_PATH, json: { name: long(201) } },
  { name: "manager 403 MANAGER_NO_BUILDING", actor: "managerUnassigned", path: MANAGER_PATH, json: { name: "Unassigned" } },
  { name: "manager 404 BUILDING_NOT_FOUND (assigned building deleted)", actor: "managerGone", path: MANAGER_PATH, json: { name: "Gone" } },
  { name: "manager 403 company switched off", actor: "managerOff", path: MANAGER_PATH, json: { name: "Off" } },
  { name: "manager 403 role ADMIN on the manager mount", actor: "admin", path: MANAGER_PATH, json: { name: "Wrong Mount" } },
  { name: "manager 401 no token", actor: null, path: MANAGER_PATH, json: { name: "No Token" } },
  { name: "trailing slash and upper case reach the same route", actor: "admin", path: "/API/v1/admin/Facilities/", json: { name: "Odd Path" } },
  { name: "query string is ignored", actor: "admin", path: `${ADMIN_PATH}?companyId=665f0000000000000000c002`, json: { name: "Query" } },
  { name: "malformed param: a bad percent-escape under the path, allowed Origin", actor: "admin", path: `${ADMIN_PATH}/%E0%A4%A`, headers: { origin: ORIGIN }, json: { name: "x" } },
  { name: "preflight OPTIONS, allowed Origin", method: "OPTIONS", actor: null, headers: { origin: ORIGIN, "access-control-request-method": "POST", "access-control-request-headers": "content-type,authorization" } },
  { name: "neighbour still on Express: POST /facilities/bulk", actor: "admin", path: `${ADMIN_PATH}/bulk`, json: { items: [{ name: "Bulk One" }] } },
  { name: "neighbour still on Express: GET /facilities", method: "GET", actor: "admin", path: `${ADMIN_PATH}?search=pool` },
  { name: "neighbour: POST under the path answers the legacy 404", actor: "admin", path: `${ADMIN_PATH}/no-such-thing`, json: { name: "x" } },
  { name: "neighbour: PUT on the collection answers the legacy 404", method: "PUT", actor: "admin", json: { name: "x" } },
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
  return { method: s.method ?? "POST", path: s.path ?? ADMIN_PATH, headers, body };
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

describe("#103: POST /facilities through the gateway answers its Express recording, byte for byte", () => {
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
    fs.writeFileSync(RECORDING, JSON.stringify({ $comment: "Written by post-facilities-handover.test.ts with P2_RECORD_POST_FACILITIES=1 at the pinned ref (the last commit with POST /facilities on Express). Raw answers of the legacy app served directly; Date masked; bodies base64.", scenarios: recorded }, null, 2) + "\n");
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
    const at = (name: string) => SCENARIOS.findIndex((s) => s.name === name);
    expect(status(at("admin 201, allowed Origin: helmet + CORS on the real request"))).toBe(201);
    expect(body(at("admin 201, trimmed, description, sanitised text")).data).toMatchObject({ name: "A &amp; B&#x27;s &lt;Gym&gt;", description: "&quot;open&quot; 6-22" });
    expect(body(at("admin 400, name over the 200 cap (#117)"))).toEqual({ success: false, error: { name: ["Name must be 200 characters or fewer"] } });
    expect(status(at("admin 201, name exactly at the 200 cap"))).toBe(201);
    expect(status(at("admin 409, duplicate name"))).toBe(409);
    expect(status(at("admin 500, malformed JSON answered by the legacy error middleware"))).toBe(500);
    expect(body(at("admin 500, disallowed Origin answered by the legacy error middleware"))).toEqual({ success: false, error: "Not allowed by CORS" });
    expect(body(at("admin 500, the audit write fails after the row (no transaction)"))).toEqual({ success: false, error: "Failed to create facility" });
    expect(body(at("401 expired token")).code).toBe("TOKEN_EXPIRED");
    expect(body(at("403 company switched off (COMPANY_DISABLED), admin mount"))).toMatchObject({ code: "COMPANY_READ_ONLY", reason: "COMPANY_DISABLED" });
    expect(body(at("403 role MANAGER on the admin mount")).code).toBe("INSUFFICIENT_PERMISSIONS");
    expect(status(at("manager 201, assigned building"))).toBe(201);
    expect(body(at("manager 403 MANAGER_NO_BUILDING")).code).toBe("MANAGER_NO_BUILDING");
    expect(body(at("manager 404 BUILDING_NOT_FOUND (assigned building deleted)")).code).toBe("BUILDING_NOT_FOUND");
    expect(status(at("preflight OPTIONS, allowed Origin"))).toBe(204);
    expect(status(at("neighbour still on Express: POST /facilities/bulk"))).toBe(201);
  });
});

describe("#103: the route left Express - nothing is live twice", () => {
  it.skipIf(RECORD)("the legacy app alone answers its 404 to POST /facilities on both mounts; the gateway's router holds the Nest routes", () => {
    const at = (name: string) => SCENARIOS.findIndex((s) => s.name === name);
    for (const name of ["admin 201, allowed Origin: helmet + CORS on the real request", "manager 201, assigned building"]) {
      expect(legacyAnswers[at(name)].answer.status, name).toBe(404);
      expect(JSON.parse(legacyAnswers[at(name)].answer.body.toString("utf8")).error, name).toBe("Route not found");
    }
    const stack = (arms.gateway.getHttpAdapter().getInstance() as { router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> } }).router.stack;
    const routes = stack.filter((l) => l.route).map((l) => `${Object.keys(l.route!.methods).join(",")} ${l.route!.path}`);
    expect(routes.filter((r) => r.startsWith("post /api/v1/"))).toEqual(expect.arrayContaining(["post /api/v1/admin/facilities", "post /api/v1/manager/facilities"]));
  });
});

describe("#103: the rate limiter counts Nest-routed and legacy requests in one window", () => {
  it("after the scenarios, ported-route requests meet the 429 at the request number the recording met it", async () => {
    // Every scenario above went to this gateway instance once. Three never reach the limiter's count for
    // 127.0.0.1 (the preflight and the disallowed Origin end in CORS, before it; the proxied one counts
    // for 203.0.113.7), so the number is measured at the pinned ref and recorded, not assumed.
    let n = SCENARIOS.length;
    let last: RawAnswer | null = null;
    for (;;) {
      n++;
      fresh();
      last = await send(arms.after, request({ name: "rate", actor: "admin", json: { name: `Rate ${n}` } }));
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

describe("#103 entry condition 2: an error escaping a Nest route answers what the legacy global error handler answered", () => {
  it("a 400, a 404, a 500 and a malformed param - raw bytes equal, CORS headers included, and each went through the filter", async () => {
    const { Controller, Get, Module, Param, BadRequestException, NotFoundException } = await import("@nestjs/common");
    const { createLegacyExpressApp } = await import("@/legacy-express-app");
    const { handoverOf, registerHandover } = await import("@/gateway/handover");
    const { createGateway } = await import("@/gateway/create-gateway");
    const { default: express4 } = await import("express");
    // The REAL legacy global error handler, as the legacy app hands it over.
    const legacyHandler = handoverOf(createLegacyExpressApp().app)!.errorHandler;
    const thrown: Record<string, () => Error> = {
      "bad-request": () => new BadRequestException("bad input"),
      "not-found": () => new NotFoundException("no such thing"),
      boom: () => new Error("boom"),
    };
    let viaFilter = 0;
    let nestServed = 0;
    @Controller()
    class Throwing {
      @Get("e/:kind")
      e(@Param("kind") kind: string) {
        nestServed++;
        throw thrown[kind]();
      }
    }
    @Module({ controllers: [Throwing] })
    class ThrowingModule {}
    const build = () => {
      // The reference: Express 4 serving the same paths, ending in the same handler, as the legacy app did.
      const app = express4();
      app.set("trust proxy", 1);
      app.disable("x-powered-by"); // #104: as the legacy app answers (helmet, first in its chain, removes it)
      app.get("/e/:kind", (req) => {
        throw thrown[req.params.kind]();
      });
      app.use(legacyHandler as unknown as express4.ErrorRequestHandler);
      registerHandover(app, {
        modules: [ThrowingModule],
        errorHandler: (err, req, res, next) => {
          viaFilter++;
          legacyHandler(err, req, res, next);
        },
      });
      return app as never;
    };
    const p = await startArms(build, (legacy) => createGateway(legacy, { logger: false }));
    try {
      const cases = ["/e/bad-request", "/e/not-found", "/e/boom", "/e/%E0%A4%A"];
      for (const path of cases) {
        const r = { method: "GET", path, headers: { origin: ORIGIN } };
        const before = await send(p.before, r);
        const after = await send(p.after, r);
        expect(comparable(after), path).toEqual(comparable(before));
        expect(before.status, path).toBe(500);
        expect(JSON.parse(before.body.toString("utf8")), path).toEqual({ error: "Something went wrong!", message: "Internal server error" });
        expect(before.headers.find(([k]) => k.toLowerCase() === "access-control-allow-origin")?.[1], path).toBe(ORIGIN);
      }
      expect(nestServed).toBe(3); // the malformed param never reaches the handler: Express 5 refuses to decode it
      expect(viaFilter).toBe(4); // every one of the four was answered through LegacyErrorFilter, not by a fall-through
    } finally {
      await p.close();
    }
  });
});
