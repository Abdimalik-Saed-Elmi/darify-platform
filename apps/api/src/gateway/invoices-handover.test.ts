import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "fs";
import net from "net";
import path from "path";
import jwt from "jsonwebtoken";

/**
 * ISSUE #222 (P3 M02): PM'S INVOICES - cancel, DELETE, send-reminder and the five reads of /financial/invoices, on the
 * admin and the manager mount - ANSWER EXACTLY WHAT EXPRESS ANSWERED, RAW BYTES, AND LEAVE THE SAME ROWS.
 *
 * The shape of hr-people-handover.test.ts (#214). The reference is a RECORDING (ADR-057): `__recordings__/invoices.json`
 * was written by THIS file at the pinned ref - the last commit with these registrations on Express - from the legacy
 * app served directly, after checking that the gateway's fall-through answered the same bytes:
 *
 *   P2_RECORD_INVOICES=1 npx vitest run src/gateway/invoices-handover.test.ts
 *
 * WHAT THIS FILE CARRIES THAT THE WRITE COMPARATOR CANNOT (docs/docs/findings/P3-M02-invoices):
 *   - a reminder's 2xx: the SMS provider is a FAKE (hormuud.client sendHormuudSms), so no message can leave;
 *   - the reads the comparator does not send: the bulk preview, the reminder context, an undecodable :param;
 *   - the neighbour that stayed on Express then (POST /financial/invoices; moved by ADR-060), the preflight and the rate limiter's window.
 * Money on real tables is src/business/pm/invoices/invoices.postgres.test.ts and the comparator, not this fake database.
 */
