import { spawnSync } from "child_process";
import path from "path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";

/**
 * THE NAMED RESERVATION LINK ON A REAL mongod - FOR THE ONE THING THE IN-MEMORY CLIENT CANNOT SEE.
 *
 * A new link is written WITHOUT `usedAt` and `revokedAt`, so in the document those fields are
 * **missing, not null**. This repository already recorded, live, that on mongod `{ acceptedAt: null }`
 * did not match a missing field (user-invitation.service.ts, the STILL_OPEN comment); FakePrisma
 * matches null against a missing field, so with the link's filter cut down to `{ usedAt: null }`
 * every in-memory test stays green (plant P12 of the build report: 0 red).
 *
 * What that would mean here is not a subtle bug. A fresh row has no `usedAt`; the compare-and-set
 * that consumes a link would match no row; and staff recording a deposit against a link issued
 * minutes ago would be told "The reservation link has expired... send a new link". The whole feature
 * off, with a sentence that is not true. So:
 *   1. a row inserted RAW with both fields absent is stamped by the real consume and the real revoke;
 *   2. the reduced filter is shown to MISS that row on this mongod - the reason the `isSet: false`
 *      half exists, pinned, so that the day the driver's behaviour changes this says so;
 *   3. a row the service itself issued is shown to have the fields absent, and is consumed.
 *
 * MEASURED, NOT INHERITED (18 November 2026, @prisma/client 6.19.2, a local replica-set mongod): all
 * five cases pass, so on this version `{ usedAt: null }` really does miss an absent field. With the
 * service's filter cut to `{ usedAt: null }`, three of the five go red here, the first with exactly
 * the untrue sentence above. Proved twice, by two agents, on two databases.
 *
 * RE-MEASURED ON THE ALIGNED PAIR (24 November 2026, item I). The client was 6.19.2 but the CLI that
 * generated it was 6.12.0; both are now pinned to 6.19.2 exactly, query engine c2990dca. All eight
 * cases here pass on the aligned pair against a local replica-set mongod 8.2.5 - including case 2,
 * which is the pin on the driver: `{ usedAt: null }` still misses an absent field on 6.19.2's own
 * generator, so the `isSet: false` half is still load-bearing and not belt and braces. The same
 * eight were green on the skewed pair FIVE MINUTES EARLIER in the same session (03:23 and 03:28, from
 * the reports' own startTime fields; the first draft of this note said "an hour" and was wrong), so the
 * alignment changed no expectation in this file; it removed the reason the file's version line could not
 * be trusted. The five cases of the 18 November paragraph are these eight: three were added by
 * `4087f9d` on 21 November with the log and the redaction - counted, 5 then 8 - which is why the two
 * counts differ.
 *
 * What neither run can show is the pair it ran on: the JSON report has no field for a client or engine
 * version, so the versions above are a sentence and not a pin. Asserting `Prisma.prismaVersion` here
 * would put them in the report.
 *
 * WHAT A RED CASE 2 MEANS DEPENDS ON WHICH ASSERTION WENT RED, and an earlier version of this note
 * said flatly "if it goes red the hazard has gone, not the code" over all of them. That was wrong and
 * dangerous in the one direction that matters: a reader after a Prisma upgrade could have seen case 2
 * red, believed the hazard had lapsed, and deleted a safeguard that had just started failing. Case 2
 * asserts three different things:
 *
 *   - THE HAZARD. `count({ usedAt: null }) === 0`, the same for `revokedAt`, and the reduced
 *     `updateMany` changing 0 rows. Red here means the driver now matches an absent field with null,
 *     so the hazard has gone and the `isSet: false` half became belt and braces. Nothing is broken.
 *   - THE FIX. `count({ usedAt: { isSet: false } }) === 1` and the service's own `OR` matching 1. Red
 *     here means the filter has STOPPED matching an absent field - which is the live outage this whole
 *     file exists to prevent, and the code must change the same hour.
 *   - THE PREMISE. The raw document really having no `usedAt` key. Red here voids the file's reasoning
 *     rather than supporting either conclusion.
 *
 * Case 2 is deliberately insensitive to this repository's code and sensitive only to the driver -
 * which is what a pin should be, and which is why one sentence could not cover it. Shown empirically:
 * with the service's filter reduced, three service cases went red and case 2 stayed green.
 *
 * Runs only when TIER2_INDEX_TEST_URL is set, and only against 127.0.0.1, e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27243/?replicaSet=rs0&directConnection=true npx vitest run src/areas/pm/reservation/reservation-link.service.mongo.test.ts
 * It uses its own database (b19_pm_reservation_link_test): `prisma db push` once, then every
 * collection is emptied before each case. By pattern of reservation.service.mongo.test.ts beside it.
 */
