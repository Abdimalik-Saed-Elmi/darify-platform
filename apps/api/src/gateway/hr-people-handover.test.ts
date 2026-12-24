import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import fs from "fs";
import net from "net";
import path from "path";
import jwt from "jsonwebtoken";

/**
 * ISSUE #214 (P2-17): HRM PEOPLE - the six writes (create, edit and delete a Designation; create, edit and delete a
 * staff member, a login included) and the four reads on the same router (the two lists and one of each), all on the
 * admin mount's /hrm - ANSWER EXACTLY WHAT EXPRESS ANSWERED, RAW BYTES, AND LEAVE THE SAME ROWS.
 *
 * The shape of tenants-handover.test.ts (#203). The reference is a RECORDING (ADR-057): `__recordings__/hr-people.json`
 * was written by THIS file at the pinned ref - the last commit with these registrations on Express - from the legacy
 * app served directly, after checking that the gateway's fall-through answered the same bytes:
 *
 *   P2_RECORD_HR_PEOPLE=1 npx vitest run src/gateway/hr-people-handover.test.ts
 *
 * WHAT THIS FILE CARRIES THAT THE WRITE COMPARATOR CANNOT (docs/docs/findings/P2-17-staff):
 *   - a staff login's 2xx (create, and an edit that gives one or a new password). The User row's password is a bcrypt
 *     hash with a random salt. Here bcryptjs's `hash` is the real bcrypt run with ONE FIXED SALT (FIXED_SALT below), so
 *     the hash in the row is the same bytes on every run; the named-for checks prove with bcrypt.compareSync that it is
 *     the hash of the password the request sent. Nothing is masked. The fake client returns WHOLE rows for a nested
 *     `select`, so a `password` key inside a recorded staff member's `user` is that fake, not the app's answer: the
 *     real omission is proven on PostgreSQL by src/business/hr/people/infrastructure/prisma-people.postgres.test.ts;
 *   - a body that names a row by id (a designationId), which the comparator cannot send across two arms;
 *   - the two-row write with no transaction (ruling 3): the login is written, THEN the Employee; when the Employee's
 *     write fails the login stays (fake-prisma failOn "employee");
 *   - the staff-seat refusal (403 PLAN_LIMIT_EXCEEDED) against a Plan the test sets;
 *   - deleting a staff member who has payroll: Express does NOT refuse it - the login is retired, the Employee marked
 *     deleted, and no Payroll or PayrollLine row is touched;
 *   - the one owner-ruled answer (RULED): a staff edit that asks for another login address;
 *   - the four reads, an undecodable :param, a neighbour (allowances, on NestJS since ADR-060), the preflight and
 *     the rate limiter's window.
 */
