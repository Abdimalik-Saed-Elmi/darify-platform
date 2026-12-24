import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import crypto from "crypto";
import fs from "fs";
import net from "net";
import path from "path";

/**
 * ADR-060, lane 1: THE TWO WAAFIPAY WEBHOOKS ANSWER WHAT EXPRESS ANSWERED - RAW BYTES.
 *
 * They are public: nobody is signed in, and what lets a message in is the signature over the RAW body (the Company's
 * callback) or the secret in the address (the platform's). So the proof is on the wire, with the real handlers and the
 * real signature check: status, every raw header in wire order (only `Date` masked), the body byte for byte, and the rows
 * left. `__recordings__/waafipay-webhooks.json` was written by THIS file while Express still served the routes, from the
 * legacy app served directly, after checking that the gateway's fall-through answered the same bytes:
 *
 *   RECORD_WAAFIPAY_WEBHOOKS=1 npx vitest run src/gateway/waafipay-webhooks-handover.test.ts
 *
 * What a real payment writes is proven on PostgreSQL (business/pm/save-routes/payment-save-routes.postgres.test.ts).
 * The database here is the in-memory client, freshly seeded before every request; Date is frozen.
 */
const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "waafipay-webhooks-handover-test-secret-32";
  process.env.SMS_CREDENTIALS_KEY = "waafipay-webhooks-handover-test-key";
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
import { encryptSmsSecret } from "@/utils/sms-credentials-crypto";

const RECORDING = path.join(__dirname, "__recordings__", "waafipay-webhooks.json");
const RECORD = process.env.RECORD_WAAFIPAY_WEBHOOKS === "1";

const NOW = new Date("2026-12-06T09:00:00.000Z");
const C = "665f0000000000000000c001";
const D = "665f0000000000000000c002";
const NO_SECRET = "665f0000000000000000c003"; // a Company that never set a signing secret
const SIGNING = "signing-secret-of-c";
const TOKEN = "callback-token-of-c";
const PLATFORM_TOKEN = "callback-token-of-the-platform";
const ORIGIN = "http://localhost:3000"; // on the legacy app's whitelist unconditionally
const CALLBACK = "/api/v1/webhooks/waafipay/callback";
const PLATFORM = "/api/v1/webhooks/waafipay/platform";

