import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * THE TOKEN IS NOT IN THE MESSAGE LOG - PROVED WHERE THE LOG IS READ (the owner, 18 November 2026,
 * 20:15 section 2.1: "Nobody needs to read a one-time URL back out of a log", and "a company admin
 * can search the log for live tokens is not a thing I will accept on the record").
 *
 * reservation-link-route.test.ts beside this replaces the two logged senders, so it can never see what
 * they store. Here NOTHING between the handler and the database is replaced except the two providers
 * at the very end - Hormuud's HTTP call and the WhatsApp session - so the real `sendSmsLogged`, the
 * real `sendWhatsAppLogged` and the real `recordOutboundMessage` write the rows, and the real staff
 * handlers read them back:
 *   - GET /admin/messages?search=...   (OutboundMessageController.listOutboundMessages, the
 *     `body: { contains: search }` a live token could be found through)
 *   - GET /admin/messages/:id          (getOutboundMessage)
 *   - GET /admin/sms/messages          (SmsAdminController.listSmsMessages, `body: true`)
 *
 * Three things are held at once, because a redaction that proved only one would be easy to get wrong:
 *   1. THE PERSON GETS THE REAL LINK. What the provider was handed carries the token, and that token
 *      is the one whose hash is on the link.
 *   2. NOTHING STORED CARRIES IT - not the body, not the provider's answer, not a failure reason.
 *   3. NOTHING ELSE CHANGED. A message whose sender was not asked is stored word for word.
 *
 * And one thing is NOT claimed: a row that was already in the log keeps its token. The last case pins
 * that, so nobody reads this file as proof that history was cleaned.
 */
const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "x".repeat(48);
  process.env.FRONTEND_URL = "https://web.example.test";
  return {
    db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
    hormuud: null as unknown as (input: { mobile: string; message: string }) => Promise<Record<string, unknown>>,
    whatsapp: null as unknown as (sessionKey: string, to: string, body: string) => Promise<void>,
    audits: [] as Array<Record<string, unknown>>,
    logged: [] as string[],
  };
});
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("@/utils/logger", () => {
  const keep = (...args: unknown[]) => void h.logged.push(JSON.stringify(args));
  return { default: { error: keep, warn: keep, info: keep, debug: keep, success: keep } };
});
vi.mock("@/controller/global/audit/AuditLogController", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  createAuditLog: async (row: Record<string, unknown>) => void h.audits.push(row),
}));
vi.mock("@/utils/sms-credentials-crypto", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  isSmsCryptoConfigured: () => true,
  decryptSmsSecret: () => "invented-password",
}));
// The providers, and only the providers.
vi.mock("@/services/sms/hormuud.client", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  sendHormuudSms: (input: { mobile: string; message: string }) => h.hormuud(input),
  invalidateHormuudTokenCache: () => undefined,
}));
vi.mock("@/services/integration/whatsapp-web.service", () => ({
  sessionKeyFromScope: () => "company:c1",
  sendWhatsAppWebMessage: (sessionKey: string, to: string, body: string) => h.whatsapp(sessionKey, to, body),
  sendWhatsAppWebDocument: () => {
    throw new Error("no document is sent with a link");
  },
}));
vi.mock("@/services/integration/whatsapp-settings.helper", () => ({ buildWhatsAppHooks: () => ({}) }));
// The message log hides a switched-off Module's rows; that is another rule with its own suites
// (hidden-traces), and no Module is hidden here.
vi.mock("@/areas/platform/access/hidden-traces", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  hiddenSmsRelatedEntityTypes: async () => [],
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { issuePmReservationLinkForUnit } from "@/controller/admin/lease/ReservationLinkController";
import { getOutboundMessage, listOutboundMessages } from "@/controller/admin/message/OutboundMessageController";
import { listSmsMessages } from "@/controller/admin/sms/SmsAdminController";
import { hashReservationLinkToken } from "@/areas/pm/reservation/reservation-link.service";
import { RESERVATION_LINK_LOG_MARKER } from "@/areas/pm/reservation/reservation-link-delivery";
import { HormuudApiError } from "@/services/sms/hormuud.client";
import { sendSmsLogged } from "@/services/sms/sms-outbound.service";
import { sendWhatsAppLogged } from "@/services/messaging/logged-send";

const hex = (n: number) => n.toString(16).padStart(24, "0");
const C = hex(0xc1);
const ADMIN = hex(0xad);
const BUILDING = hex(0xb1);
const UNIT = hex(0x51);
const AYAAN = hex(0x9e5);

const DAY = 24 * 60 * 60 * 1000;
const dayFromNow = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);

type Body = { success: boolean; data?: any; error?: unknown; code?: string; pagination?: { total: number } };

