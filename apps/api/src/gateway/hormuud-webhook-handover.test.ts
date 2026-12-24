import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "fs";
import net from "net";
import path from "path";

/**
 * ADR-060, lane 5: HORMUUD'S DELIVERY WEBHOOK ANSWERS WHAT EXPRESS ANSWERED - RAW BYTES.
 *
 * It is public: nobody is signed in, and what lets a report in is the Company's secret in the address (`token`). So the proof is
 * on the wire, with the real handler: status, every raw header in wire order (only `Date` masked), the body byte for byte, and
 * the message rows left. `__recordings__/hormuud-webhook.json` was written by THIS file while Express still served the routes,
 * from the legacy app served directly, after checking that the gateway's fall-through answered the same bytes:
 *
 *   RECORD_HORMUUD_WEBHOOK=1 npx vitest run src/gateway/hormuud-webhook-handover.test.ts
 *
 * What a report writes on PostgreSQL is proven in business/pm/save-routes/payment-save-routes.postgres.test.ts.
 * The database here is the in-memory client, freshly seeded before every request; Date is frozen.
 */
const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "hormuud-webhook-handover-test-secret-32-x";
  /** `refuses`: a table the database does not answer for. */
  return { db: null as unknown as import("@/test-support/fake-prisma").FakePrisma, refuses: "" };
});
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, {
    get: (_t, p) => {
      if (p === h.refuses) throw new Error("the database refuses");
      return (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p];
    },
  }),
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

const RECORDING = path.join(__dirname, "__recordings__", "hormuud-webhook.json");
const RECORD = process.env.RECORD_HORMUUD_WEBHOOK === "1";

const NOW = new Date("2026-12-06T09:00:00.000Z");
const C = "665f0000000000000000c001";
const D = "665f0000000000000000c002";
const NO_SECRET = "665f0000000000000000c003"; // a Company that never set a secret for the webhook
const USER = "665f0000000000000000a001";
const ORIGIN = "http://localhost:3000"; // on the legacy app's whitelist unconditionally
const DLR = "/api/v1/webhooks/hormuud/dlr";
const OF_C = `${DLR}?token=delivery-token-of-c`;
const OF_D = `${DLR}?token=delivery-token-of-d`;