function fresh(noPlatformSettings = false) {
  h.db = new FakePrisma({ schema: true });
  for (const [id, name] of [[C, "Hamar Homes"], [D, "Other"], [NO_SECRET, "No secret"]]) h.db.seed("company", { id, name, currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  const settings = { apiUserId: "u", apiKeyEncrypted: "x", apiUrl: "http://127.0.0.1:9" };
  h.db.seed("companyWaafiPaySettings", { ...settings, id: C, companyId: C, merchantUid: "M-C", webhookSecret: TOKEN, webhookSigningSecretEncrypted: encryptSmsSecret(SIGNING) });
  h.db.seed("companyWaafiPaySettings", { ...settings, id: D, companyId: D, merchantUid: "M-D", webhookSecret: "callback-token-of-d", webhookSigningSecretEncrypted: encryptSmsSecret("signing-secret-of-d") });
  h.db.seed("companyWaafiPaySettings", { ...settings, id: NO_SECRET, companyId: NO_SECRET, merchantUid: "M-N", webhookSecret: "callback-token-of-n", webhookSigningSecretEncrypted: null });
  if (!noPlatformSettings) h.db.seed("platformIntegrationSettings", { id: C, waafiEnabled: true, merchantUid: "M-P", apiUserId: "p", webhookSecret: PLATFORM_TOKEN });
  h.db.seed("waafiPayWebhookEvent", { id: C, eventId: "event-done", companyId: C, event: "refund" });
}

type Scenario = { name: string; method?: string; path?: string; headers?: Record<string, string>; body?: string; contentType?: string; noPlatformSettings?: boolean; faultOn?: string };

/** A refund of a payment nobody has: it passes every check and is recorded as handled, and no money moves. Its spaces,
 * key order and escapes are not what JSON.stringify gives, and it holds a character the sanitiser changes. */
const EVENT = '{ "event" : "refund",\n  "merchant_uid": "M-C", "message": "caf\\u00e9 <b>",\n  "payment": {"amount": 10.50, "reference_id": "INV-NONE", "status": "APPROVED"} }';
const NOW_SECONDS = Math.floor(NOW.getTime() / 1000);
const signed = (body: string, { secret = SIGNING, eventId = "event-1", at = NOW_SECONDS } = {}) => ({
  "x-webhook-timestamp": String(at),
  "x-webhook-event-id": eventId,
  "x-webhook-signature": crypto.createHmac("sha256", secret).update(`${at}.${eventId}.${body}`).digest("hex"),
});
const OF_D = EVENT.replace("M-C", "M-D");
const OF_NOBODY = EVENT.replace("M-C", "M-NONE");
const OF_NO_SECRET = EVENT.replace("M-C", "M-N");
const OLD_FORM = JSON.stringify({ responseCode: "2001", params: { state: "APPROVED", referenceId: "INV-NONE" } });
const FORM = "event=refund&merchant_uid=M-C";

const SCENARIOS: Scenario[] = [
  // ------------------------------------------------------------------ the Company's callback: the signature
  { name: "200 a signed event, its raw bytes unlike its parsed form", headers: signed(EVENT), body: EVENT },
  { name: "200 the same, allowed Origin, behind a proxy", headers: { ...signed(EVENT), origin: ORIGIN, "x-forwarded-for": "203.0.113.7" }, body: EVENT },
  { name: "200 an event handled before", headers: signed(EVENT, { eventId: "event-done" }), body: EVENT },
  { name: "200 the Company found by the token in the address", path: `${CALLBACK}?token=${TOKEN}`, headers: signed(OF_NOBODY), body: OF_NOBODY },
  { name: "400 signed with another secret", headers: signed(EVENT, { secret: "not the secret" }), body: EVENT },
  { name: "400 the signature is over the parsed body written again", headers: signed(JSON.stringify(JSON.parse(EVENT))), body: EVENT },
  { name: "400 one byte changed after signing", headers: signed(EVENT), body: EVENT.replace("10.50", "10.51") },
  { name: "400 another event id than the one signed", headers: { ...signed(EVENT), "x-webhook-event-id": "event-2" }, body: EVENT },
  { name: "400 no signature", body: EVENT },
  { name: "400 a signature six minutes old", headers: signed(EVENT, { at: NOW_SECONDS - 360 }), body: EVENT },
  { name: "400 a time that is none", headers: { ...signed(EVENT), "x-webhook-timestamp": "yesterday" }, body: EVENT },
  { name: "400 one Company's signature on another Company's event", headers: signed(OF_D), body: OF_D },
  { name: "400 one Company's token and another Company's signature", path: `${CALLBACK}?token=${TOKEN}`, headers: signed(OF_D, { secret: "signing-secret-of-d" }), body: OF_D },
  { name: "400 a Company with no signing secret", headers: signed(OF_NO_SECRET), body: OF_NO_SECRET },
  { name: "403 a merchant nobody is", headers: signed(OF_NOBODY), body: OF_NOBODY },
  { name: "403 the older form with no signature, with the token", path: `${CALLBACK}?token=${TOKEN}`, body: OLD_FORM },
  { name: "200 the provider's test ping", body: JSON.stringify({ event: "webhook.test", merchant_uid: "M-C" }) },
  { name: "400 a form instead of JSON", headers: signed(FORM), body: FORM, contentType: "application/x-www-form-urlencoded" },
  { name: "403 plain text", body: "hello", contentType: "text/plain" },
  { name: "403 no body at all" },
  { name: "500 the event cannot be recorded as handled, so WaafiPay sends it again", headers: signed(EVENT), body: EVENT, faultOn: "waafiPayWebhookEvent" },
  { name: "malformed JSON, answered by the legacy error middleware", body: '{"event": "refund"' },
  { name: "a disallowed Origin, answered by the legacy error middleware", headers: { ...signed(EVENT), origin: "https://not-allowed.example" }, body: EVENT },
  { name: "GET with nothing", method: "GET" },
  { name: "GET with the token", method: "GET", path: `${CALLBACK}?token=${TOKEN}` },
  { name: "GET with the token twice", method: "GET", path: `${CALLBACK}?token=${TOKEN}&token=x` },
  { name: "GET with a body that is signed", method: "GET", headers: signed(EVENT), body: EVENT },
  { name: "HEAD", method: "HEAD" },
  { name: "trailing slash and upper case reach the same route", path: "/API/v1/webhooks/waafipay/Callback/", headers: signed(EVENT), body: EVENT },
  { name: "preflight OPTIONS, allowed Origin", method: "OPTIONS", headers: { origin: ORIGIN, "access-control-request-method": "POST" } },
  { name: "neighbour: PUT answers the legacy 404", method: "PUT", headers: signed(EVENT), body: EVENT },
  { name: "neighbour: a path under it answers the legacy 404", path: `${CALLBACK}/more`, headers: signed(EVENT), body: EVENT },
  { name: "neighbour: the parent path answers the legacy 404", path: "/api/v1/webhooks/waafipay", body: EVENT },
  // ------------------------------------------------------------------ the platform's: the secret in the address
  { name: "platform 401 no token", path: PLATFORM, body: OLD_FORM },
  { name: "platform 401 a Company's token", path: `${PLATFORM}?token=${TOKEN}`, body: OLD_FORM },
  { name: "platform 400 no reference", path: `${PLATFORM}?token=${PLATFORM_TOKEN}`, body: '{"responseCode":"2001"}' },
  { name: "platform 404 a reference that does not exist, allowed Origin", path: `${PLATFORM}?token=${PLATFORM_TOKEN}`, headers: { origin: ORIGIN }, body: OLD_FORM },
  { name: "platform 404, trailing slash", path: `${PLATFORM}/?token=${PLATFORM_TOKEN}`, body: OLD_FORM },
  { name: "platform 500 its settings cannot be made", path: `${PLATFORM}?token=${PLATFORM_TOKEN}`, body: OLD_FORM, noPlatformSettings: true, faultOn: "platformIntegrationSettings" },
  { name: "platform malformed JSON", path: `${PLATFORM}?token=${PLATFORM_TOKEN}`, body: "{" },
  { name: "platform GET 401", method: "GET", path: PLATFORM },
  { name: "platform GET 400, the token and no reference", method: "GET", path: `${PLATFORM}?token=${PLATFORM_TOKEN}` },
  { name: "platform HEAD", method: "HEAD", path: PLATFORM },
  { name: "platform neighbour: PUT answers the legacy 404", method: "PUT", path: PLATFORM, body: OLD_FORM },
];

function request(s: Scenario): RawRequest {
  const headers: Record<string, string | number> = { ...(s.headers ?? {}) };
  if (s.body !== undefined) {
    headers["content-type"] = s.contentType ?? "application/json";
    headers["content-length"] = Buffer.byteLength(s.body);
  }
  return { method: s.method ?? "POST", path: s.path ?? CALLBACK, headers, body: s.body };
}

type Ran = { answer: RawAnswer; events: unknown };
type Recorded = { name: string; answer: ReturnType<typeof comparable>; events: unknown };

async function run(base: string, s: Scenario): Promise<Ran> {
  fresh(s.noPlatformSettings);
  if (s.faultOn) h.db.failOn.add(s.faultOn);
  const answer = await send(base, request(s));
  h.db.failOn.clear();
  const events = (await h.db.asGlobalClient.waafiPayWebhookEvent.findMany({ orderBy: { eventId: "asc" } })) as Array<{ eventId: string; companyId: string; event: string }>;
  return { answer, events: events.map((e) => [e.eventId, e.companyId, e.event]) };
}

let arms: Arms;
const realConnect = net.Socket.prototype.connect;
const gatewayAnswers: Ran[] = [];
const legacyAnswers: Ran[] = [];

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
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

describe("the WaafiPay webhooks through the gateway answer their Express recording, byte for byte", () => {
  it.runIf(RECORD)("RECORDING while Express serves them: the legacy app answers, and the gateway's fall-through the same bytes", () => {
    const recorded: Recorded[] = SCENARIOS.map((s, i) => {
      expect(comparable(gatewayAnswers[i].answer), s.name).toEqual(comparable(legacyAnswers[i].answer));
      expect(gatewayAnswers[i].events, s.name).toEqual(legacyAnswers[i].events);
      return { name: s.name, answer: comparable(legacyAnswers[i].answer), events: legacyAnswers[i].events };
    });
    const $comment = "Written by waafipay-webhooks-handover.test.ts with RECORD_WAAFIPAY_WEBHOOKS=1 while Express served the routes. Raw answers of the legacy app served directly; Date masked; bodies base64.";
    fs.writeFileSync(RECORDING, JSON.stringify({ $comment, scenarios: recorded }, null, 2) + "\n");
  });

  it("every scenario: the raw answer and the events recorded as handled equal the recording", () => {
    const { scenarios } = JSON.parse(fs.readFileSync(RECORDING, "utf8")) as { scenarios: Recorded[] };
    expect(scenarios.map((r) => r.name)).toEqual(SCENARIOS.map((s) => s.name));
    scenarios.forEach((rec, i) => {
      expect({ answer: comparable(gatewayAnswers[i].answer), events: gatewayAnswers[i].events }, rec.name).toEqual({ answer: rec.answer, events: rec.events });
    });
  });

  it("each scenario answers the status it is named for, and only an accepted event is recorded as handled", () => {
    SCENARIOS.forEach((s, i) => {
      const named = /\b([2-5]\d\d)\b/.exec(s.name)?.[1];
      if (named) expect(gatewayAnswers[i].answer.status, s.name).toBe(Number(named));
    });
    const accepted = SCENARIOS.filter((_s, i) => (gatewayAnswers[i].events as unknown[]).length === 2).map((s) => s.name);
    expect(accepted).toEqual([
      "200 a signed event, its raw bytes unlike its parsed form",
      "200 the same, allowed Origin, behind a proxy",
      "200 the Company found by the token in the address",
      "GET with a body that is signed",
      "trailing slash and upper case reach the same route",
    ]);
  });

  it("the general limit leaves the webhooks out: 120 calls from one address, none refused and none counted", async () => {
    for (let i = 0; i < 120; i++) {
      const { answer } = await run(arms.after, i % 2 ? { name: "ping", body: '{"event":"webhook.test"}' } : { name: "platform", path: PLATFORM, body: "{}" });
      expect(answer.status).toBe(i % 2 ? 200 : 401);
      expect(answer.headers.filter(([name]) => /^ratelimit/i.test(name))).toEqual([]);
    }
  }, 60_000);

  it("the 50 MB limit: a signed body of 5 MB is accepted whole, one of 51 MB is refused", async () => {
    const sized = (mb: number) => EVENT.replace("caf", "x".repeat(mb * 1024 * 1024));
    const big = await run(arms.after, { name: "big", headers: signed(sized(5)), body: sized(5) });
    expect([big.answer.status, big.answer.body.toString("utf8")]).toEqual([200, "OK"]);
    const huge = await run(arms.after, { name: "huge", headers: signed(sized(51)), body: sized(51) });
    expect(huge.answer.status).toBeGreaterThanOrEqual(400);
    expect(huge.events).toEqual([["event-done", C, "refund"]]);
  }, 120_000);
});

describe("the routes left Express: nothing is live twice", () => {
  it.skipIf(RECORD)("the legacy app alone answers its 404, and the gateway's router holds all four", () => {
    for (const name of ["200 a signed event, its raw bytes unlike its parsed form", "GET with nothing", "platform 401 no token", "platform GET 401"]) {
      const { answer } = legacyAnswers[SCENARIOS.findIndex((s) => s.name === name)];
      expect([answer.status, JSON.parse(answer.body.toString("utf8")).error], name).toEqual([404, "Route not found"]);
    }
    const { stack } = (arms.gateway.getHttpAdapter().getInstance() as { router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> } }).router;
    const held = new Set(stack.flatMap((l) => (l.route ? Object.keys(l.route.methods).map((m) => `${m} ${l.route!.path}`) : [])));
    for (const at of [CALLBACK, PLATFORM]) for (const m of ["get", "post"]) expect(held).toContain(`${m} ${at}`);
  });
});
