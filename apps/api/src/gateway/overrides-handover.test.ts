import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "fs";
import net from "net";
import path from "path";
import jwt from "jsonwebtoken";

/**
 * ISSUE #153 (P3-1, M4 - THE FIRST MONEY WRITE): THE COMPANY OVERRIDES ANSWER EXACTLY WHAT EXPRESS ANSWERED - RAW
 * BYTES - AND THE BILL READS A POSTGRESQL-SPELLED OVERRIDE AS MONGODB'S. The global mount's /selling router
 * (src/routes/global/overridesRoutes.ts at the pin) served four routes - GET and POST /:companyId/overrides, GET
 * /:companyId/billing and POST /overrides/:overrideId/revoke - behind the mount's own chain: authenticate, then
 * authorize(GLOBAL_ADMIN) (src/routes/global/index.ts). They move to NestJS. The shape of building-post-handover.test.ts.
 *
 * The reference is a RECORDING (ADR-057), not a live twin: `__recordings__/overrides.json` was written by THIS file at
 * the pinned ref - the last commit with the routes on Express - from the legacy app served directly, after checking
 * that the gateway's fall-through answered the same bytes:
 *
 *   P2_RECORD_OVERRIDES=1 npx vitest run src/gateway/overrides-handover.test.ts
 *
 * Without the variable the gateway's answer to every SCENARIO must equal its recording: status, status message, every
 * raw header IN WIRE ORDER (only `Date` masked), the body byte for byte, and the rows the requests left (the Company's
 * overrides - MONEY: each amount, percent and grant as given - and the audit rows).
 *
 * A scenario is one request or a write followed by its READ-BACK: GET /:companyId/billing after each grant and each
 * revoke, so the discount is seen to reach the bill, not only the row.
 *
 * THE POSTGRESQL SPELLING. `CompanyOverride.kind` is a String on MongoDB and the enum CompanyOverrideKind on
 * PostgreSQL, whose client hands a row back as the enum NAME (DISCOUNT_AMOUNT, DISCOUNT_PERCENT, EXTRA_BUILDINGS).
 * Every scenario marked `twin` runs a second time on the same Company with its overrides seeded in THAT spelling, and
 * must answer byte for byte what the MongoDB-spelled scenario recorded (the rate limiter's two counting headers
 * aside, since the twin is a later request). At the pin the twins answered the bug - every discount and grant
 * ignored - and the recording keeps those answers under `postgresSpellingAtPin`, as the measurement of the defect.
 *
 * The fake database cannot refuse an enum value, so the grant's own 500 on the real PostgreSQL client is measured by
 * the write comparator (docs/docs/findings/P3-01-overrides/), not here.
 *
 * Every scenario starts from a freshly seeded in-memory database (src/test-support/fake-prisma.ts) and runs in a
 * fixed order on ONE app instance per arm, so the rate limiter's counts are the same at each step on the recording and
 * on the replay. A real JWT is minted per actor, so the REAL authenticate runs.
 */
const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "overrides-handover-test-secret-32-chars-long";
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

const RECORDING = path.join(__dirname, "__recordings__", "overrides.json");
const RECORD = process.env.P2_RECORD_OVERRIDES === "1";

const C = "665f0000000000000000c001";
const C_GONE = "665f0000000000000000c002"; // deleted
const C_NOPLAN = "665f0000000000000000c003"; // no plan, no membership
const PLAN = "665f00000000000000000e01";
const V1 = "665f00000000000000000e11";
const M1 = "665f00000000000000000e21";
const O = {
  amount: "665f00000000000000000f01",
  percent: "665f00000000000000000f02",
  grant: "665f00000000000000000f03",
  revoked: "665f00000000000000000f04",
  future: "665f00000000000000000f05",
  ended: "665f00000000000000000f06",
};
const UNKNOWN_OVERRIDE = "665f00000000000000000fff";
const ORIGIN = "http://localhost:3000"; // on the legacy app's whitelist unconditionally
const users = {
  global: { id: "665f0000000000000000a009", email: "global@x.test", name: "Gacal", role: "GLOBAL_ADMIN", companyId: null },
  admin: { id: "665f0000000000000000a001", email: "admin@x.test", name: "Ayan", role: "ADMIN", companyId: C },
  tenant: { id: "665f0000000000000000a008", email: "tenant@x.test", name: "Tahliil", role: "TENANT", companyId: C },
};
type Actor = keyof typeof users;

/** The Company's overrides: three live, and one each revoked, not yet started and ended. */
type Spelling = "mongo" | "postgres";
const SPELLED: Record<Spelling, Record<"discount_amount" | "discount_percent" | "extra_buildings", string>> = {
  mongo: { discount_amount: "discount_amount", discount_percent: "discount_percent", extra_buildings: "extra_buildings" },
  // The PostgreSQL client hands CompanyOverride.kind back as its enum NAME (stored @map'd to the lower-case spelling).
  postgres: { discount_amount: "DISCOUNT_AMOUNT", discount_percent: "DISCOUNT_PERCENT", extra_buildings: "EXTRA_BUILDINGS" },
};