function fresh() {
  h.db = new FakePrisma({ schema: true });
  for (const [id, name, secret, message] of [[C, "Hamar Homes", "delivery-token-of-c", "sms-c"], [D, "Other", "delivery-token-of-d", "sms-d"], [NO_SECRET, "No secret", null, "sms-n"]] as const) {
    h.db.seed("company", { id, name, currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
    h.db.seed("companySmsSettings", { id, companyId: id, username: "u", apiPasswordEncrypted: "x", senderId: "HAMAR", dlrWebhookSecret: secret });
    h.db.seed("smsMessage", { id, companyId: id, toPhone: "252615550101", body: "Rent is due", senderId: "HAMAR", status: "SENT", providerMessageId: message, createdById: USER, deliveredAt: null, dlrPayload: null });
  }
}

type Scenario = { name: string; method?: string; path?: string; headers?: Record<string, string>; body?: string; contentType?: string; refuses?: string };

const report = (more: object = {}) => JSON.stringify({ MessageID: "sms-c", DLRStatus: "Delivered", DLRTime: "2026-12-06T08:00:00.000Z", ...more });

const SCENARIOS: Scenario[] = [
  { name: "200 delivered", path: OF_C, body: report() },
  { name: "200 the same, allowed Origin, behind a proxy", path: OF_C, headers: { origin: ORIGIN, "x-forwarded-for": "203.0.113.7" }, body: report() },
  { name: "200 delivered, with no time: now", path: OF_C, body: report({ DLRTime: undefined }) },
  { name: "200 delivered, with a time that is none: now", path: OF_C, body: report({ DLRTime: "yesterday" }) },
  { name: "200 failed", path: OF_C, body: report({ DLRStatus: "Rejected" }) },
  { name: "200 the code of a delivery", path: OF_C, body: report({ DLRStatus: 1 }) },
  { name: "200 the code of a failure", path: OF_C, body: report({ DLRStatus: "2" }) },
  { name: "200 a status nobody knows", path: OF_C, body: report({ DLRStatus: "queued" }) },
  { name: "200 no status", path: OF_C, body: report({ DLRStatus: undefined }) },
  { name: "200 the names in other letters", path: OF_C, body: '{"messageid":"sms-c","dlrstatus":"DELIVERED"}' },
  { name: "200 a form", path: OF_C, body: "MessageID=sms-c&DLRStatus=Delivered", contentType: "application/x-www-form-urlencoded" },
  { name: "200 everything in the address", path: `${OF_C}&MessageID=sms-c&DLRStatus=Delivered` },
  { name: "200 markup in the report is kept as sent", path: OF_C, body: report({ Description: "<b>caf\u00e9</b> & more" }) },
  { name: "200 the token twice, the first counts", path: `${OF_C}&token=none`, body: report() },
  { name: "403 the token twice, the first is nobody's", path: `${DLR}?token=none&token=delivery-token-of-c`, body: report() },
  { name: "400 no token", path: DLR, body: report() },
  { name: "400 an empty token", path: `${DLR}?token=`, body: report() },
  { name: "400 the token in the body only", path: DLR, body: report({ token: "delivery-token-of-c" }) },
  { name: "400 the token as an object", path: `${DLR}?token[a]=delivery-token-of-c`, body: report() },
  { name: "403 a token nobody has", path: `${DLR}?token=none`, body: report() },
  { name: "403 the word null, though a Company has no secret", path: `${DLR}?token=null`, body: report({ MessageID: "sms-n" }) },
  { name: "404 one Company's token and another Company's message", path: OF_D, body: report() },
  { name: "404 a message nobody has", path: OF_C, body: report({ MessageID: "sms-none" }) },
  { name: "400 no message", path: OF_C, body: '{"DLRStatus":"Delivered"}' },
  { name: "400 plain text", path: OF_C, body: "hello", contentType: "text/plain" },
  { name: "400 no body at all", path: OF_C },
  { name: "500 the settings cannot be read", path: OF_C, body: report(), refuses: "companySmsSettings" },
  { name: "500 the messages cannot be read", path: OF_C, body: report(), refuses: "smsMessage" },
  { name: "malformed JSON, answered by the legacy error middleware", path: OF_C, body: '{"MessageID": "sms-c"' },
  { name: "a disallowed Origin, answered by the legacy error middleware", path: OF_C, headers: { origin: "https://not-allowed.example" }, body: report() },
  { name: "GET 400 with nothing", method: "GET", path: DLR },
  { name: "GET 403 a token nobody has", method: "GET", path: `${DLR}?token=none` },
  { name: "GET 400 the token and no message", method: "GET", path: OF_C },
  { name: "GET 200 delivered", method: "GET", path: `${OF_C}&MessageID=sms-c&DLRStatus=Delivered` },
  { name: "HEAD with nothing", method: "HEAD", path: DLR },
  { name: "HEAD with a report", method: "HEAD", path: `${OF_C}&MessageID=sms-c&DLRStatus=Delivered` },
  { name: "200 trailing slash and upper case reach the same route", path: "/API/v1/webhooks/hormuud/Dlr/?token=delivery-token-of-c", body: report() },
  { name: "preflight OPTIONS, allowed Origin", method: "OPTIONS", path: DLR, headers: { origin: ORIGIN, "access-control-request-method": "POST" } },
  { name: "neighbour: PUT answers the legacy 404", method: "PUT", path: OF_C, body: report() },
  { name: "neighbour: a path under it answers the legacy 404", path: `${DLR}/more?token=delivery-token-of-c`, body: report() },
  { name: "neighbour: the parent path answers the legacy 404", path: "/api/v1/webhooks/hormuud?token=delivery-token-of-c", body: report() },
];

function request(s: Scenario): RawRequest {
  const headers: Record<string, string | number> = { ...(s.headers ?? {}) };
  if (s.body !== undefined) {
    headers["content-type"] = s.contentType ?? "application/json";
    headers["content-length"] = Buffer.byteLength(s.body);
  }
  return { method: s.method ?? "POST", path: s.path ?? DLR, headers, body: s.body };
}

type Ran = { answer: RawAnswer; messages: unknown };
type Recorded = { name: string; answer: ReturnType<typeof comparable>; messages: unknown };

async function run(base: string, s: Scenario): Promise<Ran> {
  fresh();
  h.refuses = s.refuses ?? "";
  const answer = await send(base, request(s));
  h.refuses = "";
  const messages = (await h.db.asGlobalClient.smsMessage.findMany({ orderBy: { providerMessageId: "asc" } })) as unknown as Array<Record<string, unknown>>;
  return { answer, messages: JSON.parse(JSON.stringify(messages.map((m) => [m.providerMessageId, m.status, m.deliveredAt ?? null, m.dlrPayload ?? null]))) };
}
/** The messages as they are when nothing was saved. */
const UNTOUCHED = [["sms-c", "SENT", null, null], ["sms-d", "SENT", null, null], ["sms-n", "SENT", null, null]];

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

describe("Hormuud's webhook through the gateway answers its Express recording, byte for byte", () => {
  it.runIf(RECORD)("RECORDING while Express serves it: the legacy app answers, and the gateway's fall-through the same bytes", () => {
    const recorded: Recorded[] = SCENARIOS.map((s, i) => {
      expect(comparable(gatewayAnswers[i].answer), s.name).toEqual(comparable(legacyAnswers[i].answer));
      expect(gatewayAnswers[i].messages, s.name).toEqual(legacyAnswers[i].messages);
      return { name: s.name, answer: comparable(legacyAnswers[i].answer), messages: legacyAnswers[i].messages };
    });
    const $comment = "Written by hormuud-webhook-handover.test.ts with RECORD_HORMUUD_WEBHOOK=1 while Express served the routes. Raw answers of the legacy app served directly; Date masked; bodies base64.";
    fs.writeFileSync(RECORDING, JSON.stringify({ $comment, scenarios: recorded }, null, 2) + "\n");
  });

  it("every scenario: the raw answer and the messages left equal the recording", () => {
    const { scenarios } = JSON.parse(fs.readFileSync(RECORDING, "utf8")) as { scenarios: Recorded[] };
    expect(scenarios.map((r) => r.name)).toEqual(SCENARIOS.map((s) => s.name));
    scenarios.forEach((rec, i) => {
      expect({ answer: comparable(gatewayAnswers[i].answer), messages: gatewayAnswers[i].messages }, rec.name).toEqual({ answer: rec.answer, messages: rec.messages });
    });
  });

  it("each scenario answers the status it is named for, and only a report let in changes a message, its own Company's", () => {
    SCENARIOS.forEach((s, i) => {
      const { answer, messages } = gatewayAnswers[i];
      const named = /\b([2-5]\d\d)\b/.exec(s.name)?.[1];
      if (named) expect(answer.status, s.name).toBe(Number(named));
      const [ofC, ...others] = messages as unknown[][];
      expect(others, s.name).toEqual(UNTOUCHED.slice(1));
      if (answer.status !== 200) expect(ofC, s.name).toEqual(UNTOUCHED[0]);
      else expect(ofC[3], s.name).not.toBeNull();
    });
  });

  it("the general limit leaves the webhook out: 120 calls from one address, none refused and none counted", async () => {
    for (let i = 0; i < 120; i++) {
      const { answer } = await run(arms.after, { name: "no token", method: i % 2 ? "GET" : "POST", path: DLR });
      expect(answer.status).toBe(400);
      expect(answer.headers.filter(([name]) => /^ratelimit/i.test(name))).toEqual([]);
    }
  }, 60_000);

  it("the 50 MB limit: a report of 5 MB is accepted whole, one of 51 MB is refused", async () => {
    const sized = (mb: number) => report({ Description: "x".repeat(mb * 1024 * 1024) });
    const big = await run(arms.after, { name: "big", path: OF_C, body: sized(5) });
    expect([big.answer.status, big.answer.body.toString("utf8")]).toEqual([200, "OK"]);
    const huge = await run(arms.after, { name: "huge", path: OF_C, body: sized(51) });
    expect(huge.answer.status).toBeGreaterThanOrEqual(400);
    expect(huge.messages).toEqual(UNTOUCHED);
  }, 120_000);
});

describe("the routes left Express: nothing is live twice", () => {
  it.skipIf(RECORD)("the legacy app alone answers its 404, and the gateway's router holds both", () => {
    for (const name of ["200 delivered", "GET 400 with nothing"]) {
      const { answer } = legacyAnswers[SCENARIOS.findIndex((s) => s.name === name)];
      expect([answer.status, JSON.parse(answer.body.toString("utf8")).error], name).toEqual([404, "Route not found"]);
    }
    const { stack } = (arms.gateway.getHttpAdapter().getInstance() as { router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> } }).router;
    const held = new Set(stack.flatMap((l) => (l.route ? Object.keys(l.route.methods).map((m) => `${m} ${l.route!.path}`) : [])));
    for (const m of ["get", "post"]) expect(held).toContain(`${m} ${DLR}`);
  });
});
