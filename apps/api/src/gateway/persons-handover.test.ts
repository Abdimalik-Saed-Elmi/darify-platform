import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "fs";
import net from "net";
import path from "path";
import jwt from "jsonwebtoken";

/**
 * ISSUE #106 (P2-08): POST /persons, GET /persons and GET /persons/:personId ANSWER EXACTLY WHAT EXPRESS
 * ANSWERED - RAW BYTES.
 *
 * The shape of facilities-rest-handover.test.ts (#104). The reference is a RECORDING (ADR-057):
 * `__recordings__/persons.json` was written by THIS file at the pinned ref - the last commit with these three
 * registrations on Express - from the legacy app served directly, after checking that the gateway's
 * fall-through answered the same bytes:
 *
 *   P2_RECORD_PERSONS=1 npx vitest run src/gateway/persons-handover.test.ts
 *
 * Without the variable the gateway's answer to every scenario must equal its recording: status, status
 * message, every raw header IN WIRE ORDER (only `Date` masked) and the body byte for byte - helmet, CORS on a
 * real request and a preflight, the shared rate limiter's headers and its 429, authenticate's 401s, the
 * writable-company 403 on a write and its pass-through on a read, the role 403s, the zod 400s, the rule 400 and
 * 404s, the legacy body parser's and path decoder's errors, HEAD (which Express answers from the GET route,
 * behind the same guards), and the owner-login route beside them (on Express when this was recorded; #319 moved it) - and leave the same
 * rows, audit rows included. Date is frozen; a real JWT is minted per actor, so the REAL authenticate runs.
 */
const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "persons-handover-secret-32-characters";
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

const RECORDING = path.join(__dirname, "__recordings__", "persons.json");
const RECORD = process.env.P2_RECORD_PERSONS === "1";

const C = "665f0000000000000000c001";
const C_OFF = "665f0000000000000000c002";
const P_SAHRA = "665f0000000000000000e001";
const P_JAZEERA = "665f0000000000000000e002";
const P_DELETED = "665f0000000000000000e003";
const P_SELF = "665f0000000000000000e004";
const P_OTHER = "665f0000000000000000e005";
const P_XASAN = "665f0000000000000000e006";
const P_NONE = "665f0000000000000000e0ff";
const ORIGIN = "http://localhost:3000"; // on the legacy app's whitelist unconditionally
const users = {
  admin: { id: "665f0000000000000000a001", email: "admin@x.test", name: "Ayan", role: "ADMIN", companyId: C },
  adminNoCompany: { id: "665f0000000000000000a002", email: "nocompany@x.test", name: "Nur", role: "ADMIN", companyId: null },
  adminOff: { id: "665f0000000000000000a003", email: "off@x.test", name: "Omar", role: "ADMIN", companyId: C_OFF },
  manager: { id: "665f0000000000000000a004", email: "manager@x.test", name: "Hassan", role: "MANAGER", companyId: C },
  owner: { id: "665f0000000000000000a005", email: "owner@x.test", name: "Sahra", role: "PROPERTY_OWNER", companyId: C },
  tenant: { id: "665f0000000000000000a008", email: "tenant@x.test", name: "Tahliil", role: "TENANT", companyId: C },
  global: { id: "665f0000000000000000a009", email: "global@x.test", name: "Gacal", role: "GLOBAL_ADMIN", companyId: null },
};
type Actor = keyof typeof users;

const person = (id: string, companyId: string, fields: Record<string, unknown>) => ({
  id,
  companyId,
  kind: "INDIVIDUAL",
  origin: "RECORDED",
  isCompanySelf: false,
  emailNeedsReview: false,
  isDeleted: false,
  userId: null,
  name: null,
  title: null,
  gender: null,
  email: null,
  phone: null,
  idType: null,
  nationalId: null,
  passportNumber: null,
  nationality: null,
  ...fields,
});

