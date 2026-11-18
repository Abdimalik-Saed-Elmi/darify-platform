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
const h = vi.hoisted(() => ({ client: null as unknown as import("@prisma/client").PrismaClient }));
vi.mock("@/lib/prisma", () => ({ default: new Proxy({}, { get: (_t, p) => (h.client as unknown as Record<string | symbol, unknown>)[p] }) }));

import type { LinkDelivery } from "./reservation-link-delivery";
import { consumeReservationLink, hashReservationLinkToken, issueReservationLink, listReservationLinks, readReservationLink, revokeReservationLink } from "./reservation-link.service";

const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "b19_pm_reservation_link_test";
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
});