const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "invoices-handover-secret-32chars-xyzw";
  process.env.SMS_CREDENTIALS_KEY = "invoices-handover-sms-key";
  return { db: null as unknown as import("@/test-support/fake-prisma").FakePrisma, sms: [] as unknown[] };
});
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("@/services/sms/hormuud.client", async (importActual) => ({
  ...(await importActual<typeof import("@/services/sms/hormuud.client")>()),
  sendHormuudSms: async (input: { mobile: string; message: string }) => {
    h.sms.push({ mobile: input.mobile, message: input.message });
    return { ResponseCode: "200", Data: { MessageID: "fake-message" } };
  },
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

const RECORDING = path.join(__dirname, "__recordings__", "invoices.json");
const RECORD = process.env.P2_RECORD_INVOICES === "1";

const C = "665f0000000000000000c001";
const C_OFF = "665f0000000000000000c002";
const B = "665f0000000000000000b001"; // the manager's Building
const B2 = "665f0000000000000000b002"; // not his
const U = "665f0000000000000000e001";
const U2 = "665f0000000000000000e002";
const T = "665f0000000000000000f001";
const L = "665f00000000000000001001";
const L2 = "665f00000000000000001002";
const I_OPEN = "665f00000000000000002001"; // OVERDUE, no Payment, posted to the books
const I_PART = "665f00000000000000002002"; // PARTIALLY_PAID
const I_PAID = "665f00000000000000002003";
const I_GONE = "665f00000000000000002004"; // deleted
const I_OFF = "665f00000000000000002005"; // another Company's
const I_OTHER = "665f00000000000000002006"; // in B2
const ENTRY = "665f00000000000000003001";
const BAD = "%E0%A4%A"; // a :param that does not decode
const ORIGIN = "http://localhost:3000"; // on the legacy app's whitelist unconditionally
const users = {
  admin: { id: "665f0000000000000000a001", email: "admin@x.test", name: "Ayan", role: "ADMIN", companyId: C },
  manager: { id: "665f0000000000000000a004", email: "manager@x.test", name: "Hassan", role: "MANAGER", companyId: C },
  tenant: { id: "665f0000000000000000a008", email: "deeqa@x.test", name: "Deeqa", role: "TENANT", companyId: C },
};
type Actor = keyof typeof users;

type Seed = { pm?: "suspended"; sms?: boolean };
async function fresh(seed: Seed = {}) {
  h.db = new FakePrisma({ schema: true });
  h.sms.length = 0;
  const at = new Date("2026-11-02T00:00:00.000Z");
  const common = { createdAt: at, updatedAt: at, isDeleted: false };
  h.db.seed("company", { id: C, name: "Hamar Homes", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  h.db.seed("company", { id: C_OFF, name: "Another company", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  h.db.seed("entitlement", { companyId: C, capability: "pm", status: seed.pm ?? "active", source: "manual_override", startsOn: new Date("2026-01-01T00:00:00Z"), endsOn: null, trialEndsOn: null });
  for (const u of Object.values(users)) h.db.seed("user", { ...u, phone: null, password: "x", isDeleted: false, isActive: true, lastLogin: null, createdAt: new Date("2026-11-01T00:00:00.000Z") });
  h.db.seed("building", { id: B, companyId: C, name: "Hodan Towers", ...common });
  h.db.seed("building", { id: B2, companyId: C, name: "Bakara Plaza", ...common });
  h.db.seed("staffAssignment", { id: "665f00000000000000004001", companyId: C, userId: users.manager.id, buildingId: B, role: "MANAGER", isActive: true, createdAt: at, updatedAt: at });
  h.db.seed("unit", { id: U, companyId: C, buildingId: B, unitNumber: "101", floorNumber: 1, ...common });
  h.db.seed("unit", { id: U2, companyId: C, buildingId: B2, unitNumber: "G01", floorNumber: 0, ...common });
  h.db.seed("tenant", { id: T, companyId: C, displayName: "Deeqa Tenant", contactPhone: "+252615000001", contactEmail: "deeqa@x.test", ...common });
  for (const [id, unitId] of [[L, U], [L2, U2]]) h.db.seed("lease", { id, companyId: C, unitId, contractNumber: `LS-${id.slice(-1)}`, status: "ACTIVE", startDate: new Date("2026-08-01T00:00:00.000Z"), endDate: null, rentAmount: 350, paymentFrequency: "MONTHLY", billingPeriodMonths: 1, securityDeposit: 0, currency: "USD", ...common });
  const invoice = (id: string, n: number, extra: Record<string, unknown> = {}) =>
    h.db.seed("invoice", {
      id, companyId: C, invoiceNumber: `INV-26-00000${n}`, totalAmount: 350, rentAmount: 350, securityDepositAmount: null, includesSecurityDeposit: false, isUtilityOnly: false,
      waterAmount: null, electricityAmount: null, wasteAmount: null, paidAmount: 0, balance: 350, status: "OVERDUE", rentPeriod: "MONTHLY", dueDate: new Date("2026-11-05T09:00:00.000Z"),
      periodStartDate: new Date("2026-11-01T00:00:00.000Z"), periodEndDate: new Date("2026-11-30T00:00:00.000Z"), rentPeriods: null, invoiceDate: new Date(`2026-11-0${n}T09:00:00.000Z`),
      notes: null, allowWaafiPay: true, tenantId: T, unitId: U, leaseId: L, buildingId: B, ...common, ...extra,
    });
  invoice(I_OPEN, 1);
  invoice(I_PART, 2, { paidAmount: 100, balance: 250, status: "PARTIALLY_PAID" });
  invoice(I_PAID, 3, { paidAmount: 350, balance: 0, status: "PAID" });
  invoice(I_GONE, 4, { isDeleted: true });
  invoice(I_OFF, 5, { companyId: C_OFF });
  invoice(I_OTHER, 6, { unitId: U2, leaseId: L2, buildingId: B2 });
  h.db.seed("account", { id: "665f00000000000000005001", companyId: C, name: "Cash box", type: "CASH", balance: 450, isActive: true, ...common });
  h.db.seed("paymentMethod", { id: "665f00000000000000005002", companyId: C, name: "Cash", isActive: true, ...common });
  const payment = (id: string, invoiceId: string, amount: number) =>
    h.db.seed("financialPayment", { id, companyId: C, invoiceId, tenantId: T, unitId: U, leaseId: L, amount, allocatedRent: amount, receiptNumber: `RCP-${id.slice(-1)}`, paymentMonth: "2026-11", paidAt: new Date("2026-11-10T09:00:00.000Z"), status: "PAID", accountId: "665f00000000000000005001", paymentMethodId: "665f00000000000000005002", ...common });
  payment("665f00000000000000006001", I_PART, 100);
  payment("665f00000000000000006002", I_PAID, 350);
  h.db.seed("booksSettings", { id: "665f00000000000000007001", companyId: C, booksStartDate: new Date("2026-08-01T00:00:00.000Z"), createdAt: at, updatedAt: at });
  for (const [id, name, kind] of [["665f00000000000000007101", "Rent Receivable", "ASSET"], ["665f00000000000000007102", "Rent Income", "INCOME"]]) h.db.seed("ledgerAccount", { id, companyId: C, name, kind, uniqueKey: `test:${name}`, isBuiltIn: false, isActive: true, createdAt: at, updatedAt: at });
  h.db.seed("journalEntry", { id: ENTRY, companyId: C, date: new Date("2026-11-01T09:00:00.000Z"), sourceType: "INVOICE", sourceId: I_OPEN, postingKey: `${C}:INVOICE:${I_OPEN}`, memo: "Invoice INV-26-000001", totalAmount: 350, isManual: false, reversalOfId: null, reversedAt: null, createdAt: at, updatedAt: at });
  h.db.seed("journalLine", { id: "665f00000000000000007201", companyId: C, journalEntryId: ENTRY, ledgerAccountId: "665f00000000000000007101", debit: 350, credit: 0, position: 0, date: new Date("2026-11-01T09:00:00.000Z"), createdAt: at });
  h.db.seed("journalLine", { id: "665f00000000000000007202", companyId: C, journalEntryId: ENTRY, ledgerAccountId: "665f00000000000000007102", debit: 0, credit: 350, position: 1, date: new Date("2026-11-01T09:00:00.000Z"), createdAt: at });
  if (seed.sms) {
    const { encryptSmsSecret } = await import("@/utils/sms-credentials-crypto");
    h.db.seed("companySmsSettings", { id: "665f00000000000000008001", companyId: C, username: "fake", apiPasswordEncrypted: encryptSmsSecret("fake"), senderId: "HAMAR", createdAt: at, updatedAt: at });
  }
}

const SECRET = () => process.env.JWT_SECRET_KEY as string;
function token(actor: Actor): string {
  const u = users[actor];
  return jwt.sign({ id: u.id, email: u.email, role: u.role, companyId: u.companyId }, SECRET(), { expiresIn: "1h" });
}

const A = "/api/v1/admin/financial/invoices";
const M = "/api/v1/manager/financial/invoices";
const PREVIEW = "/bulk-generate/preview?periodStart=2026-12-01&periodEnd=2026-12-31";

type Scenario = { name: string; actor?: Actor | null; method: string; path: string; headers?: Record<string, string>; json?: unknown; seed?: Seed };

/** In order. Do not reorder: the rate limiter's headers count every request before each one. Keep the total under 100. */
const SCENARIOS: Scenario[] = [
  // ---- the reads, on both mounts
  ...([["admin", A], ["manager", M]] as const).flatMap(([actor, I]): Scenario[] => [
    { name: `${actor} list 200, allowed Origin`, actor, method: "GET", path: I, headers: { origin: ORIGIN } },
    { name: `${actor} list 200, searched and filtered`, actor, method: "GET", path: `${I}?search=inv-26&status=UNPAID&month=11&year=2026&limit=1&page=1` },
    { name: `${actor} list 400, a page that is no number`, actor, method: "GET", path: `${I}?page=x` },
    { name: `${actor} kpis 200`, actor, method: "GET", path: `${I}/kpis` },
    { name: `${actor} get 200, with its Payments`, actor, method: "GET", path: `${I}/${I_PART}` },
    { name: `${actor} get 404, a deleted Invoice`, actor, method: "GET", path: `${I}/${I_GONE}` },
    { name: `${actor} get, an Invoice of another Building`, actor, method: "GET", path: `${I}/${I_OTHER}` },
    { name: `${actor} bulk preview 200`, actor, method: "GET", path: `${I}${PREVIEW}` },
    { name: `${actor} bulk preview 400, no period`, actor, method: "GET", path: `${I}/bulk-generate/preview` },
    { name: `${actor} reminder context 200`, actor, method: "GET", path: `${I}/${I_OPEN}/reminder-context` },
    { name: `${actor} reminder context 404`, actor, method: "GET", path: `${I}/${I_OFF}/reminder-context` },
    // ---- cancel
    { name: `${actor} cancel 200`, actor, method: "POST", path: `${I}/${I_OPEN}/cancel`, json: { reason: " wrong tenant " } },
    { name: `${actor} cancel 400, no reason`, actor, method: "POST", path: `${I}/${I_OPEN}/cancel`, json: {} },
    { name: `${actor} cancel 400, it has Payments`, actor, method: "POST", path: `${I}/${I_PART}/cancel`, json: { reason: "x" } },
    { name: `${actor} cancel 404, another company's`, actor, method: "POST", path: `${I}/${I_OFF}/cancel`, json: { reason: "x" } },
    { name: `${actor} cancel, an undecodable id`, actor, method: "POST", path: `${I}/${BAD}/cancel`, json: { reason: "x" } },
    // ---- DELETE
    { name: `${actor} delete 409`, actor, method: "DELETE", path: `${I}/${I_OPEN}` },
    { name: `${actor} delete 404, a deleted Invoice`, actor, method: "DELETE", path: `${I}/${I_GONE}` },
    // ---- send-reminder
    { name: `${actor} remind 200 by SMS`, actor, method: "POST", path: `${I}/${I_OPEN}/send-reminder`, json: { channels: ["sms"], attachPdf: false }, seed: { sms: true } },
    { name: `${actor} remind 422, no channel configured`, actor, method: "POST", path: `${I}/${I_OPEN}/send-reminder`, json: { channels: ["sms", "whatsapp", "email"] } },
    { name: `${actor} remind 400, a paid Invoice`, actor, method: "POST", path: `${I}/${I_PAID}/send-reminder`, json: { channels: ["sms"] } },
    { name: `${actor} remind 400, no channel`, actor, method: "POST", path: `${I}/${I_OPEN}/send-reminder`, json: { channels: [] } },
    { name: `${actor} cancel 403, pm suspended`, actor, method: "POST", path: `${I}/${I_OPEN}/cancel`, json: { reason: "x" }, seed: { pm: "suspended" } },
    { name: `${actor} list 200, pm suspended (the gate is on writes)`, actor, method: "GET", path: I, seed: { pm: "suspended" } },
  ]),
  // ---- the manager's own refusals
  { name: "manager cancel 403, an Invoice of another Building", actor: "manager", method: "POST", path: `${M}/${I_OTHER}/cancel`, json: { reason: "x" } },
  { name: "manager delete 403, an Invoice of another Building", actor: "manager", method: "DELETE", path: `${M}/${I_OTHER}` },
  // ---- the edges and the neighbour that stays on Express
  { name: "preflight OPTIONS on the list, allowed Origin", actor: null, method: "OPTIONS", path: A, headers: { origin: ORIGIN, "access-control-request-method": "GET" } },
  { name: "cancel 401, no token", actor: null, method: "POST", path: `${A}/${I_OPEN}/cancel`, json: { reason: "x" } },
  { name: "cancel 403, a tenant", actor: "tenant", method: "POST", path: `${A}/${I_OPEN}/cancel`, json: { reason: "x" } },
  { name: "neighbour: POST /financial/invoices stays on Express (400)", actor: "admin", method: "POST", path: A, json: {} },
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

const MODELS = ["invoice", "financialPayment", "journalEntry", "journalLine", "invoiceReminder", "smsMessage", "outboundMessage", "account"] as const;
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
  await fresh(s.seed);
  const r = request(s);
  const answer = await send(base, r);
  return { request: { method: r.method, path: r.path }, answer, rows: { ...(await rowsOf()), sms: [...h.sms] } };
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

type Recorded = { name: string; request: { method: string; path: string }; answer: ReturnType<typeof comparable>; rows: unknown };

/** The scenarios whose route left Express: after the move the legacy app alone answers each its 404. */
const MOVED = (["admin", "manager"] as const).flatMap((m) => [`${m} list 200, allowed Origin`, `${m} kpis 200`, `${m} get 200, with its Payments`, `${m} bulk preview 200`, `${m} reminder context 200`, `${m} cancel 200`, `${m} delete 409`, `${m} remind 200 by SMS`]).concat(
  "neighbour: POST /financial/invoices stays on Express (400)", // left with pull request lane1/invoice-writes (ADR-060); the recording keeps its name
);

describe("#222: every moved invoice route through the gateway answers its Express recording, byte for byte", () => {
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
            "Written by invoices-handover.test.ts with P2_RECORD_INVOICES=1 at the pinned ref (the last commit with the eight invoice registrations per mount on Express). Raw answers of the legacy app served directly, the rows each scenario left and the messages the FAKE SMS provider was handed; Date masked; bodies base64.",
          scenarios: recorded,
        },
        null,
        2,
      ) + "\n",
    );
  });

  it.skipIf(RECORD)("every scenario: the gateway's raw answer and the rows it left equal the recording", () => {
    const recording = JSON.parse(fs.readFileSync(RECORDING, "utf8")) as { scenarios: Recorded[] };
    expect(recording.scenarios.map((r) => r.name)).toEqual(SCENARIOS.map((s) => s.name));
    for (let i = 0; i < SCENARIOS.length; i++) {
      const rec = recording.scenarios[i];
      const got = comparable(gatewayAnswers[i].answer);
      expect(gatewayAnswers[i].request, rec.name).toEqual(rec.request);
      expect({ name: rec.name, status: got.status, headers: got.headers, body: Buffer.from(got.body, "base64").toString("utf8") }).toEqual({
        name: rec.name,
        status: rec.answer.status,
        headers: rec.answer.headers,
        body: Buffer.from(rec.answer.body, "base64").toString("utf8"),
      });
      expect(got, rec.name).toEqual(rec.answer);
      expect(plain(gatewayAnswers[i].rows), rec.name).toEqual(rec.rows);
    }
  });

  it("the scenarios answer what they are named for (so a recording of the wrong thing cannot pass)", () => {
    for (const m of ["admin", "manager"] as const) {
      expect(body(`${m} list 200, allowed Origin`).data.map((i: { id: string }) => i.id)).toEqual(m === "admin" ? [I_OTHER, I_PAID, I_PART, I_OPEN] : [I_PAID, I_PART, I_OPEN]);
      expect(status(`${m} list 200, searched and filtered`)).toBe(200);
      expect(status(`${m} list 400, a page that is no number`)).toBe(400);
      expect(body(`${m} kpis 200`).data).toMatchObject({ total: m === "admin" ? 4 : 3, paid: 1, partiallyPaid: 1, amountOutstanding: m === "admin" ? 950 : 600 });
      expect(body(`${m} get 200, with its Payments`).data).toMatchObject({ id: I_PART, balance: 250, payments: [{ amount: 100 }] });
      expect(status(`${m} get 404, a deleted Invoice`)).toBe(404);
      expect(status(`${m} get, an Invoice of another Building`)).toBe(m === "admin" ? 200 : 403);
      expect(status(`${m} bulk preview 200`)).toBe(200);
      expect(status(`${m} bulk preview 400, no period`)).toBe(400);
      expect(body(`${m} reminder context 200`).data.invoice).toMatchObject({ id: I_OPEN });
      expect(status(`${m} reminder context 404`)).toBe(404);
      expect(status(`${m} cancel 200`)).toBe(200);
      expect(rowOf(`${m} cancel 200`, "invoice", I_OPEN)).toMatchObject({ status: "CANCELLED", balance: 0 });
      expect(rowOf(`${m} cancel 200`, "journalEntry", ENTRY)?.reversedAt).toBeTruthy();
      expect(rowsAfter(`${m} cancel 200`).journalEntry.filter((e) => e.reversalOfId === ENTRY)).toHaveLength(1);
      expect(body(`${m} cancel 400, no reason`)).toMatchObject({ code: "REASON_REQUIRED" });
      expect(status(`${m} cancel 400, it has Payments`)).toBe(400);
      expect(rowOf(`${m} cancel 400, it has Payments`, "invoice", I_PART)).toMatchObject({ status: "PARTIALLY_PAID", balance: 250 });
      expect(status(`${m} cancel 404, another company's`)).toBe(404);
      expect(body(`${m} delete 409`)).toMatchObject({ code: "INVOICE_DELETE_NOT_ALLOWED" });
      expect(rowOf(`${m} delete 409`, "invoice", I_OPEN)).toMatchObject({ isDeleted: false, status: "OVERDUE" });
      expect(status(`${m} delete 404, a deleted Invoice`)).toBe(404);
      expect(status(`${m} remind 200 by SMS`)).toBe(200);
      expect(gatewayAnswers[at(`${m} remind 200 by SMS`)].rows).toMatchObject({ sms: [{ message: expect.stringContaining("INV-26-000001") }] });
      expect(rowsAfter(`${m} remind 200 by SMS`).invoiceReminder).toHaveLength(1);
      expect(status(`${m} remind 422, no channel configured`)).toBe(422);
      expect(rowsAfter(`${m} remind 422, no channel configured`).invoiceReminder).toHaveLength(1);
      expect(status(`${m} remind 400, a paid Invoice`)).toBe(400);
      expect(status(`${m} remind 400, no channel`)).toBe(400);
      expect(body(`${m} cancel 403, pm suspended`)).toMatchObject({ code: "MODULE_DISABLED" });
      expect(status(`${m} list 200, pm suspended (the gate is on writes)`)).toBe(200);
    }
    expect(status("manager cancel 403, an Invoice of another Building")).toBe(403);
    expect(status("manager delete 403, an Invoice of another Building")).toBe(403);
    expect(status("preflight OPTIONS on the list, allowed Origin")).toBe(204);
    expect(status("cancel 401, no token")).toBe(401);
    expect(status("cancel 403, a tenant")).toBe(403);
    expect(status("neighbour: POST /financial/invoices stays on Express (400)")).toBe(400);
  });
});

describe("#222: the routes left Express - nothing is live twice", () => {
  it.skipIf(RECORD)("the legacy app alone answers its 404 to every moved route; the gateway's router holds the Nest routes", () => {
    for (const name of MOVED) {
      expect(legacyAnswers[at(name)].answer.status, name).toBe(404);
      expect(JSON.parse(legacyAnswers[at(name)].answer.body.toString("utf8")).error, name).toBe("Route not found");
    }
    const stack = (arms.gateway.getHttpAdapter().getInstance() as { router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> } }).router.stack;
    const routes = stack.filter((l) => l.route).map((l) => `${Object.keys(l.route!.methods).join(",")} ${l.route!.path}`);
    for (const I of [A, M]) {
      expect(routes).toEqual(expect.arrayContaining([`get ${I}`, `get ${I}/kpis`, `get ${I}/bulk-generate/preview`, `get ${I}/:invoiceId`, `delete ${I}/:invoiceId`, `get ${I}/:invoiceId/reminder-context`, `post ${I}/:invoiceId/send-reminder`, `post ${I}/:invoiceId/cancel`]));
      // The four writes #222 left on Express, and the three WaafiPay writes: taken by pull request lane1/invoice-writes (ADR-060).
      for (const r of [`post ${I}`, `put ${I}/:invoiceId`, `post ${I}/bulk-generate`, `post ${I}/auto-generate`, `post ${I}/:invoiceId/pay-waafi`, `post ${I}/:invoiceId/waafi-cancel/:referenceId`, `post ${I}/:invoiceId/waafi-settle/:referenceId`]) expect(routes).toContain(r);
      expect(routes).toContain(`get ${I}/:invoiceId/waafi-status/:referenceId`); // moved by pull request lane1/waafi-status (ADR-060)
    }
  });
});

describe("#222: the rate limiter counts Nest-routed and legacy requests in one window", () => {
  it("after the scenarios, list reads meet the 429 at the request number the recording met it", async () => {
    let n = requestsSent;
    let last: RawAnswer | null = null;
    for (;;) {
      n++;
      await fresh();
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
  });
});