const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "hr-people-handover-secret-32chars-xyz";
  return { db: null as unknown as import("@/test-support/fake-prisma").FakePrisma };
});
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
// bcrypt with one fixed salt (22 characters of bcrypt's alphabet): the real hash, the same bytes on every run.
vi.mock("bcryptjs", async (importActual) => {
  const actual = await importActual<typeof import("bcryptjs")>();
  const FIXED_SALT = "$2a$10$p217hrpeoplehandoversa";
  const hash = async (s: string) => actual.hashSync(s, FIXED_SALT);
  return { ...actual, hash, default: { ...(actual as unknown as { default: object }).default, hash } };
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

const RECORDING = path.join(__dirname, "__recordings__", "hr-people.json");
const RECORD = process.env.P2_RECORD_HR_PEOPLE === "1";

const C = "665f0000000000000000c001";
const C_OFF = "665f0000000000000000c002";
const PLAN = "665f0000000000000000d001";
const D_GUARD = "665f00000000000000006001"; // a live designation, code GRD
const D_CLEAN = "665f00000000000000006002"; // a live designation, code CLN
const D_OLD = "665f00000000000000006003"; // inactive
const D_GONE = "665f00000000000000006004"; // deleted
const D_OFF = "665f00000000000000006005"; // another Company's
const E_LOGIN = "665f00000000000000007001"; // with a MANAGER login, a designation and payroll lines
const E_PLAIN = "665f00000000000000007002"; // no login, code EMP-2
const E_OLD = "665f00000000000000007003"; // inactive
const E_GONE = "665f00000000000000007004"; // deleted
const E_OFF = "665f00000000000000007005"; // another Company's
const PAYROLL = "665f00000000000000008001";
const BAD = "%E0%A4%A"; // a :param that does not decode
const ORIGIN = "http://localhost:3000"; // on the legacy app's whitelist unconditionally
const users = {
  admin: { id: "665f0000000000000000a001", email: "admin@x.test", name: "Ayan", role: "ADMIN", companyId: C },
  manager: { id: "665f0000000000000000a004", email: "manager@x.test", name: "Hassan", role: "MANAGER", companyId: C },
  staffLogin: { id: "665f0000000000000000a005", email: "guled.staff@x.test", name: "Guled Staff", role: "MANAGER", companyId: C },
  stray: { id: "665f0000000000000000a006", email: "stray@x.test", name: "Stray Login", role: "TENANT", companyId: C },
};
type Actor = "admin" | "manager";

type Seed = { seats?: number };
function fresh(seed: Seed = {}) {
  h.db = new FakePrisma({ schema: true });
  const at = new Date("2026-11-02T00:00:00.000Z");
  h.db.seed("subscriptionPlan", { id: PLAN, name: "Growth", maxBuildings: 10, maxUnits: -1, maxStaffUsers: seed.seats ?? -1, isActive: true });
  h.db.seed("company", { id: C, name: "Hamar Homes", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false, maxBuildings: 5, currentPlanId: PLAN });
  h.db.seed("company", { id: C_OFF, name: "Another company", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false, maxBuildings: 5 });
  for (const u of Object.values(users)) h.db.seed("user", { ...u, phone: null, password: "x", isDeleted: false, isActive: true, lastLogin: null, createdAt: new Date("2026-11-01T00:00:00.000Z") });
  const designation = (id: string, name: string, code: string | null, extra: Record<string, unknown> = {}) =>
    h.db.seed("designation", { id, companyId: C, name, code, description: null, isActive: true, isDeleted: false, createdAt: at, updatedAt: at, ...extra });
  designation(D_GUARD, "Guard", "GRD");
  designation(D_CLEAN, "Cleaner", "CLN", { description: "Common areas" });
  designation(D_OLD, "Messenger", null, { isActive: false });
  designation(D_GONE, "Driver", "DRV", { isDeleted: true, isActive: false });
  designation(D_OFF, "Another company's", "OFF", { companyId: C_OFF });
  const employee = (id: string, fullName: string, extra: Record<string, unknown> = {}) =>
    h.db.seed("employee", {
      id, companyId: C, fullName, email: null, phone: null, employeeCode: null, role: "MANAGER", joiningDate: null, dateOfBirth: null, gender: null, address: null,
      emergencyContactName: null, emergencyContactPhone: null, bankName: null, bankAccountNumber: null, bankAccountName: null, loginEnabled: false, username: null,
      twoFactorEnabled: false, isActive: true, isDeleted: false, createdAt: at, updatedAt: at, designationId: null, userId: null, ...extra,
    });
  employee(E_LOGIN, "Guled Staff", { email: "guled.staff@x.test", employeeCode: "EMP-1", loginEnabled: true, userId: users.staffLogin.id, designationId: D_GUARD, phone: "+252610000101" });
  employee(E_PLAIN, "Hibo Plain", { employeeCode: "EMP-2", role: "TENANT", email: "hibo@x.test" });
  employee(E_OLD, "Idil Inactive", { isActive: false });
  employee(E_GONE, "Jama Gone", { isDeleted: true, isActive: false });
  employee(E_OFF, "Another company's staff", { companyId: C_OFF });
  h.db.seed("payroll", { id: PAYROLL, companyId: C, year: 2026, month: 10, status: "PAID", isDeleted: false, createdAt: at, updatedAt: at });
  h.db.seed("payrollLine", { id: "665f00000000000000008101", companyId: C, payrollId: PAYROLL, employeeId: E_LOGIN, basicSalary: 400, netPay: 400, status: "PAID", isDeleted: false, createdAt: at, updatedAt: at });
}

const SECRET = () => process.env.JWT_SECRET_KEY as string;
function token(actor: Actor): string {
  const u = users[actor];
  return jwt.sign({ id: u.id, email: u.email, role: u.role, companyId: u.companyId ?? undefined }, SECRET(), { expiresIn: "1h" });
}

const H = "/api/v1/admin/hrm";
const D = `${H}/designations`;
const S = `${H}/staff`;

/** The one password every login scenario sends; the named-for checks prove each stored hash is its hash. */
const PASSWORD = "p2-17-staff-password";

type Scenario = {
  name: string;
  actor?: Actor | null;
  method: string;
  path: string;
  headers?: Record<string, string>;
  json?: unknown;
  seed?: Seed;
  faultOn?: string;
};

/** In order. Do not reorder: the rate limiter's headers count every request before each one. Keep the total under 100. */
const SCENARIOS: Scenario[] = [
  // ---- the reads
  { name: "designations list 200, allowed Origin", actor: "admin", method: "GET", path: D, headers: { origin: ORIGIN } },
  { name: "designations list 200, inactive included", actor: "admin", method: "GET", path: `${D}?includeInactive=true` },
  { name: "designation get 200", actor: "admin", method: "GET", path: `${D}/${D_CLEAN}` },
  { name: "designation get 404, a deleted designation", actor: "admin", method: "GET", path: `${D}/${D_GONE}` },
  { name: "designation get 404, another company's", actor: "admin", method: "GET", path: `${D}/${D_OFF}` },
  { name: "staff list 200", actor: "admin", method: "GET", path: S },
  { name: "staff list 200, inactive included", actor: "admin", method: "GET", path: `${S}?includeInactive=true` },
  { name: "staff get 200 with its designation and login", actor: "admin", method: "GET", path: `${S}/${E_LOGIN}` },
  { name: "staff get 404, a deleted staff member", actor: "admin", method: "GET", path: `${S}/${E_GONE}` },
  { name: "staff get 404, another company's", actor: "admin", method: "GET", path: `${S}/${E_OFF}` },
  // ---- POST /hrm/designations
  { name: "designation create 201", actor: "admin", method: "POST", path: D, json: { name: "Supervisor", code: "  SUP  ", description: "Night shift", isActive: true } },
  { name: "designation create 201, a blank code is no code", actor: "admin", method: "POST", path: D, json: { name: "Gardener", code: "   " } },
  { name: "designation create 201, a deleted designation's code is free", actor: "admin", method: "POST", path: D, json: { name: "Driver again", code: "DRV" } },
  { name: "designation create 409, a code taken", actor: "admin", method: "POST", path: D, json: { name: "Guard two", code: "GRD" } },
  { name: "designation create 400, no name", actor: "admin", method: "POST", path: D, json: { code: "X" } },
  // ---- PUT /hrm/designations/:designationId
  { name: "designation put 200", actor: "admin", method: "PUT", path: `${D}/${D_CLEAN}`, json: { name: "Cleaner (day)", isActive: false } },
  { name: "designation put 200, its own code again", actor: "admin", method: "PUT", path: `${D}/${D_GUARD}`, json: { code: "GRD", description: "Gate" } },
  { name: "designation put 409, another's code", actor: "admin", method: "PUT", path: `${D}/${D_CLEAN}`, json: { code: "GRD" } },
  { name: "designation put 404, a deleted designation", actor: "admin", method: "PUT", path: `${D}/${D_GONE}`, json: { name: "x" } },
  { name: "designation put 400, a name that is not text", actor: "admin", method: "PUT", path: `${D}/${D_CLEAN}`, json: { name: 5 } },
  { name: "designation put, an undecodable id", actor: "admin", method: "PUT", path: `${D}/${BAD}`, json: { name: "x" } },
  // ---- DELETE /hrm/designations/:designationId
  { name: "designation delete 200, one a staff member holds", actor: "admin", method: "DELETE", path: `${D}/${D_GUARD}` },
  { name: "designation delete 404, another company's", actor: "admin", method: "DELETE", path: `${D}/${D_OFF}` },
  // ---- POST /hrm/staff
  {
    name: "staff create 201 with a login and a designation",
    actor: "admin",
    method: "POST",
    path: S,
    json: { fullName: "Khadra Login", email: "khadra@x.test", phone: "+252610000102", employeeCode: " EMP-9 ", designationId: D_CLEAN, joiningDate: "2026-11-15", gender: "FEMALE", loginEnabled: true, password: PASSWORD, role: "MANAGER", bankName: "Salaam", bankAccountNumber: "001", bankAccountName: "Khadra" },
  },
  { name: "staff create 201 without a login", actor: "admin", method: "POST", path: S, json: { fullName: "Liban No Login", email: "  ", phone: "+252610000103" } },
  { name: "staff create 201, a TENANT login takes no seat", actor: "admin", method: "POST", path: S, json: { fullName: "Mako Tenant Role", email: "mako@x.test", loginEnabled: true, password: PASSWORD, role: "TENANT" }, seed: { seats: 1 } },
  { name: "staff create 403, no staff seat left", actor: "admin", method: "POST", path: S, json: { fullName: "Nimco No Seat", email: "nimco@x.test", loginEnabled: true, password: PASSWORD }, seed: { seats: 2 } },
  { name: "staff create 500, the Employee write fails after the login (no transaction)", actor: "admin", method: "POST", path: S, json: { fullName: "Omar Fault", email: "omar@x.test", loginEnabled: true, password: PASSWORD }, faultOn: "employee" },
  { name: "staff create 400, a login with no password", actor: "admin", method: "POST", path: S, json: { fullName: "Qamar", email: "qamar@x.test", loginEnabled: true } },
  { name: "staff create 400, a login with no email", actor: "admin", method: "POST", path: S, json: { fullName: "Rahma", loginEnabled: true, password: PASSWORD } },
  { name: "staff create 409, an email taken", actor: "admin", method: "POST", path: S, json: { fullName: "Guled Two", email: "  guled.staff@x.test " } },
  { name: "staff create 409, an employee code taken", actor: "admin", method: "POST", path: S, json: { fullName: "Sahal", employeeCode: "EMP-2" } },
  { name: "staff create 400, a password too short", actor: "admin", method: "POST", path: S, json: { fullName: "Tusmo", email: "tusmo@x.test", loginEnabled: true, password: "short" } },
  // ---- PUT /hrm/staff/:employeeId
  { name: "staff put 200, a login given to a staff member without one", actor: "admin", method: "PUT", path: `${S}/${E_PLAIN}`, json: { loginEnabled: true, password: PASSWORD, role: "MANAGER" } },
  { name: "staff put 200, the login follows a rename and a role, no new hash", actor: "admin", method: "PUT", path: `${S}/${E_LOGIN}`, json: { fullName: "Guled S.", role: "ADMIN", email: "guled.s@x.test" } },
  { name: "staff put 200, the login's password and name changed", actor: "admin", method: "PUT", path: `${S}/${E_LOGIN}`, json: { fullName: "Guled Staff Renamed", password: PASSWORD } },
  { name: "staff put 200, the login taken away", actor: "admin", method: "PUT", path: `${S}/${E_LOGIN}`, json: { loginEnabled: false } },
  { name: "staff put 200, a designation by id and the code cleared", actor: "admin", method: "PUT", path: `${S}/${E_PLAIN}`, json: { designationId: D_GUARD, employeeCode: "", dateOfBirth: "1990-02-03" } },
  { name: "staff put 400, a login with no password for one without", actor: "admin", method: "PUT", path: `${S}/${E_PLAIN}`, json: { loginEnabled: true } },
  { name: "staff put 409, another's employee code", actor: "admin", method: "PUT", path: `${S}/${E_LOGIN}`, json: { employeeCode: "EMP-2" } },
  { name: "staff put 404, a deleted staff member", actor: "admin", method: "PUT", path: `${S}/${E_GONE}`, json: { fullName: "x" } },
  { name: "staff put, an undecodable id", actor: "admin", method: "PUT", path: `${S}/${BAD}`, json: { fullName: "x" } },
  // ---- DELETE /hrm/staff/:employeeId
  { name: "staff delete 200, one with a login and payroll lines", actor: "admin", method: "DELETE", path: `${S}/${E_LOGIN}` },
  { name: "staff delete 200, one without a login", actor: "admin", method: "DELETE", path: `${S}/${E_PLAIN}` },
  { name: "staff delete 404, another company's", actor: "admin", method: "DELETE", path: `${S}/${E_OFF}` },
  // ---- the edges, and a neighbour. It was on Express when this was recorded, and its name is the recording's key; NestJS answers it now (ADR-060).
  { name: "preflight OPTIONS on the staff list, allowed Origin", actor: null, method: "OPTIONS", path: S, headers: { origin: ORIGIN, "access-control-request-method": "POST" } },
  { name: "staff create 401, no token", actor: null, method: "POST", path: S, json: { fullName: "x" } },
  { name: "designation create 403, a manager", actor: "manager", method: "POST", path: D, json: { name: "x" } },
  { name: "staff get, an undecodable id", actor: "admin", method: "GET", path: `${S}/${BAD}` },
  { name: "neighbour: GET /hrm/allowances stays on Express", actor: "admin", method: "GET", path: `${H}/allowances` },
];

function request(s: Scenario): RawRequest {
  const headers: Record<string, string | number> = { ...(s.headers ?? {}) };
  if (s.actor) headers.authorization = `Bearer ${token(s.actor)}`;
  let body: string | undefined;
  if (s.json !== undefined) {
    body = JSON.stringify(s.json);
    headers["content-type"] = "application/json";
    headers["content-length"] = Buffer.byteLength(body);
  }
  return { method: s.method, path: s.path, headers, body };
}

const MODELS = ["designation", "employee", "user", "payroll", "payrollLine"] as const;
const rowsOf = async () => {
  const out: Record<string, unknown> = {};
  for (const m of MODELS) {
    const rows = (await (h.db.asGlobalClient as unknown as Record<string, { findMany: (a: unknown) => Promise<Array<Record<string, unknown>>> }>)[m].findMany({ orderBy: { id: "asc" } })) ?? [];
    out[m] = rows;
  }
  return out;
};

type Run = { request: { method: string; path: string }; answer: RawAnswer; rows: unknown };
async function run(base: string, s: Scenario): Promise<Run> {
  fresh(s.seed);
  if (s.faultOn) h.db.failOn.add(s.faultOn);
  const r = request(s);
  const answer = await send(base, r);
  h.db.failOn.clear();
  return { request: { method: r.method, path: r.path }, answer, rows: await rowsOf() };
}

let arms: Arms;
const realConnect = net.Socket.prototype.connect;
const gatewayAnswers: Run[] = [];
const legacyAnswers: Run[] = [];
const requestsSent = SCENARIOS.length;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-17T09:00:00.000Z") });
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
type Rows = Record<(typeof MODELS)[number], Array<Record<string, unknown>>>;
const rowsAfter = (name: string) => gatewayAnswers[at(name)].rows as Rows;
const rowOf = (name: string, model: (typeof MODELS)[number], id: string) => rowsAfter(name)[model].find((r) => r.id === id);

/** Rows as JSON: a BigInt column is written as "<digits>n". */
const plain = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? `${x}n` : x)));

