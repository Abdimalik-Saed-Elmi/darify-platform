import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "fs";
import net from "net";
import path from "path";
import jwt from "jsonwebtoken";

/**
 * ISSUE #221 (P2-18): COMPANY SETTINGS A - the e-mail, e-mail template, SMS and WhatsApp settings: fifteen writes and five
 * reads, all on the admin mount's /settings - ANSWER EXACTLY WHAT EXPRESS ANSWERED, AND LEAVE THE SAME ROWS.
 *
 * The shape of hr-people-handover.test.ts (#214). The reference is a RECORDING (ADR-057), written by THIS file at the
 * pinned ref - the last commit with these registrations on Express - from the legacy app served directly, after checking
 * that the gateway's fall-through answered the same:
 *
 *   P2_RECORD_SETTINGS_A=1 npx vitest run src/gateway/company-settings-a-handover.test.ts
 *
 * WHAT THIS FILE CARRIES THAT THE WRITE COMPARATOR CANNOT (docs/docs/findings/P2-18-settings-a):
 *   - the writes that encrypt a credential (a random IV) or make a webhook secret: `randomBytes` is a counter here, so the
 *     bytes are the same on every run; the named-for checks decrypt each stored credential;
 *   - every write of a CompanyWhatsAppSettings row, and the message log a test send leaves (SENT and FAILED);
 *   - the two reads that write: GET /settings/email makes a missing CompanySettings row, GET /settings/email-templates the
 *     default templates; and the answers of a failing database.
 *
 * NO PROVIDER IS CALLED: scripts/p2/fake-providers stands in for Hormuud, Resend and the whole WhatsApp session service,
 * and every socket to another host is refused. What each was asked to send is part of the recording.
 *
 * SECRETS ARE MASKED BY RULE (fake-providers.cjs maskSecrets) in every recorded body and row, though every one of them is
 * made up. A body's ETag is of the whole answer, so a masked value that differed would still be seen.
 */
type Fakes = {
  FAKE: Record<string, string>;
  maskSecrets: (v: unknown) => unknown;
  sent: Array<Record<string, unknown>>;
  control: { nextStart: string };
  reset: () => void;
  setSession: (key: string, status: string) => void;
  installFetch: () => () => void;
  whatsappService: Record<string, unknown>;
};
const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "settings-a-handover-secret-32chars-xyz";
  process.env.API_PUBLIC_URL = "https://api.settings-a.test";
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fakes = require("../../scripts/p2/fake-providers/fake-providers.cjs") as Fakes;
  const restoreFetch = fakes.installFetch();
  return {
    db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
    fakes,
    restoreFetch,
    random: 0,
    fault: null as null | { model: string; action: string; from: number; seen: number },
  };
});
vi.mock("@/lib/prisma", () => ({
  default: new Proxy(
    {},
    {
      get: (_t, p) => {
        const delegate = (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p];
        if (!h.fault || p !== h.fault.model) return delegate;
        return new Proxy(delegate as object, {
          get: (t, action) => {
            const f = h.fault;
            if (f && action === f.action && ++f.seen >= f.from) return async () => Promise.reject(new Error("the database refused (a test fault)"));
            return (t as Record<string | symbol, unknown>)[action];
          },
        });
      },
    },
  ),
}));
// Every random byte the application's own code asks for is a counter: an IV or a webhook secret is the same on every run.
vi.mock("crypto", async (importActual) => {
  const actual = await importActual<typeof import("crypto")>();
  const randomBytes = (n: number) => Buffer.alloc(n, ++h.random);
  return { ...actual, randomBytes, default: { ...(actual as unknown as { default: object }).default, randomBytes } };
});
vi.mock("@/services/integration/whatsapp-web.service", () => h.fakes.whatsappService);
vi.mock("whatsapp-web.js", () => {
  throw new Error("whatsapp-web.js must not load in this test");
});

import { FakePrisma } from "@/test-support/fake-prisma";
import { comparable, send, startArms, type Arms, type RawAnswer, type RawRequest } from "@/test-support/gateway-arms";
import { decryptSmsSecret, encryptSmsSecret } from "@/utils/sms-credentials-crypto";

const { FAKE, maskSecrets, sent, control, reset, setSession } = h.fakes;
const RECORDING = path.join(__dirname, "__recordings__", "company-settings-a.json");
const RECORD = process.env.P2_RECORD_SETTINGS_A === "1";

const C = "665f0000000000000000c001";
const C_OFF = "665f0000000000000000c002";
const T_INVOICE = "665f00000000000000009001"; // the default INVOICE template, active
const T_OTHER = "665f00000000000000009002"; // the default OTHER template, active
const T_OWN = "665f00000000000000009003"; // the Company's own OTHER template, not active
const T_ACTIVE = "665f00000000000000009004"; // the Company's own RECEIPT template, active
const T_OFF = "665f00000000000000009005"; // another Company's
const BAD = "%E0%A4%A"; // a :param that does not decode
const ORIGIN = "http://localhost:3000"; // on the legacy app's whitelist unconditionally
const users = {
  admin: { id: "665f0000000000000000a001", email: "admin@x.test", name: "Ayan", role: "ADMIN", companyId: C },
  manager: { id: "665f0000000000000000a004", email: "manager@x.test", name: "Hassan", role: "MANAGER", companyId: C },
};
type Actor = "admin" | "manager";