function fresh() {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Demo", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  h.db.seed("company", { id: C_OFF, name: "Switched off", currency: "USD", timezone: "Africa/Mogadishu", isActive: false, isDeleted: false });
  for (const u of Object.values(users)) h.db.seed("user", { ...u, password: "x", isDeleted: false, isActive: true });
  h.db.seed("person", person(P_SAHRA, C, { name: "Sahra Cali", phone: "+252615550001", email: "sahra@example.test", userId: users.owner.id, origin: "OWNER_LOGIN" }));
  h.db.seed("person", person(P_JAZEERA, C, { kind: "ORGANISATION", name: "Jazeera Holdings", email: "office@jazeera.example.test" }));
  h.db.seed("person", person(P_DELETED, C, { name: "Deleted Dahir", phone: "+252615550002", isDeleted: true }));
  h.db.seed("person", person(P_SELF, C, { kind: "ORGANISATION", name: "Demo", isCompanySelf: true, origin: "COMPANY_SELF" }));
  h.db.seed("person", person(P_OTHER, C_OFF, { name: "Other Company Osman", phone: "+252615550001" }));
  h.db.seed("person", person(P_XASAN, C, { name: "Xasan Cumar", phone: "+252615550003", idType: "NATIONAL_ID", nationalId: "SO-1001", passportNumber: "P1001" }));
}

const SECRET = () => process.env.JWT_SECRET_KEY as string;
function token(actor: Actor, kind: "valid" | "expired" | "bad-signature" = "valid"): string {
  const u = users[actor];
  const payload = { id: u.id, email: u.email, role: u.role, companyId: u.companyId ?? undefined };
  if (kind === "expired") return jwt.sign({ ...payload, exp: Math.floor(Date.now() / 1000) - 60 }, SECRET());
  return jwt.sign(payload, kind === "bad-signature" ? "another-secret-entirely-not-the-arms" : SECRET(), { expiresIn: "1h" });
}

type Scenario = { name: string; actor?: Actor | null; token?: "valid" | "expired" | "bad-signature"; method: string; path: string; headers?: Record<string, string>; json?: unknown; raw?: string; contentType?: string; faultOn?: string };
const A = "/api/v1/admin/persons";