function fresh(spelling: Spelling = "mongo") {
  h.db = new FakePrisma({ schema: true });
  const k = SPELLED[spelling];
  // The plan today (a re-price to 120) and the version the Company joined on (100): the bill reads the PINNED one.
  h.db.seed("subscriptionPlan", { id: PLAN, name: "Growth", monthlyPrice: 120, setupPrice: 50, pricePerExtraBuilding: 25, maxBuildings: 2, maxUnits: 20, maxStaffUsers: 5, currentVersion: 2, isActive: true, isDeleted: false, retiredAt: null });
  h.db.seed("subscriptionPlanVersion", { id: V1, planId: PLAN, version: 1, monthlyPrice: 100, setupPrice: 40, pricePerExtraBuilding: 20, maxBuildings: 2, maxStaffUsers: 4 });
  h.db.seed("company", { id: C, name: "Hamar Homes", country: "Somalia", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false, currentPlanId: PLAN, currentMembershipId: M1 });
  h.db.seed("company", { id: C_GONE, name: "Closed", currency: "USD", timezone: "Africa/Mogadishu", isActive: false, isDeleted: true, currentPlanId: PLAN });
  h.db.seed("company", { id: C_NOPLAN, name: "No Plan Yet", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  h.db.seed("companyMembership", { id: M1, companyId: C, planId: PLAN, planVersionId: V1, startDate: new Date("2026-07-01T00:00:00.000Z"), status: "ACTIVE" });
  for (const u of Object.values(users)) h.db.seed("user", { ...u, password: "x", isDeleted: false, isActive: true });
  // Four live Buildings (one over the plan's two plus the one granted) and a deleted one that does not count.
  for (let i = 1; i <= 4; i += 1) h.db.seed("building", { id: `665f0000000000000000b00${i}`, companyId: C, name: `Building ${i}`, isDeleted: false, isActive: true });
  h.db.seed("building", { id: "665f0000000000000000b009", companyId: C, name: "Demolished", isDeleted: true, isActive: false });
  const row = (id: string, kind: string, extra: Record<string, unknown>) =>
    h.db.seed("companyOverride", { id, companyId: C, kind, amount: null, percent: null, buildings: null, startsOn: new Date("2026-11-01T00:00:00.000Z"), endsOn: null, createdById: users.global.id, createdAt: new Date("2026-11-01T08:00:00.000Z"), revokedAt: null, revokedById: null, revokedReason: null, ...extra });
  row(O.amount, k.discount_amount, { amount: 12.5, reason: "launch discount" });
  row(O.percent, k.discount_percent, { percent: 10, reason: "ten per cent for a year", endsOn: new Date("2027-11-01T00:00:00.000Z") });
  row(O.grant, k.extra_buildings, { buildings: 1, reason: "one more building" });
  row(O.revoked, k.discount_amount, { amount: 40, reason: "taken back", revokedAt: new Date("2026-11-20T00:00:00.000Z"), revokedById: users.global.id, revokedReason: "granted in error" });
  row(O.future, k.discount_percent, { percent: 50, reason: "next year's half", startsOn: new Date("2027-01-01T00:00:00.000Z") });
  row(O.ended, k.extra_buildings, { buildings: 3, reason: "the season is over", createdById: null, endsOn: new Date("2026-11-30T00:00:00.000Z") });
}

const SECRET = () => process.env.JWT_SECRET_KEY as string;
function token(actor: Actor, kind: "valid" | "expired" | "bad-signature" = "valid"): string {
  const u = users[actor];
  const payload = { id: u.id, email: u.email, role: u.role, companyId: u.companyId ?? undefined };
  if (kind === "expired") return jwt.sign({ ...payload, exp: Math.floor(Date.now() / 1000) - 60 }, SECRET());
  return jwt.sign(payload, kind === "bad-signature" ? "another-secret-entirely-not-the-arms" : SECRET(), { expiresIn: "1h" });
}

type Req = {
  actor?: Actor | null;
  token?: "valid" | "expired" | "bad-signature";
  method?: string;
  path: string;
  headers?: Record<string, string>;
  json?: unknown;
  raw?: string;
  contentType?: string;
};
type Scenario = { name: string; requests: Req[]; twin?: boolean; faultOn?: string };

const S = "/api/v1/global/selling";
const BILL = `${S}/${C}/billing`;
const LIST = `${S}/${C}/overrides`;
const GRANT = LIST;
const REVOKE = (id: string) => `${S}/overrides/${id}/revoke`;
const readBack: Req = { actor: "global", method: "GET", path: BILL };
const grant = (json: unknown, extra: Partial<Req> = {}): Req => ({ actor: "global", path: GRANT, json, ...extra });

/** In order. Do not reorder: the rate limiter's headers count every request before each one. */
const SCENARIOS: Scenario[] = [
  // ---- the reads: what the Company pays, from the pinned version and its live overrides ----
  { name: "billing 200: the pinned version, one building over the granted allowance, ten per cent then 12.50 off", twin: true, requests: [{ actor: "global", method: "GET", path: BILL, headers: { origin: ORIGIN } }] },
  { name: "overrides 200: the live and not-yet-started rows, newest first, each with its granter, and the bill", twin: true, requests: [{ actor: "global", method: "GET", path: LIST }] },
  { name: "overrides 200 ?includeRevoked=true: the revoked row too", twin: true, requests: [{ actor: "global", method: "GET", path: `${LIST}?includeRevoked=true` }] },
  { name: "billing 404 COMPANY_NOT_FOUND: a deleted Company", requests: [{ actor: "global", method: "GET", path: `${S}/${C_GONE}/billing` }] },
  { name: "billing 200 a Company with no plan: nothing pinned, nothing charged", requests: [{ actor: "global", method: "GET", path: `${S}/${C_NOPLAN}/billing` }] },
  { name: "overrides 404 COMPANY_NOT_FOUND: a deleted Company", requests: [{ actor: "global", method: "GET", path: `${S}/${C_GONE}/overrides` }] },

  // ---- grant: each 201 read back through the bill ----
  { name: "grant 201 discount_amount 15, allowed Origin; the bill falls by 15", twin: true, requests: [grant({ kind: "discount_amount", amount: 15, reason: "  loyalty  " }, { headers: { origin: ORIGIN } }), readBack] },
  { name: "grant 201 discount_percent '12.5' (coerced), dated; the bill takes 22.5 per cent", twin: true, requests: [grant({ kind: "discount_percent", percent: "12.5", startsOn: "2026-12-01T00:00:00.000Z", endsOn: "2027-06-01T00:00:00.000Z", reason: "half-year promotion" }), readBack] },
  { name: "grant 201 extra_buildings 2; nothing over the allowance, no extra charge", twin: true, requests: [grant({ kind: "extra_buildings", buildings: 2, reason: "two more buildings" }), readBack] },
  { name: "grant 201 starting next year: on the list, not on the bill", twin: true, requests: [grant({ kind: "discount_amount", amount: 30, startsOn: "2027-02-01T00:00:00.000Z", reason: "from February" }), readBack] },
  { name: "grant 201 a sub-cent amount is stored as given (0.005)", twin: true, requests: [grant({ kind: "discount_amount", amount: 0.005, reason: "half a cent" }), readBack] },
  { name: "grant 201 a discount larger than the bill: the bill stops at zero", requests: [grant({ kind: "discount_amount", amount: 5000, reason: "everything off" }), readBack] },
  { name: "grant 201 a percent of 100 with an amount sent too: only the percent is kept", requests: [grant({ kind: "discount_percent", percent: 100, amount: 7, buildings: 3, reason: "free" }), readBack] },
  { name: "grant 201 a form-encoded body (the urlencoded parser coerces the amount)", requests: [{ actor: "global", path: GRANT, raw: "kind=discount_amount&amount=9.99&reason=from+a+form", contentType: "application/x-www-form-urlencoded" }] },
  { name: "grant 201 behind a proxy: the audit row's ip is the socket's, X-Forwarded-For is not read", requests: [grant({ kind: "extra_buildings", buildings: 1, reason: "proxied" }, { headers: { "x-forwarded-for": "203.0.113.7" } })] },
  { name: "grant 400 zod: an unknown kind", requests: [grant({ kind: "free_module", reason: "x" })] },
  { name: "grant 400 zod: the reason missing", requests: [grant({ kind: "discount_amount", amount: 5 })] },
  { name: "grant 400 zod: a blank reason", requests: [grant({ kind: "discount_amount", amount: 5, reason: "   " })] },
  { name: "grant 400 zod: a money discount with no amount", requests: [grant({ kind: "discount_amount", reason: "x" })] },
  { name: "grant 400 zod: a percent over 100", requests: [grant({ kind: "discount_percent", percent: 101, reason: "x" })] },
  { name: "grant 400 zod: a negative grant of buildings", requests: [grant({ kind: "extra_buildings", buildings: -6, reason: "x" })] },
  { name: "grant 400 zod: half a building", requests: [grant({ kind: "extra_buildings", buildings: 1.5, reason: "x" })] },
  { name: "grant 400 zod: a start that is not a datetime", requests: [grant({ kind: "discount_amount", amount: 5, startsOn: "2026-12-01", reason: "x" })] },
  { name: "grant 400 zod: a JSON array body", requests: [grant(["discount_amount"])] },
  { name: "grant 400 zod: no body at all", requests: [{ actor: "global", path: GRANT }] },
  { name: "grant 400 BAD_VALUE: a discount of nothing", requests: [grant({ kind: "discount_amount", amount: 0, reason: "nothing" })] },
  { name: "grant 400 BAD_VALUE: zero extra buildings", requests: [grant({ kind: "extra_buildings", buildings: 0, reason: "none" })] },
  { name: "grant 400 BAD_DATES: an end before the start", requests: [grant({ kind: "discount_percent", percent: 5, startsOn: "2027-01-01T00:00:00.000Z", endsOn: "2026-12-31T00:00:00.000Z", reason: "backwards" })] },
  { name: "grant 404 COMPANY_NOT_FOUND: a deleted Company", requests: [{ actor: "global", path: `${S}/${C_GONE}/overrides`, json: { kind: "discount_amount", amount: 5, reason: "x" } }] },
  { name: "grant 500 the audit write fails after the row: the row stays", faultOn: "auditLog", requests: [grant({ kind: "discount_amount", amount: 3, reason: "no audit" })] },
  { name: "grant 500 the row's write fails: nothing written", faultOn: "companyOverride", requests: [grant({ kind: "discount_amount", amount: 3, reason: "no row" })] },
  { name: "grant 500, malformed JSON answered by the legacy error middleware", requests: [{ actor: "global", path: GRANT, raw: '{"kind": ', contentType: "application/json" }] },

  // ---- revoke: each 200 read back through the bill ----
  { name: "revoke 200 the 12.50 discount, allowed Origin; the bill rises by it", twin: true, requests: [{ actor: "global", path: REVOKE(O.amount), json: { reason: "  ended early  " }, headers: { origin: ORIGIN } }, readBack] },
  { name: "revoke 200 the extra-buildings grant; the building over is charged again", twin: true, requests: [{ actor: "global", path: REVOKE(O.grant), json: { reason: "no longer needed" } }, readBack] },
  { name: "revoke 200 a grant not yet started", requests: [{ actor: "global", path: REVOKE(O.future), json: { reason: "cancelled" } }, readBack] },
  { name: "revoke 200 an ended grant", requests: [{ actor: "global", path: REVOKE(O.ended), json: { reason: "tidy" } }] },
  { name: "revoke 409 ALREADY_REVOKED", requests: [{ actor: "global", path: REVOKE(O.revoked), json: { reason: "again" } }] },
  { name: "revoke 404 OVERRIDE_NOT_FOUND", requests: [{ actor: "global", path: REVOKE(UNKNOWN_OVERRIDE), json: { reason: "x" } }] },
  { name: "revoke 400 zod: no reason", requests: [{ actor: "global", path: REVOKE(O.percent), json: {} }] },
  { name: "revoke 400 zod: no body at all", requests: [{ actor: "global", path: REVOKE(O.percent) }] },
  { name: "revoke 500 the audit write fails after the update: the row stays revoked", faultOn: "auditLog", requests: [{ actor: "global", path: REVOKE(O.percent), json: { reason: "no audit" } }] },

  // ---- the global mount's chain ----
  { name: "401 no token, allowed Origin", requests: [{ actor: null, path: GRANT, json: { kind: "discount_amount", amount: 5, reason: "x" }, headers: { origin: ORIGIN } }] },
  { name: "401 no token and an invalid body: the guard first", requests: [{ actor: null, path: GRANT, json: { kind: 5 } }] },
  { name: "401 invalid token", requests: [{ actor: "global", token: "bad-signature", path: REVOKE(O.percent), json: { reason: "x" } }] },
  { name: "401 expired token", requests: [{ actor: "global", token: "expired", method: "GET", path: BILL }] },
  { name: "403 role ADMIN on the global mount", requests: [{ actor: "admin", path: GRANT, json: { kind: "discount_amount", amount: 5, reason: "x" } }] },
  { name: "403 role TENANT on the global mount", requests: [{ actor: "tenant", path: REVOKE(O.percent), json: { reason: "x" } }] },
  { name: "403 role ADMIN reading the bill", requests: [{ actor: "admin", method: "GET", path: BILL }] },
  { name: "a raw companyId that does not decode", requests: [{ actor: "global", path: `${S}/%E0/overrides`, json: { kind: "discount_amount", amount: 5, reason: "x" } }] },
  { name: "a raw overrideId that does not decode", requests: [{ actor: "global", path: `${S}/overrides/%E0/revoke`, json: { reason: "x" } }] },
  { name: "trailing slash and upper case reach the same route", requests: [{ actor: "global", path: `/API/v1/global/Selling/${C}/Overrides/`, json: { kind: "extra_buildings", buildings: 1, reason: "cased" } }] },
  { name: "revoke: trailing slash and upper case", requests: [{ actor: "global", path: `/api/v1/GLOBAL/selling/OVERRIDES/${O.percent}/Revoke/`, json: { reason: "cased" } }] },
  { name: "preflight OPTIONS, allowed Origin", requests: [{ method: "OPTIONS", actor: null, path: GRANT, headers: { origin: ORIGIN, "access-control-request-method": "POST", "access-control-request-headers": "content-type,authorization" } }] },
  { name: "HEAD on the bill answers as a GET without a body", requests: [{ actor: "global", method: "HEAD", path: BILL }] },
  { name: "neighbour: PUT on the overrides answers the legacy 404 (granted and revoked, never edited)", requests: [{ actor: "global", method: "PUT", path: LIST, json: { reason: "x" } }] },
  { name: "neighbour still on Express: GET /global/plans", requests: [{ actor: "global", method: "GET", path: "/api/v1/global/plans" }] },
];
const TWINS = SCENARIOS.filter((s) => s.twin);

function request(r: Req): RawRequest {
  const headers: Record<string, string | number> = { ...(r.headers ?? {}) };
  if (r.actor) headers.authorization = `Bearer ${token(r.actor, r.token)}`;
  let body: string | undefined;
  if (r.json !== undefined) {
    body = JSON.stringify(r.json);
    headers["content-type"] = "application/json";
  } else if (r.raw !== undefined) {
    body = r.raw;
    headers["content-type"] = r.contentType ?? "application/json";
  }
  if (body !== undefined) headers["content-length"] = Buffer.byteLength(body);
  return { method: r.method ?? "POST", path: r.path, headers, body };
}

type Ran = { answers: RawAnswer[]; rows: unknown };
type Recorded = { name: string; requests: Array<{ method: string; path: string }>; answers: Array<ReturnType<typeof comparable>>; rows: unknown };
const rowsOf = async () => ({
  overrides: await h.db.asGlobalClient.companyOverride.findMany({ orderBy: { id: "asc" } }),
  auditLogs: await h.db.asGlobalClient.auditLog.findMany({ orderBy: { id: "asc" } }),
});

async function run(base: string, s: Scenario, spelling: Spelling = "mongo"): Promise<Ran> {
  fresh(spelling);
  const answers: RawAnswer[] = [];
  for (const [i, r] of s.requests.entries()) {
    // A declared fault is on the WRITE only, never on its read-back.
    if (s.faultOn && i === 0) h.db.failOn.add(s.faultOn);
    answers.push(await send(base, request(r)));
    h.db.failOn.clear();
  }
  return { answers, rows: await rowsOf() };
}

let arms: Arms;
const realConnect = net.Socket.prototype.connect;
const gatewayAnswers: Ran[] = [];
const legacyAnswers: Ran[] = [];
const gatewayTwins: Ran[] = [];
const legacyTwins: Ran[] = [];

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
  // One pass per arm, in order, so each arm's rate limiter sees exactly the sequence the recording saw: every
  // scenario, then every twin.
  for (const s of SCENARIOS) gatewayAnswers.push(await run(arms.after, s));
  for (const s of TWINS) gatewayTwins.push(await run(arms.after, s, "postgres"));
  for (const s of SCENARIOS) legacyAnswers.push(await run(arms.before, s));
  for (const s of TWINS) legacyTwins.push(await run(arms.before, s, "postgres"));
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
const answerOf = (name: string, n = 0) => gatewayAnswers[at(name)].answers[n];
const status = (name: string, n = 0) => answerOf(name, n).status;
const body = (name: string, n = 0) => JSON.parse(answerOf(name, n).body.toString("utf8") || "null");
type Row = Record<string, unknown>;
const rows = (name: string) => gatewayAnswers[at(name)].rows as { overrides: Row[]; auditLogs: Row[] };
const SEEDED = new Set(Object.values(O));
const added = (name: string) => rows(name).overrides.filter((o) => !SEEDED.has(o.id as string));
/** The rate limiter's two counting headers move with the request count; a twin is a later request. */
const RATE_COUNTERS = new Set(["ratelimit-remaining", "ratelimit-reset"]);
const withoutCounters = (a: ReturnType<typeof comparable>) => ({ ...a, headers: a.headers.filter(([n]) => !RATE_COUNTERS.has(n.toLowerCase())) });

const recordOf = (list: Scenario[], ran: Ran[]): Recorded[] =>
  list.map((s, i) => ({
    name: s.name,
    requests: s.requests.map((r) => ({ method: r.method ?? "POST", path: r.path })),
    answers: ran[i].answers.map(comparable),
    rows: JSON.parse(JSON.stringify(ran[i].rows)),
  }));

describe("#153: the company overrides through the gateway answer their Express recording, byte for byte", () => {
  it.runIf(RECORD)("RECORDING at the pinned ref: the legacy app answers, and the gateway's fall-through answered the same bytes", () => {
    for (let i = 0; i < SCENARIOS.length; i++) {
      expect(gatewayAnswers[i].answers.map(comparable), SCENARIOS[i].name).toEqual(legacyAnswers[i].answers.map(comparable));
      expect(gatewayAnswers[i].rows, SCENARIOS[i].name).toEqual(legacyAnswers[i].rows);
    }
    fs.mkdirSync(path.dirname(RECORDING), { recursive: true });
    fs.writeFileSync(
      RECORDING,
      JSON.stringify(
        {
          $comment:
            "Written by overrides-handover.test.ts with P2_RECORD_OVERRIDES=1 at the pinned ref (the last commit with the /global/selling routes on Express). Raw answers of the legacy app served directly; Date masked; bodies base64. `postgresSpellingAtPin` is the twin scenarios - the same requests with the Company's overrides in the PostgreSQL client's spelling - as Express answered them at the pin: the defect #153 fixes, kept as its measurement.",
          scenarios: recordOf(SCENARIOS, legacyAnswers),
          postgresSpellingAtPin: recordOf(TWINS, legacyTwins),
        },
        null,
        2,
      ) + "\n",
    );
  });

  it.skipIf(RECORD)("every scenario: the gateway's raw answers and the rows they left equal the recording", () => {
    const recording = JSON.parse(fs.readFileSync(RECORDING, "utf8")) as { scenarios: Recorded[] };
    expect(recording.scenarios.map((r) => r.name)).toEqual(SCENARIOS.map((s) => s.name));
    for (let i = 0; i < SCENARIOS.length; i++) {
      const rec = recording.scenarios[i];
      const got = gatewayAnswers[i].answers.map(comparable);
      expect(got.length, rec.name).toBe(rec.answers.length);
      for (let n = 0; n < got.length; n++) {
        expect({ name: rec.name, n, status: got[n].status, headers: got[n].headers, body: Buffer.from(got[n].body, "base64").toString("utf8") }).toEqual({
          name: rec.name,
          n,
          status: rec.answers[n].status,
          headers: rec.answers[n].headers,
          body: Buffer.from(rec.answers[n].body, "base64").toString("utf8"),
        });
        expect(got[n], rec.name).toEqual(rec.answers[n]);
      }
      expect(JSON.parse(JSON.stringify(gatewayAnswers[i].rows)), rec.name).toEqual(rec.rows);
    }
  });

  it("the scenarios answer what they are named for (so a recording of the wrong thing cannot pass)", () => {
    // THE BILL: pinned 100 (the plan says 120 today); 4 Buildings on an allowance of 2 + 1 granted, so 1 over at the
    // pinned 20; 120 less 10 per cent is 108, less 12.50 is 95.50. The revoked 40, the future 50 per cent and the
    // ended grant of 3 count for nothing.
    const bill = body("billing 200: the pinned version, one building over the granted allowance, ten per cent then 12.50 off");
    expect(bill.data).toMatchObject({
      companyId: C,
      plan: { id: PLAN, name: "Growth", version: 1, retired: false },
      pinned: { monthlyPrice: 100, pricePerExtraBuilding: 20, maxBuildings: 2 },
      listPrice: { monthlyPrice: 120, maxBuildings: 2 },
      buildingsUsed: 4,
      buildingAllowance: 3,
      extraBuildingsGranted: 1,
      buildingsOverAllowance: 1,
      extraBuildingCharge: 20,
      discountAmount: 12.5,
      discountPercent: 10,
      effectiveMonthly: 95.5,
      unlimitedBuildings: false,
    });
    expect(bill.data.overrides.map((o: Row) => o.kind)).toEqual(["discount_amount", "discount_percent", "extra_buildings"]);

    const list = body("overrides 200: the live and not-yet-started rows, newest first, each with its granter, and the bill");
    expect(list.data.overrides.map((o: Row) => o.id).sort()).toEqual([O.amount, O.percent, O.grant, O.future, O.ended].sort());
    expect(list.data.overrides.find((o: Row) => o.id === O.amount).grantedBy).toEqual({ id: users.global.id, name: "Gacal" });
    expect(list.data.overrides.find((o: Row) => o.id === O.ended).grantedBy).toBeNull();
    expect(list.data.billing.effectiveMonthly).toBe(95.5);
    expect(body("overrides 200 ?includeRevoked=true: the revoked row too").data.overrides).toHaveLength(6);
    expect(body("billing 404 COMPANY_NOT_FOUND: a deleted Company")).toEqual({ success: false, error: "Company not found", code: "COMPANY_NOT_FOUND" });
    expect(body("billing 200 a Company with no plan: nothing pinned, nothing charged").data).toMatchObject({ plan: null, pinned: null, effectiveMonthly: 0, buildingsUsed: 0 });

    // GRANTS, each read back: the discount reaches the bill.
    const g15 = "grant 201 discount_amount 15, allowed Origin; the bill falls by 15";
    expect(status(g15)).toBe(201);
    expect(body(g15).data).toMatchObject({ companyId: C, kind: "discount_amount", amount: 15, percent: null, buildings: null, reason: "loyalty", createdById: users.global.id, revokedAt: null });
    expect(body(g15, 1).data).toMatchObject({ discountAmount: 27.5, effectiveMonthly: 80.5 });
    expect(added(g15)).toHaveLength(1);
    expect(rows(g15).auditLogs).toHaveLength(1);
    expect(rows(g15).auditLogs[0]).toMatchObject({ action: "CREATE", entityType: "COMPANY_OVERRIDE", companyId: C, description: "Granted discount amount to the company", userId: users.global.id });
    const g12 = "grant 201 discount_percent '12.5' (coerced), dated; the bill takes 22.5 per cent";
    expect(body(g12).data).toMatchObject({ kind: "discount_percent", percent: 12.5, amount: null });
    // 120 less 22.5 per cent is 93, less 12.50 is 80.50.
    expect(body(g12, 1).data).toMatchObject({ discountPercent: 22.5, effectiveMonthly: 80.5 });
    const g2 = "grant 201 extra_buildings 2; nothing over the allowance, no extra charge";
    expect(body(g2, 1).data).toMatchObject({ extraBuildingsGranted: 3, buildingAllowance: 5, buildingsOverAllowance: 0, extraBuildingCharge: 0, effectiveMonthly: 77.5 });
    expect(body("grant 201 starting next year: on the list, not on the bill", 1).data.effectiveMonthly).toBe(95.5);
    const half = "grant 201 a sub-cent amount is stored as given (0.005)";
    expect(added(half)[0]).toMatchObject({ amount: 0.005 });
    expect(body(half, 1).data).toMatchObject({ discountAmount: 12.51, effectiveMonthly: 95.5 });
    expect(body("grant 201 a discount larger than the bill: the bill stops at zero", 1).data.effectiveMonthly).toBe(0);
    const free = "grant 201 a percent of 100 with an amount sent too: only the percent is kept";
    expect(added(free)[0]).toMatchObject({ kind: "discount_percent", percent: 100, amount: null, buildings: null });
    expect(body(free, 1).data.effectiveMonthly).toBe(0);
    expect(body("grant 201 a form-encoded body (the urlencoded parser coerces the amount)").data).toMatchObject({ amount: 9.99, reason: "from a form" });
    expect(rows("grant 201 behind a proxy: the audit row's ip is the socket's, X-Forwarded-For is not read").auditLogs[0]).toMatchObject({ ipAddress: "127.0.0.1" });

    for (const [name, field] of [
      ["grant 400 zod: an unknown kind", "kind"],
      ["grant 400 zod: the reason missing", "reason"],
      ["grant 400 zod: a blank reason", "reason"],
      ["grant 400 zod: a money discount with no amount", "amount"],
      ["grant 400 zod: a percent over 100", "percent"],
      ["grant 400 zod: a negative grant of buildings", "buildings"],
      ["grant 400 zod: half a building", "buildings"],
      ["grant 400 zod: a start that is not a datetime", "startsOn"],
    ] as const) {
      expect(status(name), name).toBe(400);
      expect(Object.keys(body(name).error), name).toContain(field);
      expect(added(name), name).toHaveLength(0);
    }
    expect(status("grant 400 zod: a JSON array body")).toBe(400);
    expect(status("grant 400 zod: no body at all")).toBe(400);
    expect(body("grant 400 BAD_VALUE: a discount of nothing")).toEqual({ success: false, error: "A discount must be more than nothing", code: "BAD_VALUE" });
    expect(body("grant 400 BAD_VALUE: zero extra buildings")).toEqual({ success: false, error: "Zero extra buildings is not an override", code: "BAD_VALUE" });
    expect(body("grant 400 BAD_DATES: an end before the start")).toEqual({ success: false, error: "An override cannot end before it starts", code: "BAD_DATES" });
    expect(body("grant 404 COMPANY_NOT_FOUND: a deleted Company").code).toBe("COMPANY_NOT_FOUND");
    const noAudit = "grant 500 the audit write fails after the row: the row stays";
    expect(body(noAudit)).toEqual({ success: false, error: "Failed to grant the override" });
    expect(added(noAudit)).toHaveLength(1);
    expect(rows(noAudit).auditLogs).toHaveLength(0);
    expect(added("grant 500 the row's write fails: nothing written")).toHaveLength(0);
    expect(status("grant 500, malformed JSON answered by the legacy error middleware")).toBe(500);

    // REVOKES, each read back.
    const r1 = "revoke 200 the 12.50 discount, allowed Origin; the bill rises by it";
    expect(body(r1).data).toMatchObject({ id: O.amount, kind: "discount_amount", revokedReason: "ended early", revokedById: users.global.id });
    expect(body(r1, 1).data).toMatchObject({ discountAmount: 0, effectiveMonthly: 108 });
    expect(rows(r1).auditLogs[0]).toMatchObject({ action: "UPDATE", entityType: "COMPANY_OVERRIDE", description: "Revoked discount amount" });
    const r2 = "revoke 200 the extra-buildings grant; the building over is charged again";
    // 4 Buildings on 2: 2 over at 20 = 40; 140 less 10 per cent is 126, less 12.50 is 113.50.
    expect(body(r2, 1).data).toMatchObject({ extraBuildingsGranted: 0, buildingsOverAllowance: 2, extraBuildingCharge: 40, effectiveMonthly: 113.5 });
    expect(body("revoke 200 a grant not yet started", 1).data.effectiveMonthly).toBe(95.5);
    expect(body("revoke 409 ALREADY_REVOKED")).toEqual({ success: false, error: "That override was already revoked", code: "ALREADY_REVOKED" });
    expect(body("revoke 404 OVERRIDE_NOT_FOUND")).toEqual({ success: false, error: "Override not found", code: "OVERRIDE_NOT_FOUND" });
    expect(Object.keys(body("revoke 400 zod: no reason").error)).toEqual(["reason"]);
    const revNoAudit = "revoke 500 the audit write fails after the update: the row stays revoked";
    expect(body(revNoAudit)).toEqual({ success: false, error: "Failed to revoke the override" });
    expect(rows(revNoAudit).overrides.find((o) => o.id === O.percent)).toMatchObject({ revokedReason: "no audit" });

    expect(status("401 no token and an invalid body: the guard first")).toBe(401);
    expect(body("401 expired token").code).toBe("TOKEN_EXPIRED");
    expect(body("403 role ADMIN on the global mount").code).toBe("INSUFFICIENT_PERMISSIONS");
    expect(status("403 role TENANT on the global mount")).toBe(403);
    expect(status("403 role ADMIN reading the bill")).toBe(403);
    expect(status("trailing slash and upper case reach the same route")).toBe(201);
    expect(status("revoke: trailing slash and upper case")).toBe(200);
    expect(status("preflight OPTIONS, allowed Origin")).toBe(204);
    expect(status("HEAD on the bill answers as a GET without a body")).toBe(200);
    expect(answerOf("HEAD on the bill answers as a GET without a body").body.length).toBe(0);
    expect(status("neighbour: PUT on the overrides answers the legacy 404 (granted and revoked, never edited)")).toBe(404);
    expect(status("neighbour still on Express: GET /global/plans")).toBe(200);
  });
});

describe("#153: an override in the PostgreSQL client's spelling is read as MongoDB's", () => {
  it.skipIf(RECORD)("each twin - the Company's overrides spelt DISCOUNT_AMOUNT, DISCOUNT_PERCENT, EXTRA_BUILDINGS - answers what its MongoDB-spelled scenario recorded", () => {
    const recording = JSON.parse(fs.readFileSync(RECORDING, "utf8")) as { scenarios: Recorded[]; postgresSpellingAtPin: Recorded[] };
    for (let t = 0; t < TWINS.length; t++) {
      const rec = recording.scenarios[at(TWINS[t].name)];
      const got = gatewayTwins[t].answers.map(comparable);
      for (let n = 0; n < got.length; n++) {
        expect({ name: rec.name, n, status: got[n].status, body: Buffer.from(got[n].body, "base64").toString("utf8") }).toEqual({
          name: rec.name,
          n,
          status: rec.answers[n].status,
          body: Buffer.from(rec.answers[n].body, "base64").toString("utf8"),
        });
        expect(withoutCounters(got[n]), rec.name).toEqual(withoutCounters(rec.answers[n]));
      }
    }
  });

  it.skipIf(RECORD)("THE DEFECT, as recorded at the pin: with the PostgreSQL spelling Express ignored every discount and grant", () => {
    const recording = JSON.parse(fs.readFileSync(RECORDING, "utf8")) as { postgresSpellingAtPin: Recorded[] };
    const pinBill = JSON.parse(Buffer.from(recording.postgresSpellingAtPin[0].answers[0].body, "base64").toString("utf8"));
    // 4 Buildings on 2 (the grant ignored): 2 over at 20, 140, and no discount at all - against 95.50.
    expect(pinBill.data).toMatchObject({ extraBuildingsGranted: 0, discountAmount: 0, discountPercent: 0, effectiveMonthly: 140 });
  });
});

describe("#153: the routes left Express - nothing is live twice", () => {
  it.skipIf(RECORD)("the legacy app alone answers its 404 to each; the gateway's router holds the Nest routes", () => {
    for (const name of [
      "billing 200: the pinned version, one building over the granted allowance, ten per cent then 12.50 off",
      "overrides 200: the live and not-yet-started rows, newest first, each with its granter, and the bill",
      "grant 201 extra_buildings 2; nothing over the allowance, no extra charge",
      "revoke 200 an ended grant",
    ]) {
      expect(legacyAnswers[at(name)].answers[0].status, name).toBe(404);
      expect(JSON.parse(legacyAnswers[at(name)].answers[0].body.toString("utf8")).error, name).toBe("Route not found");
    }
    const stack = (arms.gateway.getHttpAdapter().getInstance() as { router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> } }).router.stack;
    const routes = stack.filter((l) => l.route).map((l) => `${Object.keys(l.route!.methods).join(",")} ${l.route!.path}`);
    expect(routes).toEqual(
      expect.arrayContaining([
        "get /api/v1/global/selling/:companyId/overrides",
        "post /api/v1/global/selling/:companyId/overrides",
        "get /api/v1/global/selling/:companyId/billing",
        "post /api/v1/global/selling/overrides/:overrideId/revoke",
      ]),
    );
  });
});

describe("#153: the rate limiter counts Nest-routed and legacy requests in one window", () => {
  it("after the scenarios, ported-route requests meet the 429 at the request number the recording met it", async () => {
    let n = SCENARIOS.reduce((k, s) => k + s.requests.length, 0) + TWINS.reduce((k, s) => k + s.requests.length, 0);
    let last: RawAnswer | null = null;
    for (;;) {
      n++;
      fresh();
      last = await send(arms.after, request({ actor: "global", method: "GET", path: BILL }));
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