type Seed = {
  /** The CompanySettings row: none, with a working key (the default), with a key the provider refuses, or with no key. */
  settings?: "none" | "refused" | "no-key";
  /** No template at all, so the defaults are made. */
  noTemplates?: true;
  sms?: "row" | "no-secret";
  /** The CompanyWhatsAppSettings row by its webStatus. */
  whatsapp?: "ready" | "failed";
  /** A live session before the request. */
  session?: "ready" | "qr";
  start?: "ready" | "fail" | "qr-then-throws";
  noCryptoKey?: true;
  noPublicUrl?: true;
};
function fresh(seed: Seed = {}) {
  h.db = new FakePrisma({ schema: true });
  h.fault = null;
  h.random = 0;
  reset();
  const at = new Date("2026-11-02T00:00:00.000Z");
  const stamps = { createdAt: at, updatedAt: at };
  h.db.seed("company", { id: C, name: "Hamar Homes", email: "office@x.test", phone: "+252610000100", address: "Maka Al Mukarama", city: "Mogadishu", country: "Somalia", logo: null, currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false, maxBuildings: 5 });
  h.db.seed("company", { id: C_OFF, name: "Another company", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false, maxBuildings: 5 });
  for (const u of Object.values(users)) h.db.seed("user", { ...u, phone: null, password: "x", isDeleted: false, isActive: true, lastLogin: null, createdAt: new Date("2026-11-01T00:00:00.000Z") });
  if (seed.settings !== "none") {
    const key = seed.settings === "no-key" ? null : encryptSmsSecret(seed.settings === "refused" ? FAKE.resendKeyRefused : FAKE.resendKey);
    h.db.seed("companySettings", { id: "665f00000000000000009101", companyId: C, fromName: "Before", emailAddress: seed.settings === "no-key" ? null : "before@x.test", resendApiKeyEncrypted: key, emailLastVerifiedAt: null, ...stamps });
  }
  if (!seed.noTemplates) {
    const template = (id: string, name: string, type: string, isDefault: boolean, isActive: boolean, companyId = C) =>
      h.db.seed("emailTemplate", { id, companyId, name, type, subject: `${name} {{companyName}}`, htmlBody: `<p>${name}</p>`, isDefault, isActive, ...stamps });
    template(T_INVOICE, "Invoice default, edited", "INVOICE", true, true);
    template(T_OTHER, "Notice default, edited", "OTHER", true, true);
    template(T_OWN, "Own notice", "OTHER", false, false);
    template(T_ACTIVE, "Own receipt", "RECEIPT", false, true);
    template(T_OFF, "Another company's", "OTHER", false, false, C_OFF);
  }
  if (seed.sms) {
    h.db.seed("companySmsSettings", { id: "665f00000000000000009201", companyId: C, username: "hamar", apiPasswordEncrypted: encryptSmsSecret(FAKE.smsPassword), senderId: "HAMAR", dlrWebhookSecret: seed.sms === "row" ? FAKE.dlrSecret : null, lastVerifiedAt: at, ...stamps });
  }
  if (seed.whatsapp) {
    const linked = seed.whatsapp === "ready";
    h.db.seed("companyWhatsAppSettings", {
      id: "665f00000000000000009301", companyId: C, connectionMode: "web", enabled: linked, phoneNumberId: null, businessAccountId: null, accessTokenEncrypted: null, webhookVerifyToken: FAKE.whatsappVerifyToken,
      webStatus: seed.whatsapp, linkedPhone: linked ? "252610000221" : null, linkedPushName: linked ? "Fake Phone" : null, webClientId: `company_${C}`, lastConnectedAt: linked ? at : null, lastVerifiedAt: null, ...stamps,
    });
  }
  if (seed.session) setSession(`company_${C}`, seed.session);
  if (seed.start) control.nextStart = seed.start;
  h.random = 100; // the request's own random bytes start here, whatever the seeds used
}

const SECRET = () => process.env.JWT_SECRET_KEY as string;
function token(actor: Actor): string {
  const u = users[actor];
  return jwt.sign({ id: u.id, email: u.email, role: u.role, companyId: u.companyId ?? undefined }, SECRET(), { expiresIn: "1h" });
}

const S = "/api/v1/admin/settings";
const TPL = `${S}/email-templates`;
const TO = "nobody@x.test";
const PHONE = "+252 61 000 0221";

type Scenario = {
  name: string;
  actor?: Actor | null;
  method: string;
  path: string;
  headers?: Record<string, string>;
  json?: unknown;
  seed?: Seed;
  /** The database refuses this call, from the nth time it is made. */
  fault?: { model: string; action: string; from?: number };
};
const admin = (name: string, method: string, p: string, json?: unknown, seed?: Seed, more: Partial<Scenario> = {}): Scenario => ({ name, actor: "admin", method, path: p, json, seed, ...more });