/** In order. Do not reorder: the rate limiter's headers count every request before each one. */
const SCENARIOS: Scenario[] = [
  // ---- GET /persons
  { name: "GET list 200, allowed Origin: helmet + CORS on the real request", actor: "admin", method: "GET", path: A, headers: { origin: ORIGIN } },
  { name: "GET list 200, q in the name, case-insensitive", actor: "admin", method: "GET", path: `${A}?q=SAHRA` },
  { name: "GET list 200, q in the phone", actor: "admin", method: "GET", path: `${A}?q=550003` },
  { name: "GET list 200, q in the national ID", actor: "admin", method: "GET", path: `${A}?q=so-1001` },
  { name: "GET list 200, q in the passport number", actor: "admin", method: "GET", path: `${A}?q=P1001` },
  { name: "GET list 200, q in the email", actor: "admin", method: "GET", path: `${A}?q=jazeera.example` },
  { name: "GET list 200, a blank q is no q", actor: "admin", method: "GET", path: `${A}?q=%20%20` },
  { name: "GET list 200, kind ORGANISATION", actor: "admin", method: "GET", path: `${A}?kind=ORGANISATION` },
  { name: "GET list 200, limit 1", actor: "admin", method: "GET", path: `${A}?limit=1` },
  { name: "GET list 400, limit 0", actor: "admin", method: "GET", path: `${A}?limit=0` },
  { name: "GET list 400, limit over 50", actor: "admin", method: "GET", path: `${A}?limit=51` },
  { name: "GET list 400, limit not a number", actor: "admin", method: "GET", path: `${A}?limit=ten` },
  { name: "GET list 400, kind not an option", actor: "admin", method: "GET", path: `${A}?kind=ROBOT` },
  { name: "GET list 400, q over 100 characters", actor: "admin", method: "GET", path: `${A}?q=${"q".repeat(101)}` },
  { name: "GET list 400, q given twice (an array)", actor: "admin", method: "GET", path: `${A}?q=a&q=b` },
  { name: "GET list, a bracketed query key: the legacy app's qs parser makes it an object", actor: "admin", method: "GET", path: `${A}?q[$ne]=x` },
  { name: "GET list 400, user has no company", actor: "adminNoCompany", method: "GET", path: A },
  { name: "GET list 200, company switched off: a read passes requireWritableCompany", actor: "adminOff", method: "GET", path: A },
  { name: "GET list 401 no token, allowed Origin", actor: null, method: "GET", path: A, headers: { origin: ORIGIN } },
  { name: "GET list 401 invalid token", actor: "admin", token: "bad-signature", method: "GET", path: A },
  { name: "GET list 401 expired token", actor: "admin", token: "expired", method: "GET", path: A },
  { name: "GET list 403 role MANAGER", actor: "manager", method: "GET", path: A },
  { name: "GET list 403 role PROPERTY_OWNER", actor: "owner", method: "GET", path: A },
  { name: "GET list 403 role GLOBAL_ADMIN", actor: "global", method: "GET", path: A },
  { name: "HEAD list 200: Express answers HEAD from the GET route", actor: "admin", method: "HEAD", path: A },
  { name: "HEAD list 401 no token: HEAD passes the guards too", actor: null, method: "HEAD", path: A },
  // ---- GET /persons/:personId
  { name: "GET one 200, with a login", actor: "admin", method: "GET", path: `${A}/${P_SAHRA}`, headers: { origin: ORIGIN } },
  { name: "GET one 200, an organisation", actor: "admin", method: "GET", path: `${A}/${P_JAZEERA}` },
  { name: "GET one 404, soft-deleted", actor: "admin", method: "GET", path: `${A}/${P_DELETED}` },
  { name: "GET one 404, the Company's own Person", actor: "admin", method: "GET", path: `${A}/${P_SELF}` },
  { name: "GET one 404, another company's", actor: "admin", method: "GET", path: `${A}/${P_OTHER}` },
  { name: "GET one 404, no such id", actor: "admin", method: "GET", path: `${A}/${P_NONE}` },
  { name: "GET one 400, an id that is not an id", actor: "admin", method: "GET", path: `${A}/not-an-id` },
  { name: "GET one, a malformed percent-escape in the id: the path decoder's error", actor: "admin", method: "GET", path: `${A}/%E0%A4%A` },
  { name: "GET one 400, user has no company", actor: "adminNoCompany", method: "GET", path: `${A}/${P_SAHRA}` },
  { name: "GET one 401 no token", actor: null, method: "GET", path: `${A}/${P_SAHRA}` },
  { name: "GET one 403 role TENANT", actor: "tenant", method: "GET", path: `${A}/${P_SAHRA}` },
  { name: "HEAD one 200", actor: "admin", method: "HEAD", path: `${A}/${P_SAHRA}` },
  { name: "HEAD one 401 no token", actor: null, method: "HEAD", path: `${A}/${P_SAHRA}` },
  // ---- POST /persons
  { name: "POST 201 phone only, allowed Origin", actor: "admin", method: "POST", path: A, headers: { origin: ORIGIN }, json: { name: "Hodan Ali", phone: "+252615550010" } },
  {
    name: "POST 201 every identity field, trimmed",
    actor: "admin",
    method: "POST",
    path: A,
    json: { kind: "INDIVIDUAL", name: "  Faarax Nuur ", phone: " +252615550011 ", email: " faarax@example.test ", title: " Mr ", gender: " male ", idType: " PASSPORT ", nationalId: " SO-2002 ", passportNumber: " P2002 ", nationality: " Somali " },
  },
  { name: "POST 201 an organisation with an email only", actor: "admin", method: "POST", path: A, json: { kind: "ORGANISATION", name: "Bakaal Traders", email: "office@bakaal.example.test" } },
  { name: "POST 201 a duplicate phone, ID and passport is a warning, never a refusal", actor: "admin", method: "POST", path: A, json: { name: "Xasan C.", phone: "+252615550003", nationalId: "SO-1001", passportNumber: "P1001" } },
  { name: "POST 201 a blank email and blank optionals are left out", actor: "admin", method: "POST", path: A, json: { name: "Blank Bashiir", phone: "+252615550012", email: "", title: "  ", gender: null } },
  { name: "POST 201 sanitised text", actor: "admin", method: "POST", path: A, json: { name: "A & B's <Holdings>", phone: "+252615550013" } },
  { name: "POST 201 behind a proxy: X-Forwarded-For decides the audit row's ipAddress", actor: "admin", method: "POST", path: A, headers: { "x-forwarded-for": "203.0.113.7" }, json: { name: "Proxy Person", phone: "+252615550014" } },
  { name: "POST 201 urlencoded body", actor: "admin", method: "POST", path: A, raw: "name=Form%20Person&phone=%2B252615550015", contentType: "application/x-www-form-urlencoded" },
  { name: "POST 400 PERSON_NEEDS_CONTACT: a name and nothing to reach them by", actor: "admin", method: "POST", path: A, json: { name: "Nobody Reachable" } },
  { name: "POST 400 PERSON_NEEDS_CONTACT: a blank phone and an empty email", actor: "admin", method: "POST", path: A, json: { name: "Blank Contacts", phone: "   ", email: "" } },
  { name: "POST 400 name missing", actor: "admin", method: "POST", path: A, json: { phone: "+252615550016" } },
  { name: "POST 400 name blank after trim", actor: "admin", method: "POST", path: A, json: { name: "   ", phone: "+252615550016" } },
  { name: "POST 400 name over 200 characters", actor: "admin", method: "POST", path: A, json: { name: "N".repeat(201), phone: "+252615550016" } },
  { name: "POST 400 email malformed", actor: "admin", method: "POST", path: A, json: { name: "Bad Mail", email: "not-an-email" } },
  { name: "POST 400 kind not an option", actor: "admin", method: "POST", path: A, json: { kind: "ROBOT", name: "Robot", phone: "+252615550016" } },
  { name: "POST 400 body an array", actor: "admin", method: "POST", path: A, json: ["Hodan"] },
  { name: "POST 400 no body at all", actor: "admin", method: "POST", path: A },
  { name: "POST 400 user has no company", actor: "adminNoCompany", method: "POST", path: A, json: { name: "No Company", phone: "+252615550017" } },
  { name: "POST 500 malformed JSON answered by the legacy error middleware", actor: "admin", method: "POST", path: A, raw: '{"name": ', contentType: "application/json" },
  { name: "POST 500 the audit write fails after the Person is recorded", actor: "admin", method: "POST", path: A, json: { name: "Half Recorded", phone: "+252615550018" }, faultOn: "auditLog" },
  { name: "POST 403 company switched off (COMPANY_DISABLED)", actor: "adminOff", method: "POST", path: A, json: { name: "Off", phone: "+252615550019" } },
  { name: "POST 401 no token", actor: null, method: "POST", path: A, json: { name: "No Token", phone: "+252615550020" } },
  { name: "POST 401 expired token", actor: "admin", token: "expired", method: "POST", path: A, json: { name: "Expired", phone: "+252615550020" } },
  { name: "POST 403 role MANAGER", actor: "manager", method: "POST", path: A, json: { name: "Wrong Role", phone: "+252615550020" } },
  { name: "POST 403 role TENANT", actor: "tenant", method: "POST", path: A, json: { name: "Wrong Role", phone: "+252615550020" } },
  // ---- the edges of the paths, and the neighbours
  { name: "trailing slash and upper case reach GET /persons", actor: "admin", method: "GET", path: "/API/v1/admin/Persons/" },
  { name: "trailing slash and upper case reach GET /persons/:personId", actor: "admin", method: "GET", path: `/api/v1/ADMIN/persons/${P_JAZEERA}/` },
  { name: "trailing slash reaches POST /persons", actor: "admin", method: "POST", path: `${A}/`, json: { name: "Slash Person", phone: "+252615550021" } },
  { name: "query string on POST is ignored", actor: "admin", method: "POST", path: `${A}?companyId=${C_OFF}`, json: { name: "Query Person", phone: "+252615550022" } },
  { name: "preflight OPTIONS on /persons, allowed Origin", actor: null, method: "OPTIONS", path: A, headers: { origin: ORIGIN, "access-control-request-method": "POST", "access-control-request-headers": "content-type,authorization" } },
  { name: "preflight OPTIONS on /persons/:personId, allowed Origin", actor: null, method: "OPTIONS", path: `${A}/${P_SAHRA}`, headers: { origin: ORIGIN, "access-control-request-method": "GET", "access-control-request-headers": "authorization" } },
  { name: "neighbour: PUT /persons/:personId answers the legacy 404 after the guards", actor: "admin", method: "PUT", path: `${A}/${P_SAHRA}`, json: { name: "x" } },
  { name: "neighbour: PUT /persons/:personId without a token answers 401 (the mount's guards run first)", actor: null, method: "PUT", path: `${A}/${P_SAHRA}`, json: { name: "x" } },
  { name: "neighbour: DELETE /persons/:personId answers the legacy 404", actor: "admin", method: "DELETE", path: `${A}/${P_SAHRA}` },
  { name: "neighbour: POST /persons/:personId with a malformed escape: the path decoder's error", actor: "admin", method: "POST", path: `${A}/%E0%A4%A`, json: { name: "x" } },
  { name: "neighbour still on Express: POST /persons/:personId/owner-login", actor: "admin", method: "POST", path: `${A}/${P_NONE}/owner-login`, json: {} },
  { name: "neighbour still on Express: POST /persons/:personId/owner-login with a malformed escape", actor: "admin", method: "POST", path: `${A}/%E0%A4%A/owner-login`, json: {} },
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
  persons: await h.db.asGlobalClient.person.findMany({ orderBy: { id: "asc" } }),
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
const names = (name: string) => (body(name).data as Array<{ name: string }>).map((p) => p.name);
type PersonRow = { id: string; companyId: string; name: string | null; phone: string | null; email: string | null; title: string | null; origin: string };
const personsAfter = (name: string) => (gatewayAnswers[at(name)].rows as { persons: PersonRow[] }).persons;
const auditsAfter = (name: string) => (gatewayAnswers[at(name)].rows as { auditLogs: Array<{ action: string; entityType: string; ipAddress?: string; metadata?: unknown }> }).auditLogs;

describe("#106: POST /persons, GET /persons and GET /persons/:personId through the gateway answer their Express recording, byte for byte", () => {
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
    fs.writeFileSync(
      RECORDING,
      JSON.stringify({ $comment: "Written by persons-handover.test.ts with P2_RECORD_PERSONS=1 at the pinned ref (the last commit with POST /persons, GET /persons and GET /persons/:personId on Express). Raw answers of the legacy app served directly; Date masked; bodies base64.", scenarios: recorded }, null, 2) + "\n",
    );
  });

  /**
   * ADR-060: no route serves this address, and the Express router whose guards refused it first is gone. Without a token it
   * answers, byte for byte, what the same request was recorded to answer an administrator: the legacy 404. What the general limit
   * has left (RateLimit-Remaining) counts every request, so that one header stays this scenario's own recorded one.
   */
  const UNKNOWN_WITHOUT_TOKEN = "neighbour: PUT /persons/:personId without a token answers 401 (the mount's guards run first)";
  const UNKNOWN_AS_ADMIN = "neighbour: PUT /persons/:personId answers the legacy 404 after the guards";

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
    expect(names("GET list 200, allowed Origin: helmet + CORS on the real request")).toEqual(["Jazeera Holdings", "Sahra Cali", "Xasan Cumar"]);
    expect(body("GET list 200, allowed Origin: helmet + CORS on the real request").data.find((p: { id: string }) => p.id === P_SAHRA).hasLogin).toBe(true);
    expect(names("GET list 200, q in the name, case-insensitive")).toEqual(["Sahra Cali"]);
    expect(names("GET list 200, q in the phone")).toEqual(["Xasan Cumar"]);
    expect(names("GET list 200, q in the national ID")).toEqual(["Xasan Cumar"]);
    expect(names("GET list 200, q in the passport number")).toEqual(["Xasan Cumar"]);
    expect(names("GET list 200, q in the email")).toEqual(["Jazeera Holdings"]);
    expect(names("GET list 200, a blank q is no q")).toHaveLength(3);
    expect(names("GET list 200, kind ORGANISATION")).toEqual(["Jazeera Holdings"]);
    expect(names("GET list 200, limit 1")).toEqual(["Jazeera Holdings"]);
    for (const n of ["GET list 400, limit 0", "GET list 400, limit over 50", "GET list 400, limit not a number", "GET list 400, kind not an option", "GET list 400, q over 100 characters", "GET list 400, q given twice (an array)", "GET list 400, user has no company"]) {
      expect(status(n), n).toBe(400);
    }
    expect(names("GET list 200, company switched off: a read passes requireWritableCompany")).toEqual(["Other Company Osman"]);
    expect(body("GET list 401 expired token").code).toBe("TOKEN_EXPIRED");
    expect(body("GET list 403 role MANAGER").code).toBe("INSUFFICIENT_PERMISSIONS");
    expect(status("HEAD list 200: Express answers HEAD from the GET route")).toBe(200);
    expect(gatewayAnswers[at("HEAD list 200: Express answers HEAD from the GET route")].answer.body.length).toBe(0);
    expect(status("HEAD list 401 no token: HEAD passes the guards too")).toBe(401);
    // The fake client returns the whole row whatever `select` says, so the row's key list is the fake's, not the
    // wire's; the real select (person-directory.queries.ts) is held by the write comparator and the read lane.
    expect(body("GET one 200, with a login")).toMatchObject({
      success: true,
      data: { id: P_SAHRA, kind: "INDIVIDUAL", name: "Sahra Cali", phone: "+252615550001", email: "sahra@example.test", idType: null, nationalId: null, passportNumber: null, hasLogin: true },
    });
    expect(body("GET one 200, an organisation").data).toMatchObject({ id: P_JAZEERA, kind: "ORGANISATION", hasLogin: false });
    for (const n of ["GET one 404, soft-deleted", "GET one 404, the Company's own Person", "GET one 404, another company's", "GET one 404, no such id"]) {
      expect(body(n), n).toEqual({ success: false, code: "PERSON_NOT_FOUND", error: "No person with that id in this company." });
    }
    expect(body("GET one 400, an id that is not an id")).toEqual({ success: false, error: "personId must be an id" });
    expect(status("GET one 400, user has no company")).toBe(400);
    expect(status("HEAD one 401 no token")).toBe(401);
    expect(body("POST 201 phone only, allowed Origin")).toMatchObject({ success: true, data: { name: "Hodan Ali", kind: "INDIVIDUAL", hasLogin: false }, warnings: { possibleDuplicates: [] } });
    expect(personsAfter("POST 201 every identity field, trimmed").find((p) => p.name === "Faarax Nuur")).toMatchObject({ phone: "+252615550011", email: "faarax@example.test", title: "Mr", origin: "RECORDED" });
    expect(body("POST 201 an organisation with an email only").data).toMatchObject({ kind: "ORGANISATION", email: "office@bakaal.example.test" });
    expect(body("POST 201 a duplicate phone, ID and passport is a warning, never a refusal").warnings.possibleDuplicates.map((d: { id: string }) => d.id)).toEqual([P_XASAN]);
    expect(auditsAfter("POST 201 a duplicate phone, ID and passport is a warning, never a refusal")[0].metadata).toEqual({ module: "core-persons", possibleDuplicates: [P_XASAN] });
    const blank = personsAfter("POST 201 a blank email and blank optionals are left out").find((p) => p.name === "Blank Bashiir");
    expect([blank?.email ?? null, blank?.title ?? null]).toEqual([null, null]);
    expect(body("POST 201 sanitised text").data.name).toBe("A &amp; B&#x27;s &lt;Holdings&gt;");
    expect(auditsAfter("POST 201 behind a proxy: X-Forwarded-For decides the audit row's ipAddress")[0].ipAddress).toBe("203.0.113.7");
    expect(body("POST 201 urlencoded body").data).toMatchObject({ name: "Form Person", phone: "+252615550015" });
    expect(body("POST 400 PERSON_NEEDS_CONTACT: a name and nothing to reach them by")).toEqual({
      success: false,
      code: "PERSON_NEEDS_CONTACT",
      error: "A person needs a phone number or an email address, so that they can be reached.",
    });
    expect(body("POST 400 PERSON_NEEDS_CONTACT: a blank phone and an empty email").code).toBe("PERSON_NEEDS_CONTACT");
    for (const n of ["POST 400 name missing", "POST 400 name blank after trim", "POST 400 name over 200 characters", "POST 400 email malformed", "POST 400 kind not an option", "POST 400 body an array", "POST 400 no body at all", "POST 400 user has no company"]) {
      expect(status(n), n).toBe(400);
    }
    expect(body("POST 400 email malformed")).toEqual({ success: false, error: { email: ["Valid email is required"] } });
    expect(body("POST 500 the audit write fails after the Person is recorded")).toEqual({ success: false, error: "Failed recording the person" });
    expect(personsAfter("POST 500 the audit write fails after the Person is recorded").some((p) => p.name === "Half Recorded")).toBe(true);
    expect(body("POST 403 company switched off (COMPANY_DISABLED)")).toMatchObject({ code: "COMPANY_READ_ONLY", reason: "COMPANY_DISABLED" });
    expect(status("POST 401 no token")).toBe(401);
    expect(body("POST 403 role MANAGER").code).toBe("INSUFFICIENT_PERMISSIONS");
    expect(status("trailing slash and upper case reach GET /persons")).toBe(200);
    expect(status("trailing slash and upper case reach GET /persons/:personId")).toBe(200);
    expect(status("trailing slash reaches POST /persons")).toBe(201);
    expect(body("query string on POST is ignored").data).toMatchObject({ name: "Query Person" });
    expect(personsAfter("query string on POST is ignored").find((p) => p.name === "Query Person")).toMatchObject({ companyId: C });
    expect(status("preflight OPTIONS on /persons, allowed Origin")).toBe(204);
    expect(body("neighbour: PUT /persons/:personId answers the legacy 404 after the guards").error).toBe("Route not found");
    expect(status(UNKNOWN_WITHOUT_TOKEN)).toBe(404);
    expect(body(UNKNOWN_WITHOUT_TOKEN)).toEqual(body(UNKNOWN_AS_ADMIN));
    expect(status("neighbour still on Express: GET /unit-types")).toBe(200);
  });
});

