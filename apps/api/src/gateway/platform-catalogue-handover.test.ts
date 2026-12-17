import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "fs";
import net from "net";
import path from "path";
import jwt from "jsonwebtoken";

/**
 * ISSUE #204 (P3 M25, platform billing A - the catalogue): THE PLANS AND PROMO CODES ANSWER EXACTLY WHAT EXPRESS
 * ANSWERED - RAW BYTES - AND LEAVE THE ROWS EXPRESS LEFT. The global mount's /plans and /promo-codes routers
 * (src/routes/global/plansRoutes.ts and promoCodesRoutes.ts at the pin) served sixteen routes - ten plan writes, four
 * promo writes and their six reads - behind the mount's chain: authenticate, then authorize(GLOBAL_ADMIN). They move
 * to NestJS. The shape of overrides-handover.test.ts (#153).
 *
 * The reference is a RECORDING (ADR-057): `__recordings__/platform-catalogue.json` was written by THIS file at the
 * pinned ref, from the legacy app served directly, after checking that the gateway's fall-through answered the same
 * bytes:
 *
 *   P2_RECORD_PLATFORM_CATALOGUE=1 npx vitest run src/gateway/platform-catalogue-handover.test.ts
 *
 * Without the variable the gateway's answer to every scenario must equal its recording: status, status message, every
 * raw header in wire order (only `Date` masked), the body byte for byte, and the rows the requests left - the plans,
 * their versions and feature values (MONEY: every price as given), the feature definitions, the promo codes (their
 * discounts), the memberships and the audit rows.
 *
 * THIS FILE HOLDS WHAT THE WRITE COMPARATOR CANNOT SEND (bindings.ts, platformCatalogueBindings): a feature definition
 * named by its key (PUT and DELETE /plans/features/:key), a row id in a body (the membership's planVersionId, a promo
 * code's Company list and the preview's Company), and a plan with no version (RECORD_VERSION_ONE_FIRST); and the six
 * reads.
 *
 * Every scenario starts from a freshly seeded in-memory database (src/test-support/fake-prisma.ts) and runs in a fixed
 * order on ONE app instance per arm, so the rate limiter's counts are the same at each step on the recording and on
 * the replay. A real JWT is minted per actor, so the REAL authenticate runs.
 */
const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "catalogue-handover-test-secret-32-chars-long";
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

const RECORDING = path.join(__dirname, "__recordings__", "platform-catalogue.json");
const RECORD = process.env.P2_RECORD_PLATFORM_CATALOGUE === "1";

const C = "665f0000000000000000c001";
const C2 = "665f0000000000000000c002";
const PLAN = { growth: "665f00000000000000000e01", retired: "665f00000000000000000e02", bare: "665f00000000000000000e03", other: "665f00000000000000000e04" };
const V = { growth1: "665f00000000000000000e11", growth2: "665f00000000000000000e12", retired1: "665f00000000000000000e13", other1: "665f00000000000000000e14" };
const M1 = "665f00000000000000000e21";
const FD = { support: "665f00000000000000000d01", units: "665f00000000000000000d02", gone: "665f00000000000000000d03" };
const PROMO = { all: "665f00000000000000000f01", list: "665f00000000000000000f02", used: "665f00000000000000000f03" };
const PAY = "665f00000000000000000f11";
const UNKNOWN = "665f00000000000000000fff";
const ORIGIN = "http://localhost:3000";
const users = {
  global: { id: "665f0000000000000000a009", email: "global@x.test", name: "Gacal", role: "GLOBAL_ADMIN", companyId: null },
  admin: { id: "665f0000000000000000a001", email: "admin@x.test", name: "Ayan", role: "ADMIN", companyId: C },
};
type Actor = keyof typeof users;