/** In order. The rate limiter skips every /admin/settings/ URL (legacy-express-app.ts), so their number is free. */
const SCENARIOS: Scenario[] = [
  // ---- e-mail
  admin("email get 200, allowed Origin", "GET", `${S}/email`, undefined, undefined, { headers: { origin: ORIGIN } }),
  admin("email get 200, no row: it makes one", "GET", `${S}/email`, undefined, { settings: "none" }),
  admin("email get 500, the database refuses", "GET", `${S}/email`, undefined, undefined, { fault: { model: "companySettings", action: "findUnique" } }),
  admin("email put 200, a new key on a Company with no row", "PUT", `${S}/email`, { fromEmail: "office@x.test", fromName: "Hamar", apiKey: ` ${FAKE.resendKey} ` }, { settings: "none" }),
  admin("email put 200, the stored key verified", "PUT", `${S}/email`, { emailAddress: "legacy@x.test", fromName: "" }),
  admin("email put 200, the from address cleared", "PUT", `${S}/email`, { fromEmail: "" }),
  admin("email put 400, the new key is refused AFTER it is saved", "PUT", `${S}/email`, { fromName: "Saved", apiKey: FAKE.resendKeyRefused }),
  admin("email put 400, the stored key is refused AFTER the name is saved", "PUT", `${S}/email`, { fromName: "Saved" }, { settings: "refused" }),
  admin("email put 400, no key at all, the name saved", "PUT", `${S}/email`, { fromName: "Saved" }, { settings: "no-key" }),
  admin("email put 503, no key to encrypt with", "PUT", `${S}/email`, { apiKey: FAKE.resendKey }, { noCryptoKey: true }),
  admin("email put 400, not an e-mail address", "PUT", `${S}/email`, { fromEmail: "nope" }),
  admin("email put 500, the database refuses", "PUT", `${S}/email`, { fromName: "x" }, undefined, { fault: { model: "companySettings", action: "update" } }),
  admin("email test 200, the stored settings", "POST", `${S}/email/test`, { to: TO, message: "Hello\nthere" }),
  admin("email test 200, a key and an address sent, not stored", "POST", `${S}/email/test`, { to: TO, subject: "Sent", message: "Hello", fromEmail: "sent@x.test", fromName: "Sent", apiKey: FAKE.resendKey }, { settings: "no-key" }),
  admin("email test 400, incomplete settings", "POST", `${S}/email/test`, { to: TO, message: "Hello" }, { settings: "no-key" }),
  admin("email test 400, the provider refuses the e-mail", "POST", `${S}/email/test`, { to: TO, subject: "REFUSED", message: "Hello" }),
  admin("email test 400, no message", "POST", `${S}/email/test`, { to: TO }),
  // ---- e-mail templates
  admin("templates list 200, none: it makes the defaults", "GET", TPL, undefined, { noTemplates: true }),
  admin("templates list 200, one type", "GET", `${TPL}?type=OTHER`),
  admin("templates list 400, an unknown type", "GET", `${TPL}?type=NOPE`),
  admin("templates list 500, the database refuses", "GET", TPL, undefined, undefined, { fault: { model: "emailTemplate", action: "findMany" } }),
  admin("template get 200", "GET", `${TPL}/${T_OWN}`),
  admin("template get 404, another company's", "GET", `${TPL}/${T_OFF}`),
  admin("template get, an undecodable id", "GET", `${TPL}/${BAD}`),
  admin("template create 201, the defaults made first", "POST", TPL, { name: "New", type: "OTHER", subject: "Rent & water", htmlBody: "&lt;b&gt;Hi&lt;/b&gt;" }, { noTemplates: true }),
  admin("template create 201, active: the other is switched off", "POST", TPL, { name: "New active", type: "OTHER", subject: "S", htmlBody: "<p>B</p>", activate: true }),
  admin("template create 400, nothing sent", "POST", TPL, {}),
  admin("template create 500, the database refuses", "POST", TPL, { name: "New", type: "OTHER", subject: "S", htmlBody: "B" }, undefined, { fault: { model: "emailTemplate", action: "create" } }),
  admin("template preview 200", "POST", `${TPL}/preview`, { type: "INVOICE", subject: "For {{tenantName}}", htmlBody: "<p>{{companyName}} {{amount}}</p>", vars: { amount: 12 } }),
  admin("template preview 400, no body", "POST", `${TPL}/preview`, { subject: "x" }),
  admin("template put 200", "PUT", `${TPL}/${T_OWN}`, { name: " Renamed ", subject: "Rent & water", htmlBody: "<p>New</p>" }),
  admin("template put 400, nothing sent", "PUT", `${TPL}/${T_OWN}`, {}),
  admin("template put 404, another company's", "PUT", `${TPL}/${T_OFF}`, { name: "x" }),
  admin("template put, an undecodable id", "PUT", `${TPL}/${BAD}`, { name: "x" }),
  admin("template activate 200, the other is switched off", "POST", `${TPL}/${T_OWN}/activate`),
  admin("template activate 404, another company's", "POST", `${TPL}/${T_OFF}/activate`),
  admin("template restore 200", "POST", `${TPL}/${T_OTHER}/restore-default`),
  admin("template restore 400, the Company's own", "POST", `${TPL}/${T_OWN}/restore-default`),
  admin("template restore 404, another company's", "POST", `${TPL}/${T_OFF}/restore-default`),
  admin("template delete 200, the row is REMOVED", "DELETE", `${TPL}/${T_OWN}`),
  admin("template delete 400, a default", "DELETE", `${TPL}/${T_OTHER}`),
  admin("template delete 400, the active one", "DELETE", `${TPL}/${T_ACTIVE}`),
  admin("template delete 404, another company's", "DELETE", `${TPL}/${T_OFF}`),
  // ---- SMS
  admin("sms get 200, no row", "GET", `${S}/sms`),
  admin("sms get 200, a row", "GET", `${S}/sms`, undefined, { sms: "row" }),
  admin("sms get 200, a row with no webhook secret", "GET", `${S}/sms`, undefined, { sms: "no-secret" }),
  admin("sms get 200, no public address", "GET", `${S}/sms`, undefined, { sms: "row", noPublicUrl: true }),
  admin("sms put 200, the first time: a webhook secret is made", "PUT", `${S}/sms`, { username: "hamar", apiPassword: FAKE.smsPassword, senderId: "HAMAR" }),
  admin("sms put 200, the sender only: the stored password kept", "PUT", `${S}/sms`, { senderId: "NEW" }, { sms: "row" }),
  admin("sms put 200, the webhook secret cleared", "PUT", `${S}/sms`, { dlrWebhookSecret: "" }, { sms: "row" }),
  admin("sms put 200, the webhook secret set", "PUT", `${S}/sms`, { dlrWebhookSecret: "FAKE-another-secret" }, { sms: "row" }),
  admin("sms put 400, no username", "PUT", `${S}/sms`, { senderId: "X" }),
  admin("sms put 400, no sender", "PUT", `${S}/sms`, { username: "x" }),
  admin("sms put 400, no password the first time", "PUT", `${S}/sms`, { username: "x", senderId: "X" }),
  admin("sms put 503, no key to encrypt with", "PUT", `${S}/sms`, { username: 5 }, { noCryptoKey: true }),
  admin("sms put 500, the provider refuses the password", "PUT", `${S}/sms`, { username: "x", senderId: "X", apiPassword: FAKE.smsPasswordRefused }),
  admin("sms test 200, the stored credentials", "POST", `${S}/sms/test`, {}, { sms: "row" }),
  admin("sms test 200, the credentials sent", "POST", `${S}/sms/test`, { username: "x", apiPassword: FAKE.smsPassword }),
  admin("sms test 400, no credentials", "POST", `${S}/sms/test`, {}),
  admin("sms test 400, the provider refuses", "POST", `${S}/sms/test`, { username: "x", apiPassword: FAKE.smsPasswordRefused }),
  admin("sms send-test 200", "POST", `${S}/sms/send-test`, { toPhone: PHONE, message: "Hello" }, { sms: "row" }),
  admin("sms send-test 400, no credentials", "POST", `${S}/sms/send-test`, { toPhone: PHONE, message: "Hello" }),
  admin("sms send-test 400, not a phone", "POST", `${S}/sms/send-test`, { toPhone: "12345", message: "Hello" }, { sms: "row" }),
  admin("sms send-test 400, no sender saved", "POST", `${S}/sms/send-test`, { toPhone: PHONE, message: "Hello", username: "x", apiPassword: FAKE.smsPassword }),
  admin("sms send-test 400, the provider refuses", "POST", `${S}/sms/send-test`, { toPhone: PHONE, message: "REFUSED" }, { sms: "row" }),
  // ---- WhatsApp
  admin("whatsapp get 200, no row", "GET", `${S}/whatsapp`),
  admin("whatsapp get 200, a linked phone", "GET", `${S}/whatsapp`, undefined, { whatsapp: "ready", session: "ready" }),
  admin("whatsapp get 200, a QR code waiting", "GET", `${S}/whatsapp`, undefined, { session: "qr" }),
  admin("whatsapp get 500, the database refuses", "GET", `${S}/whatsapp`, undefined, undefined, { fault: { model: "companyWhatsAppSettings", action: "findUnique" } }),
  admin("whatsapp put 200, switched off", "PUT", `${S}/whatsapp`, { enabled: false }, { whatsapp: "ready", session: "ready" }),
  admin("whatsapp put 400, no linked phone", "PUT", `${S}/whatsapp`, { enabled: true }),
  admin("whatsapp put 400, not a yes or no", "PUT", `${S}/whatsapp`, { enabled: "yes" }),
  admin("whatsapp connect 200, a QR code to scan", "POST", `${S}/whatsapp/web/connect`),
  admin("whatsapp connect 200, linked at once", "POST", `${S}/whatsapp/web/connect`, undefined, { start: "ready" }),
  admin("whatsapp connect 200, already linked", "POST", `${S}/whatsapp/web/connect`, undefined, { whatsapp: "ready", session: "ready" }),
  admin("whatsapp connect 200, a stored link restored", "POST", `${S}/whatsapp/web/connect`, undefined, { whatsapp: "ready" }),
  admin("whatsapp connect 400, the session does not start", "POST", `${S}/whatsapp/web/connect`, undefined, { whatsapp: "failed", start: "fail" }),
  admin("whatsapp connect 200, recovered after an error", "POST", `${S}/whatsapp/web/connect`, undefined, { start: "qr-then-throws" }),
  admin("whatsapp connect 400, the recovery fails too", "POST", `${S}/whatsapp/web/connect`, undefined, { start: "qr-then-throws" }, { fault: { model: "companyWhatsAppSettings", action: "findUnique", from: 2 } }),
  admin("whatsapp disconnect 200", "POST", `${S}/whatsapp/web/disconnect`, undefined, { whatsapp: "ready", session: "ready" }),
  admin("whatsapp disconnect 200, nothing linked", "POST", `${S}/whatsapp/web/disconnect`),
  admin("whatsapp send-test 200, logged SENT", "POST", `${S}/whatsapp/send-test`, { toPhone: PHONE, message: "Hello" }, { whatsapp: "ready", session: "ready" }),
  admin("whatsapp send-test 400, logged FAILED", "POST", `${S}/whatsapp/send-test`, { toPhone: PHONE, message: "REFUSED" }, { whatsapp: "ready", session: "ready" }),
  admin("whatsapp send-test 400, no linked phone, nothing logged", "POST", `${S}/whatsapp/send-test`, { toPhone: PHONE, message: "Hello" }),
  // ---- the edges, and a neighbour (on Express until #233)
  { name: "preflight OPTIONS on the e-mail settings, allowed Origin", actor: null, method: "OPTIONS", path: `${S}/email`, headers: { origin: ORIGIN, "access-control-request-method": "PUT" } },
  { name: "sms get 401, no token", actor: null, method: "GET", path: `${S}/sms` },
  { name: "template delete 403, a manager", actor: "manager", method: "DELETE", path: `${TPL}/${T_OWN}` },
  admin("neighbour: GET /settings/notifications", "GET", `${S}/notifications`),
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

const MODELS = ["companySettings", "emailTemplate", "companySmsSettings", "companyWhatsAppSettings", "outboundMessage"] as const;
type Rows = Record<(typeof MODELS)[number], Array<Record<string, unknown>>>;
const rowsOf = async () => {
  const out = {} as Rows;
  for (const m of MODELS) out[m] = (await (h.db.asGlobalClient as unknown as Record<string, { findMany: (a: unknown) => Promise<Rows[typeof m]> }>)[m].findMany({ orderBy: { id: "asc" } })) ?? [];
  return out;
};

type Run = { request: { method: string; path: string }; answer: RawAnswer; rows: Rows; sent: Array<Record<string, unknown>> };
async function run(base: string, s: Scenario): Promise<Run> {
  fresh(s.seed);
  if (s.fault) h.fault = { model: s.fault.model, action: s.fault.action, from: s.fault.from ?? 1, seen: 0 };
  const env = { SMS_CREDENTIALS_KEY: process.env.SMS_CREDENTIALS_KEY, API_PUBLIC_URL: process.env.API_PUBLIC_URL };
  if (s.seed?.noCryptoKey) delete process.env.SMS_CREDENTIALS_KEY;
  if (s.seed?.noPublicUrl) delete process.env.API_PUBLIC_URL;
  const r = request(s);
  try {
    const answer = await send(base, r);
    await new Promise((done) => setTimeout(done, 5)); // the message log is written after the answer, not awaited
    h.fault = null;
    return { request: { method: r.method, path: r.path }, answer, rows: await rowsOf(), sent: sent.map((x) => ({ ...x })) };
  } finally {
    Object.assign(process.env, env);
  }
}

let arms: Arms;
const realConnect = net.Socket.prototype.connect;
const gatewayAnswers: Run[] = [];
const legacyAnswers: Run[] = [];

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-18T09:00:00.000Z") });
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
  // One pass per arm, in order, the order the recording has.
  for (const s of SCENARIOS) gatewayAnswers.push(await run(arms.after, s));
  for (const s of SCENARIOS) legacyAnswers.push(await run(arms.before, s));
}, 300_000);