const h = vi.hoisted(() => {
  process.env.FRONTEND_URL = "https://web.example.test";
  return { client: null as unknown as import("@prisma/client").PrismaClient, toHormuud: [] as string[], toWhatsApp: [] as string[] };
});
vi.mock("@/lib/prisma", () => ({ default: new Proxy({}, { get: (_t, p) => (h.client as unknown as Record<string | symbol, unknown>)[p] }) }));
// For the two cases at the end only (the log on a real mongod): the PROVIDERS are stood in for, and
// nothing else - the real logged senders write the real collections. The cases above them use a
// stand-in delivery and never reach these.
vi.mock("@/utils/sms-credentials-crypto", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  isSmsCryptoConfigured: () => true,
  decryptSmsSecret: () => "invented-password",
}));
vi.mock("@/services/sms/hormuud.client", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  sendHormuudSms: async (input: { message: string }) => {
    h.toHormuud.push(input.message);
    return { ResponseCode: "200", ResponseMessage: "SUCCESS", Data: { MessageID: "hormuud-1", Description: `queued: ${input.message}` } };
  },
  invalidateHormuudTokenCache: () => undefined,
}));
vi.mock("@/services/integration/whatsapp-web.service", () => ({
  sessionKeyFromScope: () => "company:c1",
  sendWhatsAppWebMessage: async (_session: string, _to: string, body: string) => void h.toWhatsApp.push(body),
  sendWhatsAppWebDocument: () => {
    throw new Error("no document is sent with a link");
  },
}));
vi.mock("@/services/integration/whatsapp-settings.helper", () => ({ buildWhatsAppHooks: () => ({}) }));

import type { Request, Response } from "express";
import { defaultLinkDelivery, RESERVATION_LINK_LOG_MARKER, type LinkDelivery } from "./reservation-link-delivery";
import { consumeReservationLink, hashReservationLinkToken, issueReservationLink, listReservationLinks, readReservationLink, revokeReservationLink } from "./reservation-link.service";
import { createReservation } from "./reservation.service";
import { listOutboundMessages } from "@/controller/admin/message/OutboundMessageController";
import { listSmsMessages } from "@/controller/admin/sms/SmsAdminController";
import { registerBooksModulePorts } from "@/routes/books-module-ports";

registerBooksModulePorts();

const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = process.env.RESERVATION_LINK_TEST_DB || "b19_pm_reservation_link_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);
const dbUrl = () => URL!.replace(/\/(\?|$)/, `/${DB}$1`);
const now = new Date("2026-11-07T09:00:00Z");
const hex = (n: number) => n.toString(16).padStart(24, "0");
const COLLECTION = "pm_reservation_links";