/**
 * Owner-ruled answers that leave the recording (18 December 2026: the login address does not move on a staff edit).
 * The recording stays what Express answered; an entry is judged by its own test, and fails once it no longer differs.
 */
const RULED: Record<string, { status: number; body: unknown }> = {
  "staff put 200, the login follows a rename and a role, no new hash": {
    status: 409,
    body: {
      success: false,
      error:
        "This user's e-mail address is their login, and the address an invitation or a password reset is sent to, so it cannot be changed here. To move the account to a different address, deactivate this user and add the new address as a new user.",
      code: "EMAIL_IS_LOGIN_IDENTITY",
    },
  },
};
/**
 * A refusal whose words the owner has changed since the recording, and nothing else: the recorded sentence, and the one
 * said now. The status, the rest of the body and every row are still compared with the recording.
 * The owner, 21 December 2026: passwords are at least 10 characters (src/lib/password-rules.ts).
 */
const RULED_TEXT: Record<string, [recorded: string, now: string]> = {
  "staff create 400, a password too short": ["Too small: expected string to have >=8 characters", "Password must be at least 10 characters"],
};

/** Content-Length and ETag follow the body. */
const headersBut = (headers: unknown) => (headers as Array<[string, string]>).filter(([n]) => !["content-length", "etag"].includes(n.toLowerCase()));