function fresh() {
  h.db = new FakePrisma({ schema: true });
  const plan = (id: string, name: string, monthlyPrice: number, extra: Record<string, unknown> = {}) =>
    h.db.seed("subscriptionPlan", { id, name, monthlyPrice, setupPrice: 50, pricePerExtraBuilding: 20, maxBuildings: 2, maxUnits: -1, maxStaffUsers: 5, currentVersion: 1, isActive: true, isDeleted: false, retiredAt: null, sortOrder: 1, createdAt: new Date("2026-11-01T08:00:00.000Z"), updatedAt: new Date("2026-11-01T08:00:00.000Z"), ...extra });
  plan(PLAN.growth, "Growth", 120, { currentVersion: 2, sortOrder: 1 });
  plan(PLAN.retired, "Legacy", 80, { isActive: false, retiredAt: new Date("2026-11-10T00:00:00.000Z"), sortOrder: 2 });
  // A plan from before versions existed: no version row at all (seedPlans skips plans that already exist).
  plan(PLAN.bare, "Founders", 60, { sortOrder: 3 });
  plan(PLAN.other, "Other", 200, { sortOrder: 4 });
  const version = (id: string, planId: string, version: number, monthlyPrice: number) =>
    h.db.seed("subscriptionPlanVersion", { id, planId, version, monthlyPrice, setupPrice: 50, pricePerExtraBuilding: 20, maxBuildings: 2, maxStaffUsers: 5, effectiveFrom: new Date("2026-11-01T00:00:00.000Z"), reason: "seeded", createdById: null, createdAt: new Date("2026-11-01T08:00:00.000Z") });
  version(V.growth1, PLAN.growth, 1, 100);
  version(V.growth2, PLAN.growth, 2, 120);
  version(V.retired1, PLAN.retired, 1, 80);
  version(V.other1, PLAN.other, 1, 200);
  h.db.seed("subscriptionFeatureDefinition", { id: FD.support, featureKey: "support", label: "Support", sortOrder: 1, isDeleted: false, createdAt: new Date("2026-11-01T08:00:00.000Z"), updatedAt: new Date("2026-11-01T08:00:00.000Z") });
  h.db.seed("subscriptionFeatureDefinition", { id: FD.units, featureKey: "units", label: "Units", sortOrder: 2, isDeleted: false, createdAt: new Date("2026-11-01T08:00:00.000Z"), updatedAt: new Date("2026-11-01T08:00:00.000Z") });
  h.db.seed("subscriptionFeatureDefinition", { id: FD.gone, featureKey: "fax", label: "Fax", sortOrder: 3, isDeleted: true, createdAt: new Date("2026-11-01T08:00:00.000Z"), updatedAt: new Date("2026-11-01T08:00:00.000Z") });
  for (const [i, [planId, featureKey, value]] of ([[PLAN.growth, "support", "Email"], [PLAN.growth, "units", "Unlimited"], [PLAN.other, "support", "Phone"]] as const).entries())
    h.db.seed("subscriptionPlanFeature", { id: `665f00000000000000000d1${i}`, planId, featureKey, valueType: featureKey === "units" ? "UNLIMITED" : "TEXT", value, createdAt: new Date("2026-11-01T08:00:00.000Z"), updatedAt: new Date("2026-11-01T08:00:00.000Z") });
  h.db.seed("company", { id: C, name: "Hamar Homes", country: "Somalia", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false, currentPlanId: PLAN.growth, currentMembershipId: M1 });
  h.db.seed("company", { id: C2, name: "Jubba Homes", country: "Somalia", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  h.db.seed("companyMembership", { id: M1, companyId: C, planId: PLAN.growth, planVersionId: V.growth1, startDate: new Date("2026-07-01T00:00:00.000Z"), endDate: new Date("2027-07-01T00:00:00.000Z"), status: "ACTIVE", createdAt: new Date("2026-07-01T08:00:00.000Z"), updatedAt: new Date("2026-07-01T08:00:00.000Z") });
  for (const u of Object.values(users)) h.db.seed("user", { ...u, password: "x", isDeleted: false, isActive: true });
  const promo = (id: string, code: string, extra: Record<string, unknown>) =>
    h.db.seed("promoCode", { id, code, discountType: "FIXED", discountValue: 10, scope: "ALL", companyIds: [], maxRedemptions: null, expiresAt: null, isActive: true, isDeleted: false, createdAt: new Date("2026-11-02T08:00:00.000Z"), updatedAt: new Date("2026-11-02T08:00:00.000Z"), ...extra });
  promo(PROMO.all, "WELCOME", {});
  promo(PROMO.list, "HAMAR15", { discountType: "PERCENTAGE", discountValue: 15, scope: "COMPANY_LIST", companyIds: [C] });
  promo(PROMO.used, "ONCE", { maxRedemptions: 1 });
  h.db.seed("platformPayment", { id: PAY, companyId: C2, membershipId: null, type: "SUBSCRIPTION", amount: 90, status: "PAID", method: "MANUAL", promoCodeId: PROMO.used, createdAt: new Date("2026-11-20T08:00:00.000Z"), updatedAt: new Date("2026-11-20T08:00:00.000Z") });
  h.db.seed("promoCodeUsage", { id: "665f00000000000000000f21", promoCodeId: PROMO.used, companyId: C2, paymentId: PAY, discountApplied: 10, usedAt: new Date("2026-11-20T08:00:00.000Z") });
}

const SECRET = () => process.env.JWT_SECRET_KEY as string;
function token(actor: Actor, kind: "valid" | "expired" | "bad-signature" = "valid"): string {
  const u = users[actor];
  const payload = { id: u.id, email: u.email, role: u.role, companyId: u.companyId ?? undefined };
  if (kind === "expired") return jwt.sign({ ...payload, exp: Math.floor(Date.now() / 1000) - 60 }, SECRET());
  return jwt.sign(payload, kind === "bad-signature" ? "another-secret-entirely-not-the-arms" : SECRET(), { expiresIn: "1h" });
}

type Req = { actor?: Actor | null; token?: "valid" | "expired" | "bad-signature"; method?: string; path: string; headers?: Record<string, string>; json?: unknown; raw?: string; contentType?: string };
type Scenario = { name: string; requests: Req[]; faultOn?: string };

const P = "/api/v1/global/plans";
const Q = "/api/v1/global/promo-codes";
const g = (method: string, p: string, json?: unknown, extra: Partial<Req> = {}): Req => ({ actor: "global", method, path: p, json, ...extra });

/** In order. Do not reorder: the rate limiter's headers count every request before each one. */
const SCENARIOS: Scenario[] = [
  // ---- the reads ----
  { name: "plans 200: every live plan with its features and versions, and how many Companies are on each", requests: [g("GET", P, undefined, { headers: { origin: ORIGIN } })] },
  { name: "for-sale 200: neither retired nor switched off", requests: [g("GET", `${P}/for-sale`)] },
  { name: "features 200: the live definitions in order", requests: [g("GET", `${P}/features`)] },
  { name: "plan 200: Growth with its two versions, newest first", requests: [g("GET", `${P}/${PLAN.growth}`)] },
  { name: "plan 404 PLAN_NOT_FOUND", requests: [g("GET", `${P}/${UNKNOWN}`)] },
  { name: "promo codes 200: the live codes, newest first, each with its counts", requests: [g("GET", Q)] },
  { name: "promo usages 200: who used ONCE, with the payment", requests: [g("GET", `${Q}/${PROMO.used}/usages`)] },
  { name: "promo usages 200: nobody used WELCOME", requests: [g("GET", `${Q}/${PROMO.all}/usages`)] },

  // ---- feature definitions BY KEY (not sendable by the write comparator) ----
  { name: "feature PUT 200: support relabelled, its order kept; read back", requests: [g("PUT", `${P}/features/support`, { label: "  Customer support " }), g("GET", `${P}/features`)] },
  { name: "feature PUT 200: a new key is created at the next order", requests: [g("PUT", `${P}/features/api_access`, { label: "API access" }), g("GET", `${P}/features`)] },
  { name: "feature PUT 200: no label - the key is the label", requests: [g("PUT", `${P}/features/reports`, {})] },
  { name: "feature PUT 200: a deleted key is revived", requests: [g("PUT", `${P}/features/fax`, { label: "Fax again", sortOrder: 9 }), g("GET", `${P}/features`)] },
  { name: "feature PUT 400 zod: a label that is not a string", requests: [g("PUT", `${P}/features/support`, { label: 5 })] },
  { name: "feature DELETE 200: support goes, and every plan's value for it", requests: [g("DELETE", `${P}/features/support`), g("GET", `${P}/${PLAN.growth}`)] },
  { name: "feature DELETE 404: a key no live definition has", requests: [g("DELETE", `${P}/features/fax`)] },
  { name: "feature DELETE 404: a key nobody wrote", requests: [g("DELETE", `${P}/features/nothing_here`)] },

  // ---- the membership's version (a row id in the body) ----
  { name: "membership version 200: Hamar Homes moved onto Growth version 2, with a reason and an audit row", requests: [g("PUT", `${P}/memberships/${M1}/version`, { planVersionId: V.growth2, reason: "  agreed new price  " })] },
  { name: "membership version 400 NOT_THIS_PLANS_VERSION: a version of another plan", requests: [g("PUT", `${P}/memberships/${M1}/version`, { planVersionId: V.other1, reason: "wrong plan" })] },
  { name: "membership version 404 VERSION_NOT_FOUND", requests: [g("PUT", `${P}/memberships/${M1}/version`, { planVersionId: UNKNOWN, reason: "x" })] },
  { name: "membership version 404: no membership", requests: [g("PUT", `${P}/memberships/${UNKNOWN}/version`, { planVersionId: V.growth2, reason: "x" })] },
  { name: "membership version 400 zod: no reason", requests: [g("PUT", `${P}/memberships/${M1}/version`, { planVersionId: V.growth2 })] },
  { name: "membership version 500: the audit write fails after the move - the move stays", faultOn: "auditLog", requests: [g("PUT", `${P}/memberships/${M1}/version`, { planVersionId: V.growth2, reason: "no audit" })] },

  // ---- a plan with no version (RECORD_VERSION_ONE_FIRST) ----
  { name: "pricing 409 RECORD_VERSION_ONE_FIRST: a version-less plan priced at anything but its own prices", requests: [g("PUT", `${P}/${PLAN.bare}/pricing`, { monthlyPrice: 65, setupPrice: 50, pricePerExtraBuilding: 20, maxBuildings: 2, maxStaffUsers: 5, reason: "rise" })] },
  { name: "pricing 200: the version-less plan records its version 1 at its own prices", requests: [g("PUT", `${P}/${PLAN.bare}/pricing`, { monthlyPrice: 60, setupPrice: 50, pricePerExtraBuilding: 20, maxBuildings: 2, maxStaffUsers: 5, reason: "write down what it costs" }), g("GET", `${P}/${PLAN.bare}`)] },
  { name: "pricing 200: Growth's version 3; Hamar Homes stays on version 1", requests: [g("PUT", `${P}/${PLAN.growth}/pricing`, { monthlyPrice: 130, setupPrice: 50, pricePerExtraBuilding: 20, maxBuildings: 2, maxStaffUsers: 5, effectiveFrom: "2027-01-01T00:00:00.000Z", reason: "2027 price" }), g("GET", `${P}/${PLAN.growth}`)] },
  { name: "pricing 500: the audit write fails after the version - the version and the mirror stay", faultOn: "auditLog", requests: [g("PUT", `${P}/${PLAN.other}/pricing`, { monthlyPrice: 210, setupPrice: 50, pricePerExtraBuilding: 20, maxBuildings: 2, maxStaffUsers: 5, reason: "no audit" })] },
  { name: "plan create 201, with features; read back", requests: [g("POST", P, { name: "Scale", monthlyPrice: 300, setupPrice: 0, maxBuildings: 10, maxStaffUsers: -1, features: [{ featureKey: "units", valueType: "UNLIMITED", value: "Unlimited" }] }), g("GET", `${P}/for-sale`)] },
  { name: "plan PUT 200 then retire 200 then unretire 200", requests: [g("PUT", `${P}/${PLAN.other}`, { name: "Other Plus", sortOrder: 0 }), g("POST", `${P}/${PLAN.other}/retire`), g("POST", `${P}/${PLAN.other}/unretire`)] },
  { name: "plan features PUT 200: Other's matrix replaced", requests: [g("PUT", `${P}/${PLAN.other}/features`, { features: [{ featureKey: "units", valueType: "NUMBER", value: "40" }] })] },

  // ---- promo codes with a Company list and the preview against a real Company ----
  { name: "promo create 201: a COMPANY_LIST code naming Hamar Homes", requests: [g("POST", Q, { code: "jubba5", discountType: "FIXED", discountValue: 5, scope: "COMPANY_LIST", companyIds: [C2] })] },
  { name: "promo apply 200: HAMAR15 for Hamar Homes, 15 per cent of 120", requests: [g("POST", `${Q}/${PROMO.list}/apply`, { companyId: C, amount: 120 })] },
  { name: "promo apply 400 PROMO_SCOPE: HAMAR15 for Jubba Homes", requests: [g("POST", `${Q}/${PROMO.list}/apply`, { companyId: C2, amount: 120 })] },
  { name: "promo apply 400 PROMO_MAX_REDEEMED: ONCE is used up", requests: [g("POST", `${Q}/${PROMO.used}/apply`, { companyId: C, amount: 50 })] },
  { name: "promo PUT 200: WELCOME limited to Jubba Homes", requests: [g("PUT", `${Q}/${PROMO.all}`, { scope: "COMPANY_LIST", companyIds: [C2] }), g("POST", `${Q}/${PROMO.all}/apply`, { companyId: C2, amount: 40 })] },
  { name: "promo DELETE 200: WELCOME deleted, then its preview refused", requests: [g("DELETE", `${Q}/${PROMO.all}`), g("POST", `${Q}/${PROMO.all}/apply`, { companyId: C, amount: 40 })] },
  { name: "promo DELETE twice: the second answers 200 again and writes again", requests: [g("DELETE", `${Q}/${PROMO.list}`), g("DELETE", `${Q}/${PROMO.list}`)] },
  { name: "promo PUT 400: an id no code has (the client's own error)", requests: [g("PUT", `${Q}/${UNKNOWN}`, { discountValue: 3 })] },

  // ---- the global mount's chain ----
  { name: "401 no token on a plan write, allowed Origin", requests: [{ actor: null, method: "POST", path: P, json: { name: "x" }, headers: { origin: ORIGIN } }] },
  { name: "401 expired token on a promo read", requests: [{ actor: "global", token: "expired", method: "GET", path: Q }] },
  { name: "403 role ADMIN on the plans", requests: [{ actor: "admin", method: "GET", path: P }] },
  { name: "403 role ADMIN on a promo write", requests: [{ actor: "admin", method: "POST", path: Q, json: { code: "NOPE", discountType: "FIXED", discountValue: 1 } }] },
  { name: "a raw plan id that does not decode", requests: [g("PUT", `${P}/%E0`, { sortOrder: 1 })] },
  { name: "a raw feature key that does not decode", requests: [g("DELETE", `${P}/features/%E0`)] },
  { name: "a raw promo id that does not decode", requests: [g("POST", `${Q}/%E0/apply`, { companyId: C, amount: 1 })] },
  { name: "trailing slash and upper case reach the same route", requests: [g("POST", `/API/v1/Global/Plans/${PLAN.retired}/Unretire/`)] },
  { name: "preflight OPTIONS, allowed Origin", requests: [{ method: "OPTIONS", actor: null, path: `${Q}/${PROMO.all}`, headers: { origin: ORIGIN, "access-control-request-method": "PUT", "access-control-request-headers": "content-type,authorization" } }] },
  { name: "HEAD on the plans answers as a GET without a body", requests: [g("HEAD", P)] },
  { name: "neighbour: DELETE /plans/:id answers the legacy 404 (retired, never deleted)", requests: [g("DELETE", `${P}/${PLAN.retired}`)] },
  { name: "neighbour still on Express: GET /global/payments", requests: [g("GET", "/api/v1/global/payments")] },
];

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
const byId = { orderBy: { id: "asc" as const } };
const rowsOf = async () => {
  const db = h.db.asGlobalClient;
  return {
    plans: await db.subscriptionPlan.findMany(byId),
    versions: await db.subscriptionPlanVersion.findMany(byId),
    features: await db.subscriptionPlanFeature.findMany(byId),
    featureDefs: await db.subscriptionFeatureDefinition.findMany(byId),
    promoCodes: await db.promoCode.findMany(byId),
    memberships: await db.companyMembership.findMany(byId),
    auditLogs: await db.auditLog.findMany(byId),
  };
};

async function run(base: string, s: Scenario): Promise<Ran> {
  fresh();
  const answers: RawAnswer[] = [];
  for (const [i, r] of s.requests.entries()) {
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
const answerOf = (name: string, n = 0) => gatewayAnswers[at(name)].answers[n];
const status = (name: string, n = 0) => answerOf(name, n).status;
const body = (name: string, n = 0) => JSON.parse(answerOf(name, n).body.toString("utf8") || "null");
type Row = Record<string, unknown>;
type Rows = { plans: Row[]; versions: Row[]; features: Row[]; featureDefs: Row[]; promoCodes: Row[]; memberships: Row[]; auditLogs: Row[] };
const rows = (name: string) => gatewayAnswers[at(name)].rows as Rows;

const recordOf = (list: Scenario[], ran: Ran[]): Recorded[] =>
  list.map((s, i) => ({
    name: s.name,
    requests: s.requests.map((r) => ({ method: r.method ?? "POST", path: r.path })),
    answers: ran[i].answers.map(comparable),
    rows: JSON.parse(JSON.stringify(ran[i].rows)),
  }));

describe("#204: the plans and promo codes through the gateway answer their Express recording, byte for byte", () => {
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
            "Written by platform-catalogue-handover.test.ts with P2_RECORD_PLATFORM_CATALOGUE=1 at the pinned ref (the last commit with /global/plans and /global/promo-codes on Express). Raw answers of the legacy app served directly; Date masked; bodies base64.",
          scenarios: recordOf(SCENARIOS, legacyAnswers),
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
    const plans = body("plans 200: every live plan with its features and versions, and how many Companies are on each").data.plans as Row[];
    expect(plans.map((p) => p.name)).toEqual(["Growth", "Legacy", "Founders", "Other"]);
    expect(plans.find((p) => p.name === "Growth")).toMatchObject({ companiesOnPlan: 1, membershipsOnPlan: 1, retired: false });
    expect(body("for-sale 200: neither retired nor switched off").data.map((p: Row) => p.name)).toEqual(["Growth", "Founders", "Other"]);
    expect(body("features 200: the live definitions in order").data.map((f: Row) => f.featureKey)).toEqual(["support", "units"]);
    expect(body("plan 200: Growth with its two versions, newest first").data.versions.map((v: Row) => v.version)).toEqual([2, 1]);
    expect(status("plan 404 PLAN_NOT_FOUND")).toBe(404);
    expect(body("promo usages 200: who used ONCE, with the payment").data[0]).toMatchObject({ discountApplied: 10, company: { id: C2, name: "Jubba Homes" }, payment: { id: PAY, amount: 90 } });

    const relabel = "feature PUT 200: support relabelled, its order kept; read back";
    expect(body(relabel).data).toMatchObject({ featureKey: "support", label: "Customer support", sortOrder: 1 });
    expect(body("feature PUT 200: a new key is created at the next order").data).toMatchObject({ featureKey: "api_access", sortOrder: 3 });
    expect(body("feature PUT 200: no label - the key is the label").data).toMatchObject({ featureKey: "reports", label: "reports" });
    expect(rows("feature PUT 200: a deleted key is revived").featureDefs.find((f) => f.featureKey === "fax")).toMatchObject({ isDeleted: false, label: "Fax again", sortOrder: 9 });
    const del = "feature DELETE 200: support goes, and every plan's value for it";
    expect(status(del)).toBe(200);
    expect(rows(del).features.map((f) => f.featureKey)).toEqual(["units"]);
    expect(rows(del).featureDefs.find((f) => f.featureKey === "support")).toMatchObject({ isDeleted: true });
    expect(status("feature DELETE 404: a key no live definition has")).toBe(404);

    const move = "membership version 200: Hamar Homes moved onto Growth version 2, with a reason and an audit row";
    expect(status(move)).toBe(200);
    expect(rows(move).memberships[0]).toMatchObject({ planVersionId: V.growth2 });
    expect(rows(move).auditLogs[0]).toMatchObject({ action: "UPDATE", entityType: "COMPANY_MEMBERSHIP", entityId: M1, userId: users.global.id });
    expect(body("membership version 400 NOT_THIS_PLANS_VERSION: a version of another plan")).toMatchObject({ code: "NOT_THIS_PLANS_VERSION" });
    expect(rows("membership version 400 NOT_THIS_PLANS_VERSION: a version of another plan").memberships[0]).toMatchObject({ planVersionId: V.growth1 });
    expect(body("membership version 404 VERSION_NOT_FOUND")).toMatchObject({ code: "VERSION_NOT_FOUND" });
    const noAudit = "membership version 500: the audit write fails after the move - the move stays";
    expect(status(noAudit)).toBe(500);
    expect(rows(noAudit).memberships[0]).toMatchObject({ planVersionId: V.growth2 });
    expect(rows(noAudit).auditLogs).toHaveLength(0);

    expect(body("pricing 409 RECORD_VERSION_ONE_FIRST: a version-less plan priced at anything but its own prices")).toMatchObject({ code: "RECORD_VERSION_ONE_FIRST" });
    const v1 = "pricing 200: the version-less plan records its version 1 at its own prices";
    expect(rows(v1).versions.filter((v) => v.planId === PLAN.bare)).toMatchObject([{ version: 1, monthlyPrice: 60, reason: "write down what it costs" }]);
    const v3 = "pricing 200: Growth's version 3; Hamar Homes stays on version 1";
    expect(body(v3).data).toMatchObject({ version: { version: 3, monthlyPrice: 130 }, companiesStillOnOlderPricing: 1 });
    expect(body(v3, 1).data).toMatchObject({ monthlyPrice: 130, currentVersion: 3, companiesOnPlan: 1 });
    expect(rows(v3).memberships.find((m) => m.id === M1)).toMatchObject({ planVersionId: V.growth1 });

    expect(body("promo apply 200: HAMAR15 for Hamar Homes, 15 per cent of 120").data).toMatchObject({ code: "HAMAR15", discountApplied: 18, finalAmount: 102 });
    expect(body("promo apply 400 PROMO_SCOPE: HAMAR15 for Jubba Homes")).toMatchObject({ code: "PROMO_SCOPE" });
    expect(body("promo apply 400 PROMO_MAX_REDEEMED: ONCE is used up")).toMatchObject({ code: "PROMO_MAX_REDEEMED" });
    expect(rows("promo create 201: a COMPANY_LIST code naming Hamar Homes").promoCodes.find((p) => p.code === "JUBBA5")).toMatchObject({ scope: "COMPANY_LIST", companyIds: [C2] });
    expect(body("promo PUT 200: WELCOME limited to Jubba Homes", 1).data).toMatchObject({ discountApplied: 10, finalAmount: 30 });
    expect(body("promo DELETE 200: WELCOME deleted, then its preview refused", 1)).toMatchObject({ code: "PROMO_INVALID" });

    expect(status("401 no token on a plan write, allowed Origin")).toBe(401);
    expect(status("403 role ADMIN on the plans")).toBe(403);
    expect(status("neighbour: DELETE /plans/:id answers the legacy 404 (retired, never deleted)")).toBe(404);
  });
});