function call(handler: unknown, opts: { params?: Record<string, string>; query?: Record<string, string>; body?: Record<string, unknown> } = {}) {
  let status = 200;
  let body = {} as Body;
  const res = {
    headersSent: false,
    status(c: number) {
      status = c;
      return res;
    },
    json(b: Body) {
      body = b;
      return res;
    },
    set: () => res,
  };
  const req = {
    params: opts.params ?? {},
    query: opts.query ?? {},
    body: opts.body ?? {},
    baseUrl: "",
    originalUrl: "",
    ip: "127.0.0.1",
    user: { id: ADMIN, email: "admin@example.test", companyId: C, role: "ADMIN", name: "Admin" },
    socket: { remoteAddress: "127.0.0.1" },
    headers: {},
    get: () => undefined,
  };
  return Promise.resolve((handler as (q: Request, r: Response) => unknown)(req as unknown as Request, res as unknown as Response)).then(() => ({ status, body }));
}

/** What each provider was actually handed: the message as the person receives it. */
let toHormuud: string[] = [];
let toWhatsApp: string[] = [];

beforeEach(() => {
  const db = new FakePrisma({ schema: true });
  h.db = db;
  h.audits = [];
  h.logged = [];
  toHormuud = [];
  toWhatsApp = [];
  h.hormuud = async (input) => {
    toHormuud.push(input.message);
    // It echoes the message in its answer, as a provider may: the stored answer must not keep the token either.
    return { ResponseCode: "200", ResponseMessage: "SUCCESS", Data: { MessageID: "hormuud-1", Description: `queued: ${input.message}` } };
  };
  h.whatsapp = async (_session, _to, body) => {
    toWhatsApp.push(body);
  };
  let seq = 0x900000;
  db.nextId = () => (++seq).toString(16).padStart(24, "0");
  db.seed("company", { id: C, name: "Invented Homes", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  db.seed("user", { id: ADMIN, companyId: C, role: "ADMIN", name: "Admin", email: "admin@example.test", password: "x", isActive: true, isDeleted: false });
  db.seed("building", { id: BUILDING, companyId: C, name: "Dayax", city: "Muqdisho", isDeleted: false, isActive: true });
  db.seed("unit", { id: UNIT, companyId: C, buildingId: BUILDING, unitNumber: "7", floorNumber: 2, isDeleted: false });
  db.seed("person", { id: AYAAN, companyId: C, name: "Ayaan Invented", phone: "+252610000001", origin: "BACKFILL_TENANT", isDeleted: false });
  db.seed("companySmsSettings", { companyId: C, username: "u", apiPasswordEncrypted: "enc", senderId: "INVENTED" });
  db.seed("companyWhatsAppSettings", { companyId: C, connectionMode: "web", enabled: true, webStatus: "ready" });
});

const issue = (channel: "SMS" | "WHATSAPP") =>
  call(issuePmReservationLinkForUnit, { params: { unitId: UNIT }, body: { personId: AYAAN, holdFrom: dayFromNow(10), holdUntil: dayFromNow(15), depositMinor: 20000, channel } });
const tokenIn = (text: string) => /reservation-link\/([0-9a-f]{64})/.exec(text)![1];
/** `recordOutboundMessage` is fired and not awaited by the senders; let it land. */
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};
const search = (text: string) => call(listOutboundMessages, { query: { search: text } });
const smsRows = () => h.db.all("smsMessage");
const outboundRows = () => h.db.all("outboundMessage");
const MARKED_URL = `https://web.example.test/reservation-link/${RESERVATION_LINK_LOG_MARKER}`;

/** Every fragment of a token a person might paste into the search box: the whole, either end, the middle. */
const fragments = (token: string) => [token, token.slice(0, 20), token.slice(-20), token.slice(22, 42), token.toUpperCase()];

/** Everything this test can reach that is stored, logged or answered to staff. */
const everythingKept = (extra: unknown[] = []) => JSON.stringify([smsRows(), outboundRows(), h.db.all("reservationLink"), h.audits, h.logged, ...extra]);

describe("a reservation link sent by SMS", () => {
  it("PLANTED: the person is sent the real link, and it is the link on the row", async () => {
    const out = await issue("SMS");
    expect(out.status, JSON.stringify(out.body)).toBe(201);
    expect(toHormuud).toHaveLength(1);
    const token = tokenIn(toHormuud[0]);
    expect(toHormuud[0]).toContain(`See the terms: https://web.example.test/reservation-link/${token} This link reserves nothing`);
    expect(toHormuud[0]).not.toContain(RESERVATION_LINK_LOG_MARKER);
    expect(h.db.all("reservationLink")[0].tokenHash).toBe(hashReservationLinkToken(token));
  });

  it("PLANTED: both stored rows keep the message as a sentence, with the marker where the token was", async () => {
    await issue("SMS");
    await settle();
    const token = tokenIn(toHormuud[0]);
    expect(smsRows()).toHaveLength(1);
    expect(outboundRows()).toHaveLength(1);
    // Exactly the message that was sent, with the one substitution: nothing else of it was lost.
    const kept = toHormuud[0].replace(token, RESERVATION_LINK_LOG_MARKER);
    expect(smsRows()[0].body).toBe(kept);
    expect(outboundRows()[0].body).toBe(kept);
    expect(kept).toContain(MARKED_URL);
    expect(JSON.stringify(smsRows()[0].providerResponse)).toContain(MARKED_URL);
    expect(smsRows()[0]).toMatchObject({ status: "SENT", relatedEntityType: "RESERVATION_LINK" });
    expect(outboundRows()[0]).toMatchObject({ status: "SENT", channel: "SMS", relatedType: "RESERVATION_LINK" });
    expect(everythingKept()).not.toContain(token);
  });

  it("PLANTED: STAFF CANNOT FIND A LIVE TOKEN BY SEARCHING THE LOG - not the whole of it, nor any part", async () => {
    await issue("SMS");
    await settle();
    const token = tokenIn(toHormuud[0]);
    for (const part of fragments(token)) {
      const found = await search(part);
      expect(found.status, JSON.stringify(found.body)).toBe(200);
      expect(found.body.pagination?.total, `searching for ${part}`).toBe(0);
      expect(found.body.data).toEqual([]);
    }
    // The row itself is still there to be found, by what a person would look for: it was a link.
    const byPath = await search("reservation-link");
    expect(byPath.body.pagination?.total).toBe(1);
    expect(byPath.body.data[0].body).toContain(MARKED_URL);
    expect(JSON.stringify(byPath.body)).not.toContain(token);
    const byPhone = await search("252610000001");
    expect(byPhone.body.pagination?.total).toBe(1);
    expect(JSON.stringify(byPhone.body)).not.toContain(token);
  });

  it("PLANTED: neither the message's own page nor the SMS list answers the token", async () => {
    await issue("SMS");
    await settle();
    const token = tokenIn(toHormuud[0]);
    const one = await call(getOutboundMessage, { params: { id: String(outboundRows()[0].id) } });
    expect(one.status, JSON.stringify(one.body)).toBe(200);
    expect(one.body.data.body).toContain(MARKED_URL);
    const sms = await call(listSmsMessages);
    expect(sms.status, JSON.stringify(sms.body)).toBe(200);
    expect(sms.body.data).toHaveLength(1);
    expect(sms.body.data[0].body).toContain(MARKED_URL);
    expect(JSON.stringify([one.body, sms.body])).not.toContain(token);
  });

  it("PLANTED: a provider that REFUSES and echoes the message back leaves no token in the failure, the stored answer, the link's reason or what staff are told", async () => {
    h.hormuud = async (input) => {
      toHormuud.push(input.message);
      throw new HormuudApiError(`Rejected: "${input.message}" is too long`, { ResponseCode: "205", ResponseMessage: `echo ${input.message}`, Data: { Description: input.message } } as never);
    };
    const out = await issue("SMS");
    await settle();
    expect(out.status, JSON.stringify(out.body)).toBe(502);
    const token = tokenIn(toHormuud[0]);
    expect(smsRows()[0]).toMatchObject({ status: "FAILED" });
    expect(String(smsRows()[0].failureReason)).toContain(MARKED_URL);
    expect(JSON.stringify(smsRows()[0].providerResponse)).toContain(MARKED_URL);
    expect(String(outboundRows()[0].error)).toContain(MARKED_URL);
    expect(String(h.db.all("reservationLink")[0].revokedReason)).toContain(RESERVATION_LINK_LOG_MARKER);
    expect(everythingKept([out.body])).not.toContain(token);
    // `error` is searched too.
    for (const part of fragments(token)) expect((await search(part)).body.pagination?.total, `searching for ${part}`).toBe(0);
  });
});

describe("a reservation link sent by WhatsApp", () => {
  it("PLANTED: the session is handed the real link; the stored row and the search are not", async () => {
    const out = await issue("WHATSAPP");
    await settle();
    expect(out.status, JSON.stringify(out.body)).toBe(201);
    expect(toWhatsApp).toHaveLength(1);
    const token = tokenIn(toWhatsApp[0]);
    expect(h.db.all("reservationLink")[0].tokenHash).toBe(hashReservationLinkToken(token));
    expect(toWhatsApp[0]).not.toContain(RESERVATION_LINK_LOG_MARKER);

    expect(outboundRows()).toHaveLength(1);
    expect(outboundRows()[0]).toMatchObject({ status: "SENT", channel: "WHATSAPP", relatedType: "RESERVATION_LINK" });
    expect(outboundRows()[0].body).toBe(toWhatsApp[0].replace(token, RESERVATION_LINK_LOG_MARKER));
    expect(everythingKept([out.body])).not.toContain(token);
    for (const part of fragments(token)) expect((await search(part)).body.pagination?.total, `searching for ${part}`).toBe(0);
    expect((await search("reservation-link")).body.pagination?.total).toBe(1);
  });

  it("PLANTED: a session that fails with the message in its error leaves no token behind", async () => {
    h.whatsapp = async (_session, _to, body) => {
      toWhatsApp.push(body);
      throw new Error(`Evaluation failed while sending: ${body}`);
    };
    const out = await issue("WHATSAPP");
    await settle();
    expect(out.status, JSON.stringify(out.body)).toBe(502);
    const token = tokenIn(toWhatsApp[0]);
    expect(outboundRows()[0]).toMatchObject({ status: "FAILED", channel: "WHATSAPP" });
    expect(String(outboundRows()[0].error)).toContain(MARKED_URL);
    expect(everythingKept([out.body])).not.toContain(token);
    for (const part of fragments(token)) expect((await search(part)).body.pagination?.total, `searching for ${part}`).toBe(0);
  });
});

describe("every other message through the same two senders", () => {
  const SECRET_LOOKING = "a".repeat(64);
  const ORDINARY = `Your rent receipt: https://web.example.test/reservation-link/${SECRET_LOOKING} and [one-time link, not kept in this log] too.`;

  it("PLANTED: is stored word for word and sent word for word - the senders redact only when the caller ASKS, never by the look of the text or by its kind", async () => {
    // The same kind as a link, and a body shaped like one, but the caller did not ask.
    await sendSmsLogged({ companyId: C, createdById: ADMIN, toPhoneRaw: "+252610000001", body: ORDINARY, relatedEntityType: "RESERVATION_LINK", relatedEntityId: hex(0x1) });
    await sendWhatsAppLogged({ companyId: C, sentById: ADMIN, scope: { type: "company", companyId: C }, to: "+252610000001", body: ORDINARY, relatedType: "INVOICE", relatedId: hex(0x2) });
    await settle();
    expect(toHormuud).toEqual([ORDINARY]);
    expect(toWhatsApp).toEqual([ORDINARY]);
    expect(smsRows().map((r) => r.body)).toEqual([ORDINARY]);
    expect(outboundRows().map((r) => r.body)).toEqual([ORDINARY, ORDINARY]);
    expect((await search(SECRET_LOOKING)).body.pagination?.total).toBe(2);
  });

  it("a failure of an ordinary message is stored as the provider gave it", async () => {
    h.hormuud = async () => {
      throw new HormuudApiError(`Rejected ${SECRET_LOOKING}`, { ResponseCode: "205", ResponseMessage: `echo ${SECRET_LOOKING}` } as never);
    };
    const out = await sendSmsLogged({ companyId: C, createdById: ADMIN, toPhoneRaw: "+252610000001", body: ORDINARY });
    await settle();
    expect(out).toMatchObject({ status: "FAILED", failureReason: `Rejected ${SECRET_LOOKING}` });
    expect(smsRows()[0]).toMatchObject({ failureReason: `Rejected ${SECRET_LOOKING}`, providerResponse: { ResponseCode: "205", ResponseMessage: `echo ${SECRET_LOOKING}` } });
    expect(outboundRows()[0]).toMatchObject({ error: `Rejected ${SECRET_LOOKING}`, body: ORDINARY });
  });
});

describe("what this does NOT do", () => {
  it("PINNED: a row already in the log keeps its token and is still found by searching for it - nothing here cleans history", async () => {
    const old = "b".repeat(64);
    h.db.seed("outboundMessage", {
      id: hex(0x01d),
      companyId: C,
      channel: "SMS",
      to: "252610000001",
      body: `Invented Homes: Ayaan, unit 7 is offered to you. See the terms: https://web.example.test/reservation-link/${old} This link reserves nothing.`,
      status: "SENT",
      relatedType: "RESERVATION_LINK",
      relatedId: hex(0x3),
      createdAt: new Date("2026-11-18T12:00:00Z"),
    });
    // A new link goes out and is redacted; the old row is not touched by it.
    await issue("SMS");
    await settle();
    const found = await search(old);
    expect(found.body.pagination?.total).toBe(1);
    expect(found.body.data[0].body).toContain(old);
  });
});