type Recorded = { name: string; request: { method: string; path: string }; answer: ReturnType<typeof comparable>; rows: unknown };

/** The scenarios whose route left Express: after the move the legacy app alone answers each its 404. */
const MOVED = [
  "designations list 200, allowed Origin",
  "designation get 200",
  "staff list 200",
  "staff get 200 with its designation and login",
  "designation create 201",
  "designation put 200",
  "designation delete 200, one a staff member holds",
  "staff create 201 with a login and a designation",
  "staff put 200, a login given to a staff member without one",
  "staff delete 200, one with a login and payroll lines",
];

/**
 * Columns added after the recording: the login's session version (PostgreSQL migration 0009) and its count of wrong
 * passwords (0010). Setting a login's password adds one to the version and clears the count; retiring a login (or
 * switching it off) adds one to the version. So the scenario that sets a password leaves the version at 1, the count at
 * 0 and no lock, the scenarios that retire one leave its version at 1, and no other scenario writes them. That is
 * asserted here; then they are left out, and everything else is compared with the recording byte for byte. They show
 * in a body only because the FAKE client returns whole rows for a nested `select` (see the recording's comment); the
 * real client hides them from every answer (FROZEN_RESPONSE_OMIT).
 */
const SETS_A_PASSWORD = new Set(["staff put 200, the login's password and name changed"]);
const ENDS_SESSIONS = new Set([...SETS_A_PASSWORD, "staff put 200, the login taken away", "staff delete 200, one with a login and payroll lines"]);
function sinceRecording(name: string, body: string, rows: unknown): { body: string; bytes: number; rows: unknown } {
  const logins = (rows as { user: Array<Record<string, unknown>> }).user;
  const written = logins.filter((u) => "sessionVersion" in u).map((u) => [u.id, u.sessionVersion]);
  expect(written, `${name}: the session version`).toEqual(ENDS_SESSIONS.has(name) ? [[users.staffLogin.id, 1]] : []);
  const cleared = logins.filter((u) => "failedSignIns" in u || "signInLockedUntil" in u).map((u) => [u.id, u.failedSignIns, u.signInLockedUntil]);
  expect(cleared, `${name}: the count of wrong passwords`).toEqual(SETS_A_PASSWORD.has(name) ? [[users.staffLogin.id, 0, null]] : []);
  for (const u of logins) {
    delete u.sessionVersion;
    delete u.failedSignIns;
    delete u.signInLockedUntil;
  }
  const stripped = body.replace(/"sessionVersion":\d+,/g, "").replace(/"failedSignIns":0,"signInLockedUntil":null,/g, "");
  return { body: stripped, bytes: Buffer.byteLength(body) - Buffer.byteLength(stripped), rows };
}