afterAll(async () => {
  await arms?.close();
  h.restoreFetch();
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
const rowsAfter = (name: string) => gatewayAnswers[at(name)].rows;
const sentBy = (name: string) => gatewayAnswers[at(name)].sent;
const template = (name: string, id: string) => rowsAfter(name).emailTemplate.find((r) => r.id === id);

/** A run as it is recorded and compared: the body as text, every secret in it and in the rows masked by rule. */
const plain = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? `${x}n` : x)));
const answerOf = (a: RawAnswer) => {
  const { body: _raw, ...rest } = comparable(a);
  const text = a.body.toString("utf8");
  let shown = text;
  try {
    const masked = JSON.stringify(maskSecrets(JSON.parse(text)));
    if (masked !== JSON.stringify(JSON.parse(text))) shown = masked;
  } catch {
    /* not JSON: recorded as it is */
  }
  return { ...rest, body: shown };
};
const recordOf = (r: Run) => ({ request: r.request, answer: answerOf(r.answer), rows: maskSecrets(plain(r.rows)), sent: r.sent });
type Recorded = { name: string } & ReturnType<typeof recordOf>;

/** One scenario per route that left Express: after the move the legacy app alone answers each its 404. */
const MOVED = [
  "email get 200, allowed Origin",
  "email put 200, the stored key verified",
  "email test 200, the stored settings",
  "templates list 200, one type",
  "template preview 200",
  "template create 201, active: the other is switched off",
  "template get 200",
  "template put 200",
  "template activate 200, the other is switched off",
  "template restore 200",
  "template delete 200, the row is REMOVED",
  "sms get 200, a row",
  "sms put 200, the sender only: the stored password kept",
  "sms test 200, the stored credentials",
  "sms send-test 200",
  "whatsapp get 200, a linked phone",
  "whatsapp put 200, switched off",
  "whatsapp connect 200, a QR code to scan",
  "whatsapp disconnect 200",
  "whatsapp send-test 200, logged SENT",
];

