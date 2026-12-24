import http from "http";
import type { AddressInfo } from "net";
import { RequestMethod, type INestApplication } from "@nestjs/common";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * THE NAMED RESERVATION LINK, THROUGH ITS ROUTES (the owner, 18 November 2026, 15:25 section 1).
 *
 * The service test proves the rules. This file proves a CALLER is told - the lesson of
 * deposit-refund-route.b23.test.ts, whose pattern this follows: FakePrisma, the real handlers, a fake
 * Request and Response. Nothing between the handler and the database is replaced except the two
 * providers at the very end (Hormuud and the WhatsApp session), so the real delivery code - the
 * channel check and "only an accepted message counts" - runs here.
 *
 * The last block goes one step further out and drives the whole API over HTTP - the gateway, with NestJS
 * and the Express app behind it (ADR-060: NestJS serves the link's page) - because a rate limiter is
 * middleware and no handler-level call can see which limiter a route is behind.
 */
type SmsInput = { companyId: string; createdById: string; toPhoneRaw: string; body: string; relatedEntityType?: string; relatedEntityId?: string };
type WaInput = { companyId: string; to: string; body: string; scope: unknown; relatedType?: string; relatedId?: string };

const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "x".repeat(48);
  process.env.FRONTEND_URL = "https://web.example.test";
  return {
    db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
    cryptoOn: true,
    sms: null as unknown as (input: SmsInput) => Promise<{ smsMessageId: string; status: string; providerMessageId: string | null; failureReason: string | null }>,
    wa: null as unknown as (input: WaInput) => Promise<{ success: true } | { success: false; error: string }>,
    audits: [] as Array<Record<string, unknown>>,
    logged: [] as string[],
  };
});
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: (m: string) => void h.logged.push(String(m)), debug: () => undefined, success: () => undefined },
}));
vi.mock("@/controller/global/audit/AuditLogController", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  createAuditLog: async (row: Record<string, unknown>) => void h.audits.push(row),
}));
vi.mock("@/services/sms/sms-outbound.service", () => ({ sendSmsLogged: (input: SmsInput) => h.sms(input) }));
vi.mock("@/services/messaging/logged-send", () => ({ sendWhatsAppLogged: (input: WaInput) => h.wa(input) }));
vi.mock("@/utils/sms-credentials-crypto", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  isSmsCryptoConfigured: () => h.cryptoOn,
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { registerBooksModulePorts } from "@/routes/books-module-ports";
import { createPmReservationForUnit } from "@/controller/admin/lease/ReservationController";
import { issuePmReservationLinkForUnit, listPmReservationLinksForUnit, revokePmReservationLink } from "@/controller/admin/lease/ReservationLinkController";
import { viewReservationLink } from "@/controller/public/ReservationLinkPageController";
import { reservationHandlers } from "@/business/pm/reservation/reservations.module";
import { hashReservationLinkToken } from "@/business/pm/reservation/reservation-link.service";
import { defaultLinkDelivery, getReservationLinkUrl, reservationLinkUrlOff } from "@/business/pm/reservation/reservation-link-delivery";
import authRouter, { authLimiter, RESERVATION_LINK_LIMIT, reservationLinkLimiter } from "@/routes/authRoutes";

registerBooksModulePorts();

const hex = (n: number) => n.toString(16).padStart(24, "0");
const C = hex(0xc1);
const ADMIN = hex(0xad);
const BUILDING = hex(0xb1);
const OTHER_BUILDING = hex(0xb2);
const UNIT = hex(0x51);
const AYAAN = hex(0x9e5);
const HODAN = hex(0x9e6);
const CASH = hex(0xca58);

/** Tomorrow and after, so the dates are always ahead of the real clock these handlers read. */
const DAY = 24 * 60 * 60 * 1000;
const dayFromNow = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);
const HOLD_FROM = dayFromNow(10);
const HOLD_UNTIL = dayFromNow(15);

type Body = { success: boolean; data?: any; error?: unknown; code?: string; channel?: string };