describe("#106: the routes left Express - nothing is live twice", () => {
  it.skipIf(RECORD)("the legacy app alone answers its 404 to every moved route; the gateway's router holds the Nest routes", () => {
    for (const name of ["GET list 200, allowed Origin: helmet + CORS on the real request", "GET one 200, with a login", "POST 201 phone only, allowed Origin"]) {
      expect(legacyAnswers[at(name)].answer.status, name).toBe(404);
      expect(JSON.parse(legacyAnswers[at(name)].answer.body.toString("utf8")).error, name).toBe("Route not found");
    }
    // Moved by #319 (ADR-060): the owner login is platform's and was left on Express here. Now Nest has it.
    const ownerLogin = "neighbour still on Express: POST /persons/:personId/owner-login";
    expect(gatewayAnswers[at(ownerLogin)].answer.status).toBe(400);
    expect(legacyAnswers[at(ownerLogin)].answer.status).toBe(404);
    expect(JSON.parse(legacyAnswers[at(ownerLogin)].answer.body.toString("utf8")).error).toBe("Route not found");
    const stack = (arms.gateway.getHttpAdapter().getInstance() as { router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> } }).router.stack;
    const routes = stack.filter((l) => l.route).map((l) => `${Object.keys(l.route!.methods).join(",")} ${l.route!.path}`);
    expect(routes).toEqual(expect.arrayContaining(["get /api/v1/admin/persons", "post /api/v1/admin/persons", "get /api/v1/admin/persons/:personId", "post /api/v1/admin/persons/:personId/owner-login"]));
  });
});

describe("#106: the rate limiter counts Nest-routed and legacy requests in one window", () => {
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