describe("#221: every e-mail, template, SMS and WhatsApp settings route through the gateway answers its Express recording", () => {
  it.runIf(RECORD)("RECORDING at the pinned ref: the legacy app answers, and the gateway's fall-through answered the same bytes", () => {
    for (let i = 0; i < SCENARIOS.length; i++) {
      expect(comparable(gatewayAnswers[i].answer), SCENARIOS[i].name).toEqual(comparable(legacyAnswers[i].answer));
      expect(gatewayAnswers[i].rows, SCENARIOS[i].name).toEqual(legacyAnswers[i].rows);
      expect(gatewayAnswers[i].sent, SCENARIOS[i].name).toEqual(legacyAnswers[i].sent);
    }
    fs.mkdirSync(path.dirname(RECORDING), { recursive: true });
    fs.writeFileSync(
      RECORDING,
      JSON.stringify(
        {
          $comment:
            "Written by company-settings-a-handover.test.ts with P2_RECORD_SETTINGS_A=1 at the pinned ref (the last commit with the e-mail, e-mail template, SMS and WhatsApp settings on Express). Answers of the legacy app served directly, with the rows and the provider calls each request left. No provider was called and every secret is made up, and masked by rule all the same (scripts/p2/fake-providers maskSecrets). Do not edit by hand.",
          scenarios: SCENARIOS.map((s, i) => ({ name: s.name, ...recordOf(legacyAnswers[i]) })),
        },
        null,
        2,
      ) + "\n",
    );
  });

  it("no made-up secret is in the recording: the masking rule reached every one", () => {
    const text = fs.readFileSync(RECORDING, "utf8");
    for (const secret of Object.entries(FAKE).filter(([k]) => k !== "base").map(([, v]) => v).concat("FAKE-another-secret", Buffer.alloc(24, 101).toString("hex"))) {
      expect(text.includes(secret), secret).toBe(false);
    }
  });

  it.skipIf(RECORD)("every scenario: the gateway's answer, the rows it left and what it sent equal the recording", () => {
    const recording = JSON.parse(fs.readFileSync(RECORDING, "utf8")) as { scenarios: Recorded[] };
    expect(recording.scenarios.map((r) => r.name)).toEqual(SCENARIOS.map((s) => s.name));
    for (let i = 0; i < SCENARIOS.length; i++) expect({ name: SCENARIOS[i].name, ...recordOf(gatewayAnswers[i]) }).toEqual(recording.scenarios[i]);
  });

  it("e-mail: the scenarios answer what they are named for", () => {
    expect(body("email get 200, allowed Origin").data).toMatchObject({ configured: true, hasApiKey: true, fromEmail: "before@x.test" });
    // A read that writes: the row is made with automatic invoicing OFF.
    expect(status("email get 200, no row: it makes one")).toBe(200);
    expect(rowsAfter("email get 200, no row: it makes one").companySettings).toHaveLength(1);
    expect(rowsAfter("email get 200, no row: it makes one").companySettings[0]).toMatchObject({
      companyId: C, autoInvoiceEnabled: false, autoInvoiceDayOfMonth: 1, autoInvoiceHour: 2, billingPeriodStandard: "LEASE_MONTHS", invoiceDueDay: 5, minimumLeaseLength: 1,
      rentReminderDays: [7, 3, 1], leaseExpiryReminderDays: [60, 30, 7], maintenanceIdleHours: 48, emailChannelEnabled: false, smsChannelEnabled: false,
    });
    expect(status("email get 500, the database refuses")).toBe(500);
    const made = rowsAfter("email put 200, a new key on a Company with no row").companySettings[0];
    expect(made).toMatchObject({ emailAddress: "office@x.test", fromName: "Hamar" });
    expect(decryptSmsSecret(made.resendApiKeyEncrypted as string)).toBe(FAKE.resendKey);
    expect(made.emailLastVerifiedAt).not.toBeNull();
    expect(rowsAfter("email put 200, the stored key verified").companySettings[0]).toMatchObject({ emailAddress: "legacy@x.test", fromName: null });
    expect(body("email put 200, the from address cleared").data).toMatchObject({ configured: false, fromEmail: null });
    // The save comes BEFORE the verification: a 400, and the row is already changed.
    expect(status("email put 400, the new key is refused AFTER it is saved")).toBe(400);
    const refused = rowsAfter("email put 400, the new key is refused AFTER it is saved").companySettings[0];
    expect(refused).toMatchObject({ fromName: "Saved", emailLastVerifiedAt: null });
    expect(decryptSmsSecret(refused.resendApiKeyEncrypted as string)).toBe(FAKE.resendKeyRefused);
    for (const name of ["email put 400, the stored key is refused AFTER the name is saved", "email put 400, no key at all, the name saved"]) {
      expect(status(name), name).toBe(400);
      expect(rowsAfter(name).companySettings[0], name).toMatchObject({ fromName: "Saved" });
    }
    expect(status("email put 503, no key to encrypt with")).toBe(503);
    expect(status("email put 400, not an e-mail address")).toBe(400);
    expect(status("email put 500, the database refuses")).toBe(500);
    expect(status("email test 200, the stored settings")).toBe(200);
    expect(sentBy("email test 200, the stored settings")).toEqual([{ provider: "resend", from: "Before <before@x.test>", to: [TO], subject: "Sukaan test email" }]);
    expect(sentBy("email test 200, a key and an address sent, not stored")).toEqual([{ provider: "resend", from: "Sent <sent@x.test>", to: [TO], subject: "Sent" }]);
    expect(rowsAfter("email test 200, a key and an address sent, not stored").companySettings[0].resendApiKeyEncrypted ?? null).toBeNull();
    for (const name of ["email test 400, incomplete settings", "email test 400, the provider refuses the e-mail", "email test 400, no message"]) {
      expect(status(name), name).toBe(400);
      expect(sentBy(name), name).toEqual([]);
    }
  });

  it("e-mail templates: the scenarios answer what they are named for", () => {
    expect(body("templates list 200, none: it makes the defaults").data.templates).toHaveLength(3);
    expect(rowsAfter("templates list 200, none: it makes the defaults").emailTemplate.map((t) => [t.type, t.isDefault, t.isActive])).toEqual([["INVOICE", true, true], ["RECEIPT", true, true], ["OTHER", true, true]]);
    expect(body("templates list 200, one type").data.templates.map((t: { id: string }) => t.id)).toEqual([T_OTHER, T_OWN]);
    expect(status("templates list 400, an unknown type")).toBe(400);
    expect(status("templates list 500, the database refuses")).toBe(500);
    expect(body("template get 200").data.id).toBe(T_OWN);
    expect(status("template create 201, the defaults made first")).toBe(201);
    expect(rowsAfter("template create 201, the defaults made first").emailTemplate).toHaveLength(4);
    expect(rowsAfter("template create 201, the defaults made first").emailTemplate.find((t) => t.name === "New")).toMatchObject({ subject: "Rent & water", isActive: false, isDefault: false });
    expect(template("template create 201, active: the other is switched off", T_OTHER)).toMatchObject({ isActive: false });
    expect(status("template create 400, nothing sent")).toBe(400);
    expect(status("template create 500, the database refuses")).toBe(500);
    expect(body("template preview 200").data.htmlBody).toContain("Hamar Homes 12");
    expect(status("template preview 400, no body")).toBe(400);
    expect(template("template put 200", T_OWN)).toMatchObject({ name: "Renamed", subject: "Rent & water", htmlBody: "<p>New</p>" });
    expect(status("template put 400, nothing sent")).toBe(400);
    expect(template("template activate 200, the other is switched off", T_OWN)).toMatchObject({ isActive: true });
    expect(template("template activate 200, the other is switched off", T_OTHER)).toMatchObject({ isActive: false });
    expect(template("template restore 200", T_OTHER)).toMatchObject({ name: "Professional General Notice" });
    expect(status("template restore 400, the Company's own")).toBe(400);
    // The delete is HARD, and only of the Company's own template that is not the active one.
    expect(status("template delete 200, the row is REMOVED")).toBe(200);
    expect(template("template delete 200, the row is REMOVED", T_OWN)).toBeUndefined();
    expect(rowsAfter("template delete 200, the row is REMOVED").emailTemplate).toHaveLength(4);
    expect(body("template delete 400, a default").error).toBe("Default templates cannot be deleted");
    expect(template("template delete 400, a default", T_OTHER)).toBeDefined();
    expect(body("template delete 400, the active one").error).toBe("Activate another template before deleting the active one");
    expect(template("template delete 400, the active one", T_ACTIVE)).toBeDefined();
    for (const verb of ["get", "put", "activate", "restore", "delete"]) expect(status(`template ${verb} 404, another company's`), verb).toBe(404);
    expect(template("template delete 404, another company's", T_OFF)).toBeDefined();
  });

  it("SMS: the scenarios answer what they are named for", () => {
    expect(body("sms get 200, no row").data).toMatchObject({ configured: false, cryptoConfigured: true });
    expect(body("sms get 200, a row").data.dlrWebhookUrlHint).toBe(`https://api.settings-a.test/api/v1/webhooks/hormuud/dlr?token=${FAKE.dlrSecret}`);
    expect(body("sms get 200, a row with no webhook secret").data.dlrWebhookUrlHint).toBe("https://api.settings-a.test/api/v1/webhooks/hormuud/dlr?token=<set_secret_in_portal>");
    expect(body("sms get 200, no public address").data.dlrWebhookUrlHint).toBeNull();
    const first = rowsAfter("sms put 200, the first time: a webhook secret is made").companySmsSettings[0];
    expect(decryptSmsSecret(first.apiPasswordEncrypted as string)).toBe(FAKE.smsPassword);
    expect(first.dlrWebhookSecret).toMatch(/^[0-9a-f]{48}$/);
    const kept = rowsAfter("sms put 200, the sender only: the stored password kept").companySmsSettings[0];
    expect(kept).toMatchObject({ username: "hamar", senderId: "NEW", dlrWebhookSecret: FAKE.dlrSecret });
    expect(decryptSmsSecret(kept.apiPasswordEncrypted as string)).toBe(FAKE.smsPassword);
    expect(rowsAfter("sms put 200, the webhook secret cleared").companySmsSettings[0].dlrWebhookSecret).toBeNull();
    expect(rowsAfter("sms put 200, the webhook secret set").companySmsSettings[0].dlrWebhookSecret).toBe("FAKE-another-secret");
    expect(body("sms put 400, no username").error).toBe("username is required");
    expect(body("sms put 400, no sender").error).toBe("senderId is required");
    expect(body("sms put 400, no password the first time").error).toBe("apiPassword is required for initial setup");
    expect(status("sms put 503, no key to encrypt with")).toBe(503);
    expect(status("sms put 500, the provider refuses the password")).toBe(500);
    expect(rowsAfter("sms put 500, the provider refuses the password").companySmsSettings).toHaveLength(0);
    expect(body("sms test 200, the stored credentials").data).toEqual({ provider: "hormuud", expiresInSec: 3600 });
    expect(status("sms test 200, the credentials sent")).toBe(200);
    expect(status("sms test 400, no credentials")).toBe(400);
    expect(status("sms test 400, the provider refuses")).toBe(400);
    expect(sentBy("sms send-test 200")).toEqual([{ provider: "hormuud", to: "610000221", senderid: "HAMAR", message: "Hello" }]);
    expect(rowsAfter("sms send-test 200").outboundMessage).toHaveLength(0);
    for (const name of ["sms send-test 400, no credentials", "sms send-test 400, not a phone", "sms send-test 400, no sender saved", "sms send-test 400, the provider refuses"]) {
      expect(status(name), name).toBe(400);
      expect(sentBy(name), name).toEqual([]);
    }
  });

  it("WhatsApp: the scenarios answer what they are named for", () => {
    const row = (name: string) => rowsAfter(name).companyWhatsAppSettings[0];
    expect(body("whatsapp get 200, no row").data).toMatchObject({ configured: false, webStatus: "disconnected" });
    expect(body("whatsapp get 200, a linked phone").data).toMatchObject({ configured: true, webhookVerifyToken: FAKE.whatsappVerifyToken });
    expect(body("whatsapp get 200, a QR code waiting").data).toMatchObject({ webStatus: "qr", qrCode: FAKE.qrCode });
    expect(status("whatsapp get 500, the database refuses")).toBe(500);
    expect(row("whatsapp put 200, switched off")).toMatchObject({ enabled: false, webStatus: "ready" });
    expect(status("whatsapp put 400, no linked phone")).toBe(400);
    expect(status("whatsapp put 400, not a yes or no")).toBe(400);
    expect(body("whatsapp connect 200, a QR code to scan")).toMatchObject({ message: "Scan the QR code with WhatsApp on your phone", data: { qrCode: FAKE.qrCode } });
    expect(row("whatsapp connect 200, a QR code to scan")).toMatchObject({ webStatus: "initializing", enabled: false, webClientId: `company_${C}` });
    expect(row("whatsapp connect 200, linked at once")).toMatchObject({ webStatus: "ready", enabled: true, linkedPhone: "252610000221" });
    expect(body("whatsapp connect 200, already linked").message).toBe("WhatsApp Web is already connected");
    expect(body("whatsapp connect 200, a stored link restored").message).toBe("Restoring WhatsApp Web session…");
    expect(body("whatsapp connect 400, the session does not start").error).toBe("The fake WhatsApp session did not start");
    expect(body("whatsapp connect 200, recovered after an error").data).toMatchObject({ webStatus: "qr", qrCode: FAKE.qrCode });
    expect(body("whatsapp connect 400, the recovery fails too").error).toBe("The fake WhatsApp session failed after its QR code");
    expect(row("whatsapp disconnect 200")).toMatchObject({ webStatus: "disconnected", enabled: false, linkedPhone: null, lastConnectedAt: null });
    expect(status("whatsapp disconnect 200, nothing linked")).toBe(200);
    expect(rowsAfter("whatsapp disconnect 200, nothing linked").companyWhatsAppSettings).toHaveLength(0);
    expect(sentBy("whatsapp send-test 200, logged SENT")).toEqual([{ provider: "whatsapp", to: "252610000221@c.us", message: "Hello" }]);
    expect(rowsAfter("whatsapp send-test 200, logged SENT").outboundMessage).toMatchObject([{ channel: "WHATSAPP", status: "SENT", sentById: users.admin.id, to: PHONE }]);
    expect(status("whatsapp send-test 400, logged FAILED")).toBe(400);
    expect(rowsAfter("whatsapp send-test 400, logged FAILED").outboundMessage).toMatchObject([{ channel: "WHATSAPP", status: "FAILED", error: "The fake WhatsApp session refused this message" }]);
    expect(status("whatsapp send-test 400, no linked phone, nothing logged")).toBe(400);
    expect(rowsAfter("whatsapp send-test 400, no linked phone, nothing logged").outboundMessage).toHaveLength(0);
    // the edges and the neighbour
    expect(status("preflight OPTIONS on the e-mail settings, allowed Origin")).toBe(204);
    expect(status("sms get 401, no token")).toBe(401);
    expect(status("template delete 403, a manager")).toBe(403);
    expect(status("neighbour: GET /settings/notifications")).toBe(200);
  });
});