function call(
  handler: unknown,
  opts: { params?: Record<string, string>; body?: Record<string, unknown>; user?: Record<string, unknown> | null; managerScope?: { companyId: string; buildingIds: string[] } } = {},
) {
  let status = 200;
  let body = {} as Body;
  const headers: Record<string, string> = {};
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
    set(name: string, value: string) {
      headers[name.toLowerCase()] = value;
      return res;
    },
  };
  const req = {
    params: opts.params ?? {},
    query: {},
    body: opts.body ?? {},
    baseUrl: "",
    originalUrl: "",
    ip: "127.0.0.1",
    user: opts.user === null ? undefined : (opts.user ?? { id: ADMIN, email: "admin@example.test", companyId: C, role: "ADMIN", name: "Admin" }),
    managerScope: opts.managerScope,
    socket: { remoteAddress: "127.0.0.1" },
    headers: {},
    get: () => undefined,
  };
  return Promise.resolve((handler as (q: Request, r: Response) => unknown)(req as unknown as Request, res as unknown as Response)).then(() => ({ status, body, headers }));
}

let smsSent: SmsInput[] = [];
let waSent: WaInput[] = [];

function world() {
  const db = new FakePrisma({ schema: true });
  h.db = db;
  h.cryptoOn = true;
  h.audits = [];
  h.logged = [];
  smsSent = [];
  waSent = [];
  h.sms = async (input) => {
    smsSent.push(input);
    return { smsMessageId: hex(0x5e5), status: "SENT", providerMessageId: "hormuud-1", failureReason: null };
  };
  h.wa = async (input) => {
    waSent.push(input);
    return { success: true };
  };
  let seq = 0x900000;
  db.nextId = () => (++seq).toString(16).padStart(24, "0");
  db.seed("company", { id: C, name: "Invented Homes", logo: "https://cdn.example.test/invented.png", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  db.seed("user", { id: ADMIN, companyId: C, role: "ADMIN", name: "Admin", email: "admin@example.test", password: "x", isActive: true, isDeleted: false });
  db.seed("booksSettings", { companyId: C, booksStartDate: new Date("2026-01-01T00:00:00Z"), chartVersion: 0, lastManualJournalNumber: 0 });
  db.seed("account", { id: CASH, companyId: C, name: "Cash box", balance: 5000, isDeleted: false, isActive: true });
  db.seed("building", { id: BUILDING, companyId: C, name: "Dayax", city: "Muqdisho", isDeleted: false, isActive: true });
  db.seed("unit", { id: UNIT, companyId: C, buildingId: BUILDING, unitNumber: "7", floorNumber: 2, unitType: "2+1", isDeleted: false });
  db.seed("person", { id: AYAAN, companyId: C, name: "Ayaan Invented", phone: "+252610000001", email: "ayaan@example.test", nationalId: "N-12345", origin: "BACKFILL_TENANT", isDeleted: false });
  db.seed("person", { id: HODAN, companyId: C, name: "Hodan Elsewhere", phone: "+252610000002", origin: "BACKFILL_TENANT", isDeleted: false });
  // Somebody else's tenancy and ownership of the same Unit: none of it may ever reach the public page.
  db.seed("tenant", { companyId: C, personId: HODAN, displayName: "Hodan Elsewhere", isActive: true, isDeleted: false });
  // Both channels on.
  db.seed("companySmsSettings", { companyId: C, username: "u", apiPasswordEncrypted: "enc", senderId: "INVENTED" });
  db.seed("companyWhatsAppSettings", { companyId: C, connectionMode: "web", enabled: true, webStatus: "ready" });
  return db;
}

const links = () => h.db.all("reservationLink");
const cash = () => (h.db.all("account").find((a) => a.id === CASH)?.balance as number) ?? 0;
const terms = { personId: AYAAN, holdFrom: HOLD_FROM, holdUntil: HOLD_UNTIL, depositMinor: 20000, channel: "SMS" };
const issue = (body: Record<string, unknown> = {}, opts: Parameters<typeof call>[1] = {}) =>
  call(issuePmReservationLinkForUnit, { params: { unitId: UNIT }, body: { ...terms, ...body }, ...opts });
const tokenIn = (text: string) => /reservation-link\/([0-9a-f]{64})/.exec(text)![1];
const view = (token: string) => call(viewReservationLink, { params: { token }, user: null });
const reserve = (body: Record<string, unknown> = {}) =>
  call(createPmReservationForUnit, { params: { unitId: UNIT }, body: { personId: AYAAN, holdFrom: HOLD_FROM, holdUntil: HOLD_UNTIL, depositMinor: 20000, moneyAccountId: CASH, ...body } });

beforeEach(() => {
  world();
});

describe("POST /admin/units/:unitId/reservations/links", () => {
  it("sends the link by SMS, answers 201 without the token, and writes an audit row without it", async () => {
    const out = await issue();
    expect(out.status, JSON.stringify(out.body)).toBe(201);
    expect(smsSent).toHaveLength(1);
    expect(smsSent[0]).toMatchObject({ companyId: C, createdById: ADMIN, toPhoneRaw: "+252610000001", relatedEntityType: "RESERVATION_LINK", relatedEntityId: out.body.data.id });
    const token = tokenIn(smsSent[0].body);
    expect(smsSent[0].body).toContain(`https://web.example.test/reservation-link/${token}`);
    expect(smsSent[0].body.startsWith("Invented Homes: Ayaan, unit 7 at Dayax")).toBe(true);
    expect(smsSent[0].body).toMatch(/and ends \d{4}-\d{2}-\d{2} at \d{2}:\d{2}\.$/);
    expect(smsSent[0].body).not.toContain("UTC");

    expect(links()).toHaveLength(1);
    expect(links()[0].tokenHash).toBe(hashReservationLinkToken(token));
    for (const text of [JSON.stringify(out.body), JSON.stringify(h.audits), JSON.stringify(links())]) {
      expect(text).not.toContain(token);
    }
    expect(JSON.stringify(out.body)).not.toContain(String(links()[0].tokenHash));
    expect(JSON.stringify(h.audits)).not.toContain(String(links()[0].tokenHash));
    expect(out.body.data).toMatchObject({ status: "OPEN", channel: "SMS", sentTo: "+252610000001", depositMinor: 20000, currency: "USD" });

    expect(h.audits).toHaveLength(1);
    expect(h.audits[0]).toMatchObject({ action: "CREATE", entityType: "RESERVATION_LINK", entityId: out.body.data.id, companyId: C, userId: ADMIN });
    // It reserved nothing and moved no money.
    expect(h.db.all("reservation")).toHaveLength(0);
    expect(cash()).toBe(5000);
  });

  it("sends by WhatsApp through the company's own session when that is the channel", async () => {
    const out = await issue({ channel: "WHATSAPP" });
    expect(out.status, JSON.stringify(out.body)).toBe(201);
    expect(smsSent).toHaveLength(0);
    expect(waSent).toHaveLength(1);
    expect(waSent[0]).toMatchObject({ companyId: C, to: "+252610000001", scope: { type: "company", companyId: C }, relatedType: "RESERVATION_LINK" });
  });

  it("PLANTED: SMS that is off is refused BY NAME - 409 CHANNEL_OFF, naming SMS - with no link made, nothing sent and no audit row", async () => {
    h.db.all("companySmsSettings").splice(0);
    const out = await issue();
    expect(out.status, JSON.stringify(out.body)).toBe(409);
    expect(out.body).toEqual({
      success: false,
      error: "SMS is off for this company (SMS is not configured), so no link was made and nothing was sent. WhatsApp is on and can be used instead.",
      code: "CHANNEL_OFF",
      channel: "SMS",
    });
    expect(links()).toHaveLength(0);
    expect(smsSent).toHaveLength(0);
    expect(waSent).toHaveLength(0);
    expect(h.audits).toHaveLength(0);
  });

  it.each([
    ["never connected", () => void h.db.all("companyWhatsAppSettings").splice(0), "WhatsApp is not connected"],
    ["switched off", () => void (h.db.all("companyWhatsAppSettings")[0].enabled = false), "WhatsApp is switched off"],
    ["disconnected", () => void (h.db.all("companyWhatsAppSettings")[0].webStatus = "disconnected"), "WhatsApp is not connected"],
  ])("PLANTED: WhatsApp that is %s is refused by name, and never falls back to SMS on its own", async (_name, arrange, why) => {
    arrange();
    const out = await issue({ channel: "WHATSAPP" });
    expect(out.status, JSON.stringify(out.body)).toBe(409);
    expect(out.body.code).toBe("CHANNEL_OFF");
    expect(out.body.channel).toBe("WHATSAPP");
    expect(out.body.error).toBe(`WhatsApp is off for this company (${why}), so no link was made and nothing was sent. SMS is on and can be used instead.`);
    expect(links()).toHaveLength(0);
    expect(smsSent).toHaveLength(0);
    expect(waSent).toHaveLength(0);
  });

  it("SMS with no server key is off too, and says so", async () => {
    h.cryptoOn = false;
    const out = await issue();
    expect(out.status).toBe(409);
    expect(String(out.body.error)).toContain("SMS is off for this company (SMS is not set up on this server)");
  });

  it("PLANTED: a message the provider did not accept is 502 LINK_NOT_SENT, the link is withdrawn, and it cannot be opened", async () => {
    let body = "";
    h.sms = async (input) => {
      body = input.body;
      return { smsMessageId: hex(0x5e5), status: "FAILED", providerMessageId: null, failureReason: "Hormuud: invalid destination" };
    };
    const out = await issue();
    expect(out.status, JSON.stringify(out.body)).toBe(502);
    expect(out.body.code).toBe("LINK_NOT_SENT");
    expect(out.body.channel).toBe("SMS");
    expect(String(out.body.error)).toContain("Hormuud: invalid destination");
    expect(links()).toHaveLength(1);
    expect(links()[0].revokedAt).toBeInstanceOf(Date);
    expect(h.audits).toHaveLength(0);
    expect((await view(tokenIn(body))).status).toBe(404);
  });

  it("a WhatsApp send that failed is the same: 502, withdrawn", async () => {
    h.wa = async () => ({ success: false, error: "session closed" });
    const out = await issue({ channel: "WHATSAPP" });
    expect(out.status).toBe(502);
    expect(String(out.body.error)).toContain("session closed");
    expect(links()[0].revokedAt).toBeInstanceOf(Date);
  });

  describe("this server's public web address", () => {
    const set = process.env.FRONTEND_URL;
    const mode = process.env.NODE_ENV;
    afterEach(() => {
      process.env.FRONTEND_URL = set;
      process.env.NODE_ENV = mode;
    });

    it("PLANTED: with FRONTEND_URL unset the issue is 503 LINK_URL_NOT_SET, by name - no link, no message, no localhost on anybody's phone", async () => {
      delete process.env.FRONTEND_URL;
      // The fallback the rest of the system uses would have answered, and that is the point.
      process.env.NEXTAUTH_URL = "http://localhost:3000";
      const out = await issue();
      delete process.env.NEXTAUTH_URL;
      expect(out.status, JSON.stringify(out.body)).toBe(503);
      expect(out.body).toEqual({
        success: false,
        error: "A link cannot be sent from this server: FRONTEND_URL is not set, so the link would point at localhost. No link was made and nothing was sent.",
        code: "LINK_URL_NOT_SET",
      });
      expect(links()).toHaveLength(0);
      expect(smsSent).toHaveLength(0);
      expect(h.audits).toHaveLength(0);
    });

    it("PLANTED: in production a FRONTEND_URL that is this machine is refused the same way; the helper has no fallback", async () => {
      process.env.NODE_ENV = "production";
      process.env.FRONTEND_URL = "http://localhost:3000";
      expect(reservationLinkUrlOff()).toBe("FRONTEND_URL points at this machine (localhost)");
      expect((await issue()).status).toBe(503);
      expect(smsSent).toHaveLength(0);
      process.env.FRONTEND_URL = "https://homes.example.test/";
      expect(reservationLinkUrlOff()).toBeNull();
      expect(getReservationLinkUrl("ab".repeat(32))).toBe(`https://homes.example.test/reservation-link/${"ab".repeat(32)}`);
      delete process.env.FRONTEND_URL;
      expect(() => getReservationLinkUrl("ab".repeat(32))).toThrow("FRONTEND_URL is not set");
    });
  });

  it("PLANTED: the channel check reads the client it was GIVEN, not the global one", async () => {
    // The global client (this world) has both channels on; the one handed in has neither.
    const elsewhere = new FakePrisma({ schema: true });
    const given = elsewhere.asGlobalClient as never;
    expect(await defaultLinkDelivery.channelOff(given, C, "WHATSAPP")).toBe("WhatsApp is not connected");
    expect(await defaultLinkDelivery.channelOff(given, C, "SMS")).toBe("SMS is not configured");
    expect(await defaultLinkDelivery.channelOff(h.db.asGlobalClient as never, C, "WHATSAPP")).toBeNull();
    expect(await defaultLinkDelivery.channelOff(h.db.asGlobalClient as never, C, "SMS")).toBeNull();
  });

  it("the service's refusals reach the caller as 400 with their own words, not as a 500", async () => {
    const out = await issue({ personId: hex(0xdead) });
    expect(out.status).toBe(400);
    expect(out.body.error).toBe("The prospective tenant was not found");
    const none = await issue({ depositMinor: -1 });
    expect(none.status).toBe(400);
    expect(none.body.error).toBe("The holding deposit must be a whole, positive amount in minor units (cents)");
    expect(links()).toHaveLength(0);
  });

  it("PLANTED: a Unit outside Property Management is 409 UNIT_NOT_IN_PROPERTY_MANAGEMENT, by name", async () => {
    h.db.seed("pmBuildingAttachment", { companyId: C, buildingId: BUILDING, effectiveFrom: new Date("2026-01-01T00:00:00Z"), effectiveTo: null, openSlot: "OPEN" });
    const out = await issue();
    expect(out.status, JSON.stringify(out.body)).toBe(409);
    expect(out.body.code).toBe("UNIT_NOT_IN_PROPERTY_MANAGEMENT");
    expect(out.body.error).toBe("Unit 7 is not in Property Management for the days of this hold, so it cannot be offered to a tenant. No link was made.");
    expect(links()).toHaveLength(0);
  });

  it("PLANTED: a manager of another Building is refused at the route (403), and the service refuses a scoped user the route let through (layer 4, answered as not found)", async () => {
    const manager = { id: ADMIN, email: "m@example.test", companyId: C, role: "MANAGER", name: "M", buildingIds: [OTHER_BUILDING] };
    const atRoute = await issue({}, { user: manager, managerScope: { companyId: C, buildingIds: [OTHER_BUILDING] } });
    expect(atRoute.status).toBe(403);
    expect(atRoute.body.code).toBe("BUILDING_ACCESS_DENIED");
    // No managerScope on the request (a job, or a route that forgot the middleware): layer 4 in the service still refuses.
    const inService = await issue({}, { user: manager });
    expect(inService.status, JSON.stringify(inService.body)).toBe(404);
    expect(inService.body.code).toBe("RECORD_NOT_IN_SCOPE");
    expect(links()).toHaveLength(0);
    expect(smsSent).toHaveLength(0);
  });

  it("another company's Unit is 404", async () => {
    const out = await issue({}, { user: { id: ADMIN, email: "x@example.test", companyId: hex(0xc2), role: "ADMIN" } });
    expect(out.status).toBe(404);
    expect(links()).toHaveLength(0);
  });
});

describe("GET /auth/reservation-link/:token (public, no login)", () => {
  it("PLANTED: shows the client company's name and logo, the Unit, the quoted terms and the first name - and no one's anything else", async () => {
    const made = await issue();
    const token = tokenIn(smsSent[0].body);
    const out = await view(token);
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(out.headers["cache-control"]).toBe("no-store");
    expect(out.body.data).toEqual({
      company: { name: "Invented Homes", logo: "https://cdn.example.test/invented.png" },
      firstName: "Ayaan",
      unit: { unitNumber: "7", unitType: "2+1", floorNumber: 2, rooms: null, bathrooms: null, sizeSqm: null, imageUrl: null, buildingName: "Dayax", city: "Muqdisho" },
      terms: { holdFrom: HOLD_FROM, holdUntil: HOLD_UNTIL, depositMinor: 20000, currency: "USD" },
      expiresAt: made.body.data.expiresAt.toISOString(),
      /*
       * The expiry in the company's own words as well as the instant (18 November 2026, from the
       * review of the fix round). The SMS already quoted its end on the company's clock; sending only
       * the UTC instant here let the page render it in the PHONE's zone, so the two client-facing
       * surfaces could name different end times for the same offer.
       *
       * The SHAPE is asserted here and the exact string at the service level, where the clock is
       * frozen: this route test runs against the real clock, so the minute moves. What this case
       * exists to pin is that the SET of fields is exactly this and no wider - which is why it
       * refused the landing when the two fields were added, and why the pattern is spelled out rather
       * than read back from the response under test.
       */
      expiresAtLocal: expect.stringMatching(/^\d{4}-\d{2}-\d{2} at \d{2}:\d{2}$/),
      timezone: "Africa/Mogadishu",
    });
    const text = JSON.stringify(out.body);
    // Not the named person's surname, phone, e-mail or id number; not the other person; no record id; not us.
    for (const secret of ["Invented\"", "+2526", "ayaan@example.test", "N-12345", "Hodan", "Elsewhere", String(links()[0].tokenHash), token]) {
      expect(text.replace('"name":"Invented Homes"', ""), secret).not.toContain(secret);
    }
    expect(text).not.toMatch(/[0-9a-f]{24}/);
    expect(text).not.toMatch(/sukaan/i);
  });

  it("PLANTED: unknown, malformed, expired, revoked and used are the SAME answer - one status, one body - and the reason is only in our log", async () => {
    // expired
    await issue();
    const expiredToken = tokenIn(smsSent[0].body);
    links()[0].expiresAt = new Date(Date.now() - 1000);
    // revoked
    await issue({ personId: HODAN });
    const revokedToken = tokenIn(smsSent[1].body);
    const revoked = await call(revokePmReservationLink, { params: { linkId: String(links()[1].id) }, body: { reason: "Quoted the wrong unit" } });
    expect(revoked.status, JSON.stringify(revoked.body)).toBe(200);
    // used
    await issue();
    const usedToken = tokenIn(smsSent[2].body);
    const reserved = await reserve({ reservationLinkId: String(links()[2].id) });
    expect(reserved.status, JSON.stringify(reserved.body)).toBe(201);

    h.logged = [];
    const answers = [await view("f".repeat(64)), await view("not-a-token"), await view(expiredToken), await view(revokedToken), await view(usedToken)];
    for (const a of answers) {
      expect(a.status).toBe(404);
      expect(a.body).toEqual({ success: false, error: "This link is no longer valid. Ask whoever sent it to you for a new one.", code: "RESERVATION_LINK_NOT_VALID" });
      expect(a.headers["cache-control"]).toBe("no-store");
    }
    expect(h.logged).toEqual([
      "[RESERVATION_LINK] refused a view: NOT_FOUND",
      "[RESERVATION_LINK] refused a view: NOT_FOUND",
      "[RESERVATION_LINK] refused a view: EXPIRED",
      "[RESERVATION_LINK] refused a view: REVOKED",
      "[RESERVATION_LINK] refused a view: USED",
    ]);
  });

  it("viewing changes nothing: the link is still open after it is opened, however often", async () => {
    await issue();
    const token = tokenIn(smsSent[0].body);
    const before = JSON.stringify(links());
    for (let i = 0; i < 3; i++) expect((await view(token)).status).toBe(200);
    expect(JSON.stringify(links())).toBe(before);
    expect(h.db.all("reservation")).toHaveLength(0);
  });
});

describe("GET /admin/units/:unitId/reservations/links and POST /admin/reservations/links/:linkId/revoke", () => {
  it("lists the Unit's links without the token's hash, and a revoke is audited and kills the page", async () => {
    await issue();
    const token = tokenIn(smsSent[0].body);
    const listed = await call(listPmReservationLinksForUnit, { params: { unitId: UNIT } });
    expect(listed.status).toBe(200);
    expect(listed.body.data).toHaveLength(1);
    expect(listed.body.data[0].status).toBe("OPEN");
    expect(JSON.stringify(listed.body)).not.toContain(String(links()[0].tokenHash));

    h.audits = [];
    const id = String(links()[0].id);
    const noReason = await call(revokePmReservationLink, { params: { linkId: id }, body: {} });
    expect(noReason.status).toBe(400);
    expect(noReason.body.error).toBe("Give the reason the link is withdrawn");
    const out = await call(revokePmReservationLink, { params: { linkId: id }, body: { reason: "The unit was let to someone else" } });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(out.body.data).toMatchObject({ status: "REVOKED", revokedReason: "The unit was let to someone else" });
    expect(h.audits).toHaveLength(1);
    expect(h.audits[0]).toMatchObject({ action: "UPDATE", entityType: "RESERVATION_LINK", entityId: id, userId: ADMIN });
    expect(links()).toHaveLength(1);
    expect((await view(token)).status).toBe(404);

    const again = await call(revokePmReservationLink, { params: { linkId: id }, body: { reason: "again" } });
    expect(again.status).toBe(409);
    expect(h.audits).toHaveLength(1);
  });

  it("a manager of another Building cannot list or revoke", async () => {
    await issue();
    const manager = { id: ADMIN, email: "m@example.test", companyId: C, role: "MANAGER", name: "M", buildingIds: [OTHER_BUILDING] };
    const listed = await call(listPmReservationLinksForUnit, { params: { unitId: UNIT }, user: manager });
    expect([listed.status, listed.body.code]).toEqual([404, "RECORD_NOT_IN_SCOPE"]);
    const out = await call(revokePmReservationLink, { params: { linkId: String(links()[0].id) }, body: { reason: "x" }, user: manager });
    expect([out.status, out.body.code]).toEqual([404, "RECORD_NOT_IN_SCOPE"]);
    expect(links()[0].revokedAt ?? null).toBeNull();
  });
});

describe("POST /admin/units/:unitId/reservations with reservationLinkId", () => {
  it("PLANTED: recording the deposit consumes the link, and a second deposit naming it is 400 with the reason and takes nothing", async () => {
    await issue();
    const id = String(links()[0].id);
    const first = await reserve({ reservationLinkId: id });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(links()[0].usedReservationId).toBe(first.body.data.id);
    expect(links()[0].usedAt).toBeInstanceOf(Date);
    expect(cash()).toBe(5200);
    expect(h.audits.at(-1)).toMatchObject({ entityType: "RESERVATION", metadata: { reservationLinkId: id } });

    // The first hold is settled so the Unit is free again; only the link stands in the way now.
    h.db.all("reservation")[0].state = "REFUNDED";
    const second = await reserve({ reservationLinkId: id });
    expect(second.status, JSON.stringify(second.body)).toBe(400);
    expect(second.body.error).toBe("A reservation has already been recorded against this link. No deposit was taken.");
    expect(h.db.all("reservation")).toHaveLength(1);
    expect(cash()).toBe(5200);
    expect(links()[0].usedReservationId).toBe(first.body.data.id);
  });

  it("a deposit with no link is recorded exactly as before", async () => {
    const out = await reserve();
    expect(out.status, JSON.stringify(out.body)).toBe(201);
    expect(cash()).toBe(5200);
    expect(h.audits.at(-1)).toMatchObject({ entityType: "RESERVATION", metadata: { module: "admin-reservations", unitId: UNIT } });
    expect((h.audits.at(-1)!.metadata as Record<string, unknown>).reservationLinkId).toBeUndefined();
  });
});

describe("the public route's own rate limit, over HTTP through the gateway that ships", () => {
  let gateway: INestApplication;
  let server: http.Server;
  const base = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/auth`;
  beforeAll(async () => {
    const { createLegacyExpressApp } = await import("@/legacy-express-app");
    const { createGateway } = await import("@/gateway/create-gateway");
    gateway = await createGateway(createLegacyExpressApp().app as never, { logger: false });
    server = http.createServer(gateway.getHttpAdapter().getInstance()).listen(0);
  }, 180_000);
  afterAll(async () => {
    server?.close();
    await gateway?.close();
  });

  type Layer = { route?: { path: string; stack: Array<{ handle: unknown }> } };
  const express4 = (authRouter as unknown as { stack: Layer[] }).stack.flatMap((l) => (l.route ? [l.route] : []));

  it("PLANTED: the page is one GET behind its OWN limiter - not the one sign-in is behind - and nothing else answers on that path", async () => {
    // What the real binder puts in front of the page (ADR-060): its own limiter and nothing else.
    const { reservationsBinder } = await import("@/routes/nest/binders/reservations");
    const { signInBinder } = await import("@/routes/nest/binders/sign-in");
    const boundBy = (binder: { bind(ctx: never): void }) => {
      const bound: Array<{ path: string; method: number; guards: unknown }> = [];
      const consumer = { apply: (guards: unknown) => ({ forRoutes: (...routes: Array<{ path: string; method: number }>) => routes.forEach((r) => bound.push({ ...r, guards })) }) };
      binder.bind({ adminChain: [], chains: {}, legacyChain: (guards: unknown) => guards, gateway: { use: () => undefined }, consumer } as never);
      return bound;
    };
    const mine = boundBy(reservationsBinder).filter((r) => r.path.includes("/reservation-link"));
    expect(mine).toEqual([{ path: "api/v1/auth/reservation-link/:token", method: RequestMethod.GET, guards: [reservationLinkLimiter] }]);
    expect(reservationHandlers.viewReservationLink).toBe(viewReservationLink);
    expect(express4.filter((r) => r.path.startsWith("/reservation-link"))).toEqual([]);
    // Sign-in, which NestJS serves too, is behind its own limiter, and that is another one.
    const login = boundBy(signInBinder).filter((r) => r.path === "api/v1/auth/login");
    expect(login).toEqual([{ path: "api/v1/auth/login", method: RequestMethod.POST, guards: [authLimiter] }]);
    expect(login[0].guards).not.toContain(reservationLinkLimiter);
    expect(authLimiter).not.toBe(reservationLinkLimiter);
    expect(RESERVATION_LINK_LIMIT).toEqual({ windowMs: 15 * 60 * 1000, max: 60, prefix: "rl:reslink:" });
  });

  it("a token that does not decode fails before the page's own limiter: only the API's general limit counts it", async () => {
    const out = await fetch(`${base()}/reservation-link/%E0%A4%A`);
    expect(out.status).toBe(500);
    expect(out.headers.get("ratelimit-limit")).toBe("100");
  });

  it("PLANTED: sixty views pass, the sixty-first is 429, and sign-in from the same address is not spent by any of them", async () => {
    const url = `${base()}/reservation-link/${"e".repeat(64)}`;
    const statuses: number[] = [];
    for (let i = 0; i < 61; i++) statuses.push((await fetch(url)).status);
    // Past ten, which is where sign-in's limiter would have stopped a prospect.
    expect(statuses.slice(0, 60).every((s) => s === 404), JSON.stringify(statuses)).toBe(true);
    expect(statuses[60]).toBe(429);
    const limited = await fetch(url);
    expect(limited.headers.get("ratelimit-limit")).toBe("60");
    expect(await limited.json()).toMatchObject({ success: false, code: "RATE_LIMIT_EXCEEDED" });

    const login = await fetch(`${base()}/login`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect(login.status).not.toBe(429);
  });

  it("there is no public write: POST, PUT and DELETE on the link's path are not routes", async () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const out = await fetch(`${base()}/reservation-link/${"e".repeat(64)}`, { method });
      expect(out.status, method).toBe(404);
    }
    expect(links()).toHaveLength(0);
  });
});