describe.skipIf(!local)("the named reservation link on a real mongod: absent is not null", () => {
  let prisma: PrismaClient;
  let C: string;
  let unit: string;
  let person: string;
  let staff: string;

  beforeAll(async () => {
    const root = path.resolve(__dirname, "..", "..", "..", "..");
    const push = spawnSync(process.execPath, [require.resolve("prisma/build/index.js"), "db", "push", "--skip-generate", "--accept-data-loss"], {
      cwd: root,
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, DATABASE_URL: dbUrl() },
      encoding: "utf8",
      timeout: 600_000,
    });
    if (push.status !== 0) throw new Error(`prisma db push failed: ${push.stderr || push.stdout}`);
    prisma = new PrismaClient({ datasources: { db: { url: dbUrl() } } });
    await prisma.$connect();
    h.client = prisma;
  }, 600_000);
  afterAll(async () => {
    if (prisma) {
      await prisma.$runCommandRaw({ dropDatabase: 1 });
      await prisma.$disconnect();
    }
  });
  beforeEach(async () => {
    const { cursor } = (await prisma.$runCommandRaw({ listCollections: 1, nameOnly: true })) as { cursor: { firstBatch: { name: string }[] } };
    for (const { name } of cursor.firstBatch) await prisma.$runCommandRaw({ delete: name, deletes: [{ q: {}, limit: 0 }] });
    const company = await prisma.company.create({
      data: { name: "Hamar Homes", phone: "+252610000000", email: "pm-link-test@example.invalid", country: "SO", city: "Mogadishu", currency: "USD", timezone: "Africa/Mogadishu" },
    });
    C = company.id;
    const building = (await prisma.building.create({ data: { companyId: C, name: "Waberi Heights" } as never })).id;
    unit = (await prisma.unit.create({ data: { companyId: C, buildingId: building, unitNumber: "305", floorNumber: 3 } })).id;
    person = (await prisma.person.create({ data: { companyId: C, name: "Ayaan Prospect", phone: "+252610000001", origin: "BACKFILL_TENANT" } })).id;
    staff = hex(0x57aff);
  }, 120_000);

  /** One link document written straight into the collection, with exactly the fields given. */
  async function insertRaw(id: string, token: string, extra: Record<string, unknown> = {}) {
    const oid = (v: string) => ({ $oid: v });
    const date = (d: Date) => ({ $date: d.toISOString() });
    await prisma.$runCommandRaw({
      insert: COLLECTION,
      documents: [
        {
          _id: oid(id),
          companyId: oid(C),
          unitId: oid(unit),
          personId: oid(person),
          tokenHash: hashReservationLinkToken(token),
          holdFrom: date(new Date("2026-11-20T00:00:00Z")),
          holdUntil: date(new Date("2026-11-25T00:00:00Z")),
          depositMinor: 20000,
          currency: "USD",
          sentTo: "+252610000001",
          channel: "SMS",
          expiresAt: date(new Date("2026-11-10T09:00:00Z")),
          createdAt: date(now),
          ...extra,
        },
      ],
    } as never);
  }

  /** The document as mongod holds it, so "absent" is read from the database and not from Prisma's nulls. */
  async function rawDoc(id: string): Promise<Record<string, unknown>> {
    const out = (await prisma.$runCommandRaw({ find: COLLECTION, filter: { _id: { $oid: id } } } as never)) as unknown as { cursor: { firstBatch: Record<string, unknown>[] } };
    return out.cursor.firstBatch[0];
  }

  const consume = (linkId: string, reservationId: string) =>
    consumeReservationLink(prisma as never, { companyId: C, linkId, reservationId, unitId: unit, personId: person, now });

  it("PLANTED: a row with usedAt and revokedAt ABSENT is consumed by the compare-and-set - and only once", async () => {
    const id = hex(0xa1);
    await insertRaw(id, "ab".repeat(32));
    const before = await rawDoc(id);
    expect("usedAt" in before).toBe(false);
    expect("revokedAt" in before).toBe(false);

    await consume(id, hex(0xe1));
    const row = await prisma.reservationLink.findUniqueOrThrow({ where: { id } });
    expect(row.usedAt).toEqual(now);
    expect(row.usedReservationId).toBe(hex(0xe1));

    await expect(consume(id, hex(0xe2))).rejects.toThrow("A reservation has already been recorded against this link. No deposit was taken.");
    expect((await prisma.reservationLink.findUniqueOrThrow({ where: { id } })).usedReservationId).toBe(hex(0xe1));
  });

  it("the reduced filter - { usedAt: null } alone - MISSES that row on this mongod, which is why the filter has an isSet half", async () => {
    const id = hex(0xa2);
    await insertRaw(id, "cd".repeat(32));
    // What plant P12 leaves behind: nothing matches, so nothing would ever be stamped.
    expect(await prisma.reservationLink.count({ where: { id, usedAt: null } })).toBe(0);
    expect(await prisma.reservationLink.count({ where: { id, revokedAt: null } })).toBe(0);
    const reduced = await prisma.reservationLink.updateMany({ where: { id, companyId: C, usedAt: null, revokedAt: null }, data: { usedAt: now } });
    expect(reduced.count).toBe(0);
    // And the two halves the service uses, each on its own and together.
    expect(await prisma.reservationLink.count({ where: { id, usedAt: { isSet: false } } })).toBe(1);
    expect(await prisma.reservationLink.count({ where: { id, OR: [{ usedAt: null }, { usedAt: { isSet: false } }] } })).toBe(1);
    expect(("usedAt" in (await rawDoc(id)))).toBe(false);
  });

  it("a row with both fields absent reads by its token, lists as OPEN and is revoked by the compare-and-set", async () => {
    const id = hex(0xa3);
    const token = "ef".repeat(32);
    await insertRaw(id, token);
    expect((await readReservationLink(prisma as never, token, now)).id).toBe(id);
    expect((await listReservationLinks({ companyId: C, unitId: unit, now }, prisma as never))[0]).toMatchObject({ id, status: "OPEN" });
    const revoked = await revokeReservationLink({ companyId: C, byUserId: staff, now, linkId: id, reason: "Quoted the wrong unit" }, prisma as never);
    expect(revoked.status).toBe("REVOKED");
    expect((await prisma.reservationLink.findUniqueOrThrow({ where: { id } })).revokedReason).toBe("Quoted the wrong unit");
    await expect(consume(id, hex(0xe3))).rejects.toThrow("The reservation link was withdrawn. No deposit was taken.");
  });

  it("a row with an explicit null in both fields is unused too: the other half of the filter", async () => {
    const id = hex(0xa4);
    await insertRaw(id, "01".repeat(32), { usedAt: null, usedReservationId: null, revokedAt: null, revokedReason: null });
    expect((await rawDoc(id)).usedAt).toBeNull();
    await consume(id, hex(0xe4));
    expect((await prisma.reservationLink.findUniqueOrThrow({ where: { id } })).usedReservationId).toBe(hex(0xe4));
  });

  it("a link the SERVICE issues is stored with the fields absent - the case above is the real one - and is consumed; a second issue withdraws the first", async () => {
    const sent: string[] = [];
    const delivery: LinkDelivery = {
      channelOff: async () => null,
      linkUrlOff: () => null,
      linkUrl: (token) => `https://web.example.test/reservation-link/${token}`,
      send: async (input) => {
        sent.push(input.body);
        return { accepted: true };
      },
    };
    const terms = { companyId: C, byUserId: staff, now, unitId: unit, personId: person, holdFrom: "2026-11-20", holdUntil: "2026-11-25", depositMinor: 20000, channel: "SMS" };
    const first = await issueReservationLink(terms, prisma as never, delivery);
    const stored = await rawDoc(first.id);
    expect("usedAt" in stored).toBe(false);
    expect("revokedAt" in stored).toBe(false);

    // The withdraw-before-create is the same filter: it must find the first link, absent fields and all.
    const second = await issueReservationLink({ ...terms, depositMinor: 30000 }, prisma as never, delivery);
    expect((await prisma.reservationLink.findUniqueOrThrow({ where: { id: first.id } })).revokedReason).toBe("Replaced by a newer link to the same person");
    expect(second.status).toBe("OPEN");

    await consume(second.id, hex(0xe5));
    expect((await prisma.reservationLink.findUniqueOrThrow({ where: { id: second.id } })).usedReservationId).toBe(hex(0xe5));
    const token = /reservation-link\/([0-9a-f]{64})/.exec(sent[1])![1];
    await expect(readReservationLink(prisma as never, token, now)).rejects.toThrow("This link is no longer valid.");
  });

  // ---------------------------------------------------------------------------------------------
  // The owner, 18 November 2026, 20:15 section 2: the two rulings that write to this database.
  // ---------------------------------------------------------------------------------------------

  it("PLANTED: a deposit that differs from the link's quote is RECORDED on this mongod, and the event's facts hold the quoted figures beside the recorded ones", async () => {
    await prisma.booksSettings.create({ data: { companyId: C, booksStartDate: new Date("2026-10-01T00:00:00Z") } });
    const bank = (await prisma.account.create({ data: { companyId: C, name: "Salaam Bank", balance: 1000 } })).id;
    const delivery: LinkDelivery = { channelOff: async () => null, linkUrlOff: () => null, linkUrl: (token) => `https://web.example.test/reservation-link/${token}`, send: async () => ({ accepted: true }) };
    const link = await issueReservationLink(
      { companyId: C, byUserId: staff, now, unitId: unit, personId: person, holdFrom: "2026-11-20", holdUntil: "2026-11-25", depositMinor: 20000, channel: "SMS" },
      prisma as never,
      delivery,
    );

    const reservation = await createReservation(
      { companyId: C, byUserId: null, now, unitId: unit, personId: person, holdFrom: "2026-11-21", holdUntil: "2026-11-26", depositMinor: 15000, moneyAccountId: bank, reservationLinkId: link.id },
      prisma as never,
    );

    expect(reservation).toMatchObject({ state: "HELD", depositMinor: 15000 });
    expect((await prisma.account.findUniqueOrThrow({ where: { id: bank } })).balance).toBe(1150);
    const entries = await prisma.journalEntry.findMany({ where: { companyId: C }, include: { lines: true } });
    expect(entries).toHaveLength(1);
    expect(entries[0].totalAmount).toBe(150);
    expect(entries[0].lines.reduce((sum, l) => sum + l.debit - l.credit, 0)).toBe(0);
    expect(await prisma.reservationLink.findUniqueOrThrow({ where: { id: link.id } })).toMatchObject({ usedAt: now, usedReservationId: reservation.id });

    const events = await prisma.reservationEvent.findMany({ where: { reservationId: reservation.id } });
    expect(events).toHaveLength(1);
    expect(events[0].facts).toMatchObject({
      effect: "RECEIVE",
      amountMinor: 15000,
      holdFrom: "2026-11-21T00:00:00.000Z",
      holdUntil: "2026-11-26T00:00:00.000Z",
      reservationLink: { id: link.id, quotedDepositMinor: 20000, quotedCurrency: "USD", quotedHoldFrom: "2026-11-20T00:00:00.000Z", quotedHoldUntil: "2026-11-25T00:00:00.000Z" },
    });
  }, 60_000);

  /** Every document of every collection of this database, as mongod holds it. */
  async function wholeDatabase(): Promise<string> {
    const { cursor } = (await prisma.$runCommandRaw({ listCollections: 1, nameOnly: true })) as { cursor: { firstBatch: { name: string }[] } };
    const out: unknown[] = [];
    for (const { name } of cursor.firstBatch) out.push(name, await prisma.$runCommandRaw({ find: name, filter: {}, batchSize: 1000 } as never));
    return JSON.stringify(out);
  }

  function staffGet(handler: unknown, query: Record<string, string> = {}) {
    let status = 200;
    let body = {} as { success?: boolean; data?: Array<{ body: string }>; pagination?: { total: number } };
    const res = {
      status(c: number) {
        status = c;
        return res;
      },
      json(b: typeof body) {
        body = b;
        return res;
      },
    };
    const req = { params: {}, query, body: {}, user: { id: staff, email: "admin@example.invalid", role: "ADMIN", companyId: C, name: "Admin" }, headers: {}, get: () => undefined };
    return Promise.resolve((handler as (q: Request, r: Response) => unknown)(req as unknown as Request, res as unknown as Response)).then(() => ({ status, body }));
  }

  it("PLANTED: THE LOG ON THIS mongod HOLDS NO TOKEN - the real senders, both channels, and the real staff search finds nothing; the person was sent the real link", async () => {
    h.toHormuud.length = 0;
    h.toWhatsApp.length = 0;
    const author = (await prisma.user.create({ data: { companyId: C, name: "Admin", email: "link-log-admin@example.invalid", password: "x", role: "ADMIN" } as never })).id;
    await prisma.companySmsSettings.create({ data: { companyId: C, username: "u", apiPasswordEncrypted: "enc", senderId: "INVENTED" } });
    const other = (await prisma.person.create({ data: { companyId: C, name: "Hodan Other", phone: "+252610000002", origin: "BACKFILL_TENANT" } })).id;
    const terms = { companyId: C, byUserId: author, now, unitId: unit, holdFrom: "2026-11-20", holdUntil: "2026-11-25", depositMinor: 20000 };
    const bySms = await issueReservationLink({ ...terms, personId: person, channel: "SMS" }, prisma as never, { ...defaultLinkDelivery, channelOff: async () => null });
    const byWhatsApp = await issueReservationLink({ ...terms, personId: other, channel: "WHATSAPP" }, prisma as never, { ...defaultLinkDelivery, channelOff: async () => null });
    // The mirror row is written without being awaited by the sender.
    for (let i = 0; i < 100 && (await prisma.outboundMessage.count({ where: { companyId: C } })) < 2; i++) await new Promise((r) => setTimeout(r, 50));

    // 1. Each person was sent the real link, and it opens.
    expect(h.toHormuud).toHaveLength(1);
    expect(h.toWhatsApp).toHaveLength(1);
    const tokens = [h.toHormuud[0], h.toWhatsApp[0]].map((m) => /https:\/\/web\.example\.test\/reservation-link\/([0-9a-f]{64})/.exec(m)![1]);
    expect((await readReservationLink(prisma as never, tokens[0], now)).id).toBe(bySms.id);
    expect((await readReservationLink(prisma as never, tokens[1], now)).id).toBe(byWhatsApp.id);

    // 2. The rows are there, read as sentences, and carry the marker where the token was.
    const stored = await prisma.outboundMessage.findMany({ where: { companyId: C }, orderBy: { createdAt: "asc" } });
    expect(stored.map((r) => [r.channel, r.status, r.relatedType])).toEqual([
      ["SMS", "SENT", "RESERVATION_LINK"],
      ["WHATSAPP", "SENT", "RESERVATION_LINK"],
    ]);
    expect(stored[0].body).toBe(h.toHormuud[0].replace(tokens[0], RESERVATION_LINK_LOG_MARKER));
    expect(stored[1].body).toBe(h.toWhatsApp[0].replace(tokens[1], RESERVATION_LINK_LOG_MARKER));
    const sms = await prisma.smsMessage.findMany({ where: { companyId: C } });
    expect(sms).toHaveLength(1);
    expect(sms[0].body).toBe(stored[0].body);
    // The provider echoed the message in its answer; the stored answer has the marker.
    expect(JSON.stringify(sms[0].providerResponse)).toContain(RESERVATION_LINK_LOG_MARKER);

    // 3. Nothing in the whole database holds either token - only their hashes, on the links.
    const everything = await wholeDatabase();
    for (const token of tokens) {
      expect(everything).not.toContain(token);
      expect(everything).toContain(hashReservationLinkToken(token));
    }

    // 4. Where staff read it: the search that could find a live token finds none, by the whole or a part.
    for (const token of tokens) {
      for (const part of [token, token.slice(0, 20), token.slice(-20), token.toUpperCase()]) {
        const found = await staffGet(listOutboundMessages, { search: part });
        expect(found.status, JSON.stringify(found.body)).toBe(200);
        expect(found.body.pagination?.total, `searching for ${part}`).toBe(0);
      }
    }
    const byPath = await staffGet(listOutboundMessages, { search: "reservation-link" });
    expect(byPath.body.pagination?.total).toBe(2);
    const smsList = await staffGet(listSmsMessages);
    expect(smsList.status, JSON.stringify(smsList.body)).toBe(200);
    expect(smsList.body.data).toHaveLength(1);
    for (const token of tokens) expect(JSON.stringify([byPath.body, smsList.body])).not.toContain(token);
  }, 120_000);

  it("PINNED: a row that was in the log before the redaction keeps its token and is still found by the staff search - history is not cleaned", async () => {
    const old = "9".repeat(64);
    await prisma.outboundMessage.create({
      data: { companyId: C, channel: "SMS", to: "252610000001", body: `See the terms: https://web.example.test/reservation-link/${old} This link reserves nothing.`, status: "SENT", relatedType: "RESERVATION_LINK", relatedId: hex(0x01d) },
    });
    const found = await staffGet(listOutboundMessages, { search: old });
    expect(found.body.pagination?.total).toBe(1);
    expect(found.body.data![0].body).toContain(old);
  }, 60_000);
});