describe("#221: the routes left Express - nothing is live twice", () => {
  it.skipIf(RECORD)("the legacy app alone answers its 404 to every moved route; the gateway's router holds the Nest routes", () => {
    for (const name of MOVED) {
      expect(legacyAnswers[at(name)].answer.status, name).toBe(404);
      expect(JSON.parse(legacyAnswers[at(name)].answer.body.toString("utf8")).error, name).toBe("Route not found");
    }
    const stack = (arms.gateway.getHttpAdapter().getInstance() as { router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> } }).router.stack;
    const routes = stack.filter((l) => l.route).map((l) => `${Object.keys(l.route!.methods).join(",")} ${l.route!.path}`);
    const moved = [
      `get ${S}/email`, `put ${S}/email`, `post ${S}/email/test`,
      `get ${TPL}`, `post ${TPL}/preview`, `post ${TPL}`, `get ${TPL}/:id`, `put ${TPL}/:id`, `post ${TPL}/:id/activate`, `post ${TPL}/:id/restore-default`, `delete ${TPL}/:id`,
      `get ${S}/sms`, `put ${S}/sms`, `post ${S}/sms/test`, `post ${S}/sms/send-test`,
      `get ${S}/whatsapp`, `put ${S}/whatsapp`, `post ${S}/whatsapp/web/connect`, `post ${S}/whatsapp/web/disconnect`, `post ${S}/whatsapp/send-test`,
    ];
    // Exactly these twenty under the e-mail, SMS and WhatsApp settings; the rest of /settings is #233's, or stays on Express.
    // Nest registers each pair twice on the router, its guard chain and its handler; a third would be a double binding.
    const here = /\/settings\/(email|email-templates|sms|whatsapp)(\/|$)/;
    expect(routes.filter((r) => r.includes(` ${S}`) && here.test(r)).sort()).toEqual([...moved, ...moved].sort());
  });
});

describe("#221: the rate limiter never counts a settings request, on either side", () => {
  it("101 more settings reads all answer 200, and the first request elsewhere is the window's first", async () => {
    // legacy-express-app.ts skips every URL under /admin/settings/, so these routes have no 429. NestJS must keep that.
    for (let n = 0; n < 101; n++) {
      fresh();
      const read = await send(arms.after, request({ name: "rate", actor: "admin", method: "GET", path: `${S}/sms` }));
      expect(read.status, `read ${n + 1}`).toBe(200);
    }
    const elsewhere = await send(arms.after, request({ name: "rate", actor: "admin", method: "GET", path: "/api/v1/no-such-route" }));
    expect(elsewhere.headers.find(([k]) => k.toLowerCase() === "ratelimit-remaining")?.[1]).toBe("99");
    const answer = answerOf(elsewhere);
    const recording = JSON.parse(fs.readFileSync(RECORDING, "utf8")) as { scenarios: Recorded[]; firstCounted?: ReturnType<typeof answerOf> };
    if (RECORD) {
      recording.firstCounted = answer;
      fs.writeFileSync(RECORDING, JSON.stringify(recording, null, 2) + "\n");
    }
    expect(answer).toEqual(recording.firstCounted);
  });
});