describe("#214: every designation and staff route through the gateway answers its Express recording, byte for byte", () => {
  it("the scenarios stay under the rate limiter's window", () => {
    expect(requestsSent).toBeLessThan(100);
  });

  it.runIf(RECORD)("RECORDING at the pinned ref: the legacy app answers, and the gateway's fall-through answered the same bytes", () => {
    for (let i = 0; i < SCENARIOS.length; i++) {
      expect(comparable(gatewayAnswers[i].answer), SCENARIOS[i].name).toEqual(comparable(legacyAnswers[i].answer));
      expect(gatewayAnswers[i].rows, SCENARIOS[i].name).toEqual(legacyAnswers[i].rows);
    }
    const recorded: Recorded[] = SCENARIOS.map((s, i) => ({
      name: s.name,
      request: legacyAnswers[i].request,
      answer: comparable(legacyAnswers[i].answer),
      rows: plain(legacyAnswers[i].rows),
    }));
    fs.mkdirSync(path.dirname(RECORDING), { recursive: true });
    fs.writeFileSync(
      RECORDING,
      JSON.stringify(
        {
          $comment:
            "Written by hr-people-handover.test.ts with P2_RECORD_HR_PEOPLE=1 at the pinned ref (the last commit with the six designation and staff writes and their four reads on Express). Raw answers of the legacy app served directly and the rows each scenario left; Date masked; bodies base64; bcrypt ran with one fixed salt, so a login's hash is the same bytes on every run. A `password` key inside a recorded staff member's `user` is the FAKE client returning whole rows for a nested `select` - not the app's answer; the real omission is proven on PostgreSQL by src/business/hr/people/infrastructure/prisma-people.postgres.test.ts.",
          scenarios: recorded,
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
      expect(gatewayAnswers[i].request, rec.name).toEqual(rec.request);
      const added = sinceRecording(rec.name, Buffer.from(got.body, "base64").toString("utf8"), plain(gatewayAnswers[i].rows));
      const words = RULED_TEXT[rec.name];
      let recorded = Buffer.from(rec.answer.body, "base64").toString("utf8");
      if (words) {
        expect(recorded, `${rec.name}: the recorded words`).toContain(words[0]);
        recorded = recorded.replace(words[0], words[1]);
      }
      const reworded = added.bytes || words;
      expect({ name: rec.name, status: got.status, headers: reworded ? headersBut(got.headers) : got.headers, body: added.body }).toEqual({
        name: rec.name,
        status: rec.answer.status,
        headers: reworded ? headersBut(rec.answer.headers) : rec.answer.headers,
        body: recorded,
      });
      if (words) {
        const length = (h: unknown) => Number((h as Array<[string, string]>).find(([n]) => n.toLowerCase() === "content-length")?.[1]);
        expect(length(got.headers), rec.name).toBe(Buffer.byteLength(recorded));
      } else if (added.bytes) {
        const length = (h: unknown) => Number((h as Array<[string, string]>).find(([n]) => n.toLowerCase() === "content-length")?.[1]);
        expect(length(got.headers), rec.name).toBe(length(rec.answer.headers) + added.bytes);
      } else {
        expect(got, rec.name).toEqual(rec.answer);
      }
      expect(added.rows, rec.name).toEqual(rec.rows);
    }
  });

  it.skipIf(RECORD)("every OWNER-RULED scenario: refused as ruled, nothing written, and still different from the recording", async () => {
    const recording = JSON.parse(fs.readFileSync(RECORDING, "utf8")) as { scenarios: Recorded[] };
    fresh();
    const untouched = plain(await rowsOf());
    for (const [name, ruled] of Object.entries(RULED)) {
      const rec = recording.scenarios[at(name)];
      const got = comparable(gatewayAnswers[at(name)].answer);
      expect(got.status, `${name}: no longer differs from the recording`).not.toBe(rec.answer.status);
      expect({ status: got.status, body: body(name) }, name).toEqual(ruled);
      expect(headersBut(got.headers), `${name} (headers but Content-Length and ETag)`).toEqual(headersBut(rec.answer.headers));
      expect(plain(gatewayAnswers[at(name)].rows), `${name} (rows)`).toEqual(untouched);
    }
  });

  it("the scenarios answer what they are named for (so a recording of the wrong thing cannot pass)", async () => {
    // the reads
    expect(body("designations list 200, allowed Origin").data.map((d: { id: string }) => d.id)).toEqual([D_CLEAN, D_GUARD]);
    expect(body("designations list 200, inactive included").data.map((d: { id: string }) => d.id)).toEqual([D_CLEAN, D_GUARD, D_OLD]);
    expect(body("designation get 200").data).toMatchObject({ id: D_CLEAN, name: "Cleaner", code: "CLN" });
    expect(status("designation get 404, a deleted designation")).toBe(404);
    expect(status("designation get 404, another company's")).toBe(404);
    expect(body("staff list 200").data.map((e: { id: string }) => e.id)).toEqual([E_LOGIN, E_PLAIN]);
    expect(body("staff list 200, inactive included").data.map((e: { id: string }) => e.id)).toEqual([E_LOGIN, E_PLAIN, E_OLD]);
    expect(body("staff get 200 with its designation and login").data).toMatchObject({ id: E_LOGIN, designation: { id: D_GUARD, name: "Guard", code: "GRD" }, user: { id: users.staffLogin.id, email: users.staffLogin.email } });
    expect(status("staff get 404, a deleted staff member")).toBe(404);
    expect(status("staff get 404, another company's")).toBe(404);
    // designations
    expect(status("designation create 201")).toBe(201);
    expect(rowsAfter("designation create 201").designation.find((d) => d.name === "Supervisor")).toMatchObject({ code: "SUP", companyId: C, description: "Night shift" });
    expect(rowsAfter("designation create 201, a blank code is no code").designation.find((d) => d.name === "Gardener")?.code ?? null).toBeNull();
    expect(status("designation create 201, a deleted designation's code is free")).toBe(201);
    expect(status("designation create 409, a code taken")).toBe(409);
    expect(status("designation create 400, no name")).toBe(400);
    expect(rowOf("designation put 200", "designation", D_CLEAN)).toMatchObject({ name: "Cleaner (day)", isActive: false });
    expect(status("designation put 200, its own code again")).toBe(200);
    expect(status("designation put 409, another's code")).toBe(409);
    expect(status("designation put 404, a deleted designation")).toBe(404);
    expect(status("designation put 400, a name that is not text")).toBe(400);
    expect(rowOf("designation delete 200, one a staff member holds", "designation", D_GUARD)).toMatchObject({ isDeleted: true, isActive: false });
    expect(rowOf("designation delete 200, one a staff member holds", "employee", E_LOGIN)?.designationId).toBe(D_GUARD);
    expect(status("designation delete 404, another company's")).toBe(404);
    // staff create: the login first, then the Employee; bcrypt ran with the test's one fixed salt
    expect(status("staff create 201 with a login and a designation")).toBe(201);
    const login = rowsAfter("staff create 201 with a login and a designation").user.find((u) => u.email === "khadra@x.test");
    expect(login).toMatchObject({ role: "MANAGER", companyId: C, isActive: true, name: "Khadra Login" });
    expect(bcrypt.compareSync(PASSWORD, login?.password as string)).toBe(true);
    expect(bcrypt.getRounds(login?.password as string)).toBe(10);
    expect(rowsAfter("staff create 201 with a login and a designation").employee.find((e) => e.fullName === "Khadra Login")).toMatchObject({ userId: login?.id, designationId: D_CLEAN, employeeCode: "EMP-9", loginEnabled: true });
    expect(body("staff create 201 with a login and a designation").data.designation).toMatchObject({ id: D_CLEAN });
    expect(status("staff create 201 without a login")).toBe(201);
    expect(rowsAfter("staff create 201 without a login").user).toHaveLength(Object.keys(users).length);
    expect(status("staff create 201, a TENANT login takes no seat")).toBe(201);
    expect(body("staff create 403, no staff seat left")).toMatchObject({ code: "PLAN_LIMIT_EXCEEDED", limit: 2 });
    expect(rowsAfter("staff create 403, no staff seat left").user.some((u) => u.email === "nimco@x.test")).toBe(false);
    expect(status("staff create 500, the Employee write fails after the login (no transaction)")).toBe(500);
    expect(rowsAfter("staff create 500, the Employee write fails after the login (no transaction)").user.some((u) => u.email === "omar@x.test")).toBe(true);
    expect(rowsAfter("staff create 500, the Employee write fails after the login (no transaction)").employee.some((e) => e.fullName === "Omar Fault")).toBe(false);
    expect(body("staff create 400, a login with no password").error).toBe("Password is required when login access is enabled");
    expect(body("staff create 400, a login with no email").error).toBe("Email is required when login access is enabled");
    expect(status("staff create 409, an email taken")).toBe(409);
    expect(status("staff create 409, an employee code taken")).toBe(409);
    expect(status("staff create 400, a password too short")).toBe(400);
    // staff edit
    const given = rowOf("staff put 200, a login given to a staff member without one", "employee", E_PLAIN);
    expect(given).toMatchObject({ loginEnabled: true, role: "MANAGER" });
    const givenLogin = rowsAfter("staff put 200, a login given to a staff member without one").user.find((u) => u.id === given?.userId);
    expect(givenLogin).toMatchObject({ email: "hibo@x.test", role: "MANAGER" });
    expect(bcrypt.compareSync(PASSWORD, givenLogin?.password as string)).toBe(true);
    const renamed = rowOf("staff put 200, the login's password and name changed", "user", users.staffLogin.id);
    expect(renamed).toMatchObject({ name: "Guled Staff Renamed", isDeleted: false });
    expect(bcrypt.compareSync(PASSWORD, renamed?.password as string)).toBe(true);
    expect(rowOf("staff put 200, the login taken away", "user", users.staffLogin.id)).toMatchObject({ isActive: false, isDeleted: true });
    expect(rowOf("staff put 200, the login taken away", "employee", E_LOGIN)).toMatchObject({ loginEnabled: false, userId: null });
    expect(rowOf("staff put 200, a designation by id and the code cleared", "employee", E_PLAIN)).toMatchObject({ designationId: D_GUARD, employeeCode: null });
    expect(body("staff put 400, a login with no password for one without").error).toBe("Password is required when enabling login access");
    expect(status("staff put 409, another's employee code")).toBe(409);
    expect(status("staff put 404, a deleted staff member")).toBe(404);
    // staff delete: never refused for payroll; the login retired, nothing of payroll touched
    expect(status("staff delete 200, one with a login and payroll lines")).toBe(200);
    expect(rowOf("staff delete 200, one with a login and payroll lines", "employee", E_LOGIN)).toMatchObject({ isDeleted: true, isActive: false, loginEnabled: false });
    expect(rowOf("staff delete 200, one with a login and payroll lines", "user", users.staffLogin.id)).toMatchObject({ isDeleted: true, isActive: false });
    fresh();
    const untouched = plain(await rowsOf()) as Rows;
    expect(plain(rowsAfter("staff delete 200, one with a login and payroll lines").payroll)).toEqual(untouched.payroll);
    expect(plain(rowsAfter("staff delete 200, one with a login and payroll lines").payrollLine)).toEqual(untouched.payrollLine);
    expect(status("staff delete 200, one without a login")).toBe(200);
    expect(status("staff delete 404, another company's")).toBe(404);
    // the edges and the neighbour
    expect(status("preflight OPTIONS on the staff list, allowed Origin")).toBe(204);
    expect(status("staff create 401, no token")).toBe(401);
    expect(status("designation create 403, a manager")).toBe(403);
    expect(status("neighbour: GET /hrm/allowances stays on Express")).toBe(200);
  });
});

describe("#214: the routes left Express - nothing is live twice", () => {
  it.skipIf(RECORD)("the legacy app alone answers its 404 to every moved route; the gateway's router holds the Nest routes", () => {
    for (const name of MOVED) {
      expect(legacyAnswers[at(name)].answer.status, name).toBe(404);
      expect(JSON.parse(legacyAnswers[at(name)].answer.body.toString("utf8")).error, name).toBe("Route not found");
    }
    const stack = (arms.gateway.getHttpAdapter().getInstance() as { router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> } }).router.stack;
    const routes = stack.filter((l) => l.route).map((l) => `${Object.keys(l.route!.methods).join(",")} ${l.route!.path}`);
    expect(routes).toEqual(
      expect.arrayContaining([
        `get ${D}`,
        `post ${D}`,
        `get ${D}/:designationId`,
        `put ${D}/:designationId`,
        `delete ${D}/:designationId`,
        `get ${S}`,
        `post ${S}`,
        `get ${S}/:employeeId`,
        `put ${S}/:employeeId`,
        `delete ${S}/:employeeId`,
        // ADR-060: allowances, deductions, salary structures and advances (src/business/hr/salary-setup).
        `get ${H}/allowances`,
        `post ${H}/allowances`,
        `get ${H}/allowances/:allowanceId`,
        `put ${H}/allowances/:allowanceId`,
        `delete ${H}/allowances/:allowanceId`,
        `get ${H}/deductions`,
        `post ${H}/deductions`,
        `get ${H}/deductions/:deductionId`,
        `put ${H}/deductions/:deductionId`,
        `delete ${H}/deductions/:deductionId`,
        `get ${H}/salary-structures`,
        `post ${H}/salary-structures`,
        `get ${H}/salary-structures/:structureId`,
        `put ${H}/salary-structures/:structureId`,
        `delete ${H}/salary-structures/:structureId`,
        `get ${H}/advances`,
        `post ${H}/advances`,
        `get ${H}/advances/:advanceId`,
        `delete ${H}/advances/:advanceId`,
        // ADR-060: payrolls and payslips (src/business/hr/payroll), the last of /hrm on Express.
        `get ${H}/payrolls`,
        `post ${H}/payrolls`,
        `get ${H}/payrolls/:payrollId`,
        `put ${H}/payrolls/:payrollId`,
        `delete ${H}/payrolls/:payrollId`,
        `post ${H}/payrolls/:payrollId/process`,
        `post ${H}/payrolls/:payrollId/pay-salary`,
        `get ${H}/payrolls/:payrollId/lines/:lineId`,
        `post ${H}/payrolls/:payrollId/lines/:lineId/recalculate`,
        `post ${H}/payrolls/:payrollId/lines/:lineId/process`,
        `put ${H}/payrolls/:payrollId/lines/:lineId`,
        `post ${H}/payrolls/:payrollId/lines/:lineId/pay-salary`,
        `delete ${H}/payrolls/:payrollId/lines/:lineId`,
        `get ${H}/payslips`,
        `get ${H}/payslips/:payslipId`,
      ]),
    );
  });
});

describe("#214: the rate limiter counts Nest-routed and legacy requests in one window", () => {
  it("after the scenarios, list reads meet the 429 at the request number the recording met it", async () => {
    let n = requestsSent;
    let last: RawAnswer | null = null;
    for (;;) {
      n++;
      fresh();
      last = await send(arms.after, request({ name: "rate", actor: "admin", method: "GET", path: S }));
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
  });
});
