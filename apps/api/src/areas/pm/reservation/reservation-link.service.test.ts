import { describe, expect, it, vi } from "vitest";

// The receipt counter and the default delivery use the global client, so it points at this test's fake.
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({ default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }) }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { RecordNotInScope } from "@/areas/platform/access/access-refusal";
import { registerBooksModulePorts } from "@/routes/books-module-ports";
import { runCreateLeaseTransaction } from "@/services/lease.service";
import { createReservation, refundReservation, type PmDb } from "./reservation.service";
import { ReservationRuleError } from "./reservation-rules";
import type { LinkChannel, LinkDelivery } from "./reservation-link-delivery";
import {
  consumeReservationLink,
  hashReservationLinkToken,
  issueReservationLink,
  listReservationLinks,
  moveInDayStart,
  quotedByReservationLink,
  readReservationLink,
  RESERVATION_LINK_NOT_VALID,
  RESERVATION_LINK_TTL_HOURS,
  ReservationLinkChanged,
  ReservationLinkChannelOff,
  reservationLinkExpiry,
  ReservationLinkNotSent,
  ReservationLinkNotValid,
  reservationLinkPage,
  ReservationLinkUrlNotSet,
  revokeReservationLink,
} from "./reservation-link.service";

registerBooksModulePorts();

/**
 * The named-link reservation offer (the owner, 18 November 2026, 15:25 section 1) on the in-memory
 * client. What each case is FOR is in its name; the ones marked PLANTED were watched going red with
 * their rule taken away (the plants and their results are in the build report).
 *
 * What this file cannot prove: that `{ usedAt: null }` alone misses an ABSENT field on a real mongod.
 * FakePrisma matches null against a missing field, so the `isSet: false` half of the filter is
 * exercised here but not proved here; the invitation's live-Mongo suite is what found that rule.
 */
const C = "c0000000000000000000000c";
const OTHER_C = "c0000000000000000000000d";
const BUILDING = "b00000000000000000000001";
const BUILDING2 = "b00000000000000000000002";
const UNIT = "a00000000000000000000001";
const UNIT2 = "a00000000000000000000002";
const AYAAN = "d00000000000000000000001";
const HODAN = "d00000000000000000000002";
const SELF = "d00000000000000000000003";
const GONE = "d00000000000000000000004";
const FOREIGN = "d00000000000000000000005";
const BANK = "e00000000000000000000001";
const HODAN_TENANT = "e10000000000000000000002";
const STAFF = "f00000000000000000000001";
const now = new Date("2026-11-07T09:00:00Z");
const HOUR = 60 * 60 * 1000;
const later = (hours: number) => new Date(now.getTime() + hours * HOUR);

type Sent = { channel: LinkChannel; to: string; body: string; linkId: string };

function setup() {
  const fake = new FakePrisma({ schema: true });
  h.db = fake;
  let seq = 0x700000;
  fake.nextId = () => (++seq).toString(16).padStart(24, "0");
  fake.seed("company", { id: C, currency: "USD", name: "Hamar Homes", logo: "https://cdn.example.test/hamar.png", timezone: "Africa/Mogadishu", isDeleted: false });
  fake.seed("company", { id: OTHER_C, currency: "USD", name: "Other Lettings", email: "other@example.test", isDeleted: false });
  fake.seed("booksSettings", { companyId: C, booksStartDate: new Date("2026-10-01T00:00:00Z"), chartVersion: 0, lastManualJournalNumber: 0 });
  fake.seed("account", { id: BANK, companyId: C, name: "Salaam Bank", balance: 1000, isDeleted: false, isActive: true });
  fake.seed("building", { id: BUILDING, companyId: C, name: "Waberi Heights", city: "Muqdisho", isDeleted: false });
  fake.seed("building", { id: BUILDING2, companyId: C, name: "Dayax", isDeleted: false });
  fake.seed("unit", { id: UNIT, companyId: C, buildingId: BUILDING, unitNumber: "305", floorNumber: 3, unitType: "2+1", rooms: 3, isDeleted: false });
  fake.seed("unit", { id: UNIT2, companyId: C, buildingId: BUILDING2, unitNumber: "12", floorNumber: 1, isDeleted: false });
  fake.seed("person", { id: AYAAN, companyId: C, name: "Ayaan Prospect", phone: "+252610000001", origin: "BACKFILL_TENANT", isDeleted: false });
  fake.seed("person", { id: HODAN, companyId: C, name: "Hodan Other", phone: "+252610000002", origin: "BACKFILL_TENANT", isDeleted: false });
  fake.seed("tenant", { id: HODAN_TENANT, companyId: C, personId: HODAN, displayName: "Hodan Other", isActive: true, isDeleted: false });
  fake.seed("rentalProfile", { companyId: C, unitId: UNIT, status: "AVAILABLE" });
  fake.seed("person", { id: SELF, companyId: C, name: "Hamar Homes", origin: "BACKFILL_TENANT", isCompanySelf: true, isDeleted: false });
  fake.seed("person", { id: GONE, companyId: C, name: "Gone Person", phone: "+252610000004", origin: "BACKFILL_TENANT", isDeleted: true });
  fake.seed("person", { id: FOREIGN, companyId: OTHER_C, name: "Foreign Person", phone: "+252610000005", origin: "BACKFILL_TENANT", isDeleted: false });
  const db = fake.asGlobalClient as unknown as PmDb;

  const sent: Sent[] = [];
  const state = {
    off: {} as Partial<Record<LinkChannel, string>>,
    refuse: null as string | null,
    throws: null as string | null,
    noUrl: null as string | null,
    /** Runs once, in the middle of the next send: what somebody else does while the message is going. */
    meanwhile: null as null | (() => Promise<unknown>),
  };
  const delivery: LinkDelivery = {
    channelOff: async (_db, _c, channel) => state.off[channel] ?? null,
    linkUrlOff: () => state.noUrl,
    send: async (input) => {
      const meanwhile = state.meanwhile;
      state.meanwhile = null;
      if (meanwhile) await meanwhile();
      if (state.throws) throw new Error(state.throws);
      if (state.refuse) return { accepted: false, reason: state.refuse };
      sent.push({ channel: input.channel, to: input.to, body: input.body, linkId: input.linkId });
      return { accepted: true };
    },
    linkUrl: (token) => `https://web.example.test/reservation-link/${token}`,
  };
  const links = () => fake.all("reservationLink");
  const link = (id: string) => links().find((l) => l.id === id)!;
  const tokenOf = (id: string) => /reservation-link\/([0-9a-f]{64})/.exec(sent.find((s) => s.linkId === id)!.body)![1];
  return { fake, db, delivery, sent, state, links, link, tokenOf };
}
type Ctx = ReturnType<typeof setup>;

const by = { companyId: C, byUserId: STAFF, now };
const terms = { unitId: UNIT, personId: AYAAN, holdFrom: "2026-11-20", holdUntil: "2026-11-25", depositMinor: 20000, channel: "SMS" };
const issue = (ctx: Ctx, over: Record<string, unknown> = {}) => issueReservationLink({ ...by, ...terms, ...over }, ctx.db, ctx.delivery);
const reserve = (ctx: Ctx, over: Record<string, unknown> = {}) =>
  createReservation({ ...by, unitId: UNIT, personId: AYAAN, holdFrom: "2026-11-20", holdUntil: "2026-11-25", depositMinor: 20000, moneyAccountId: BANK, ...over }, ctx.db);
const bank = (ctx: Ctx) => ctx.fake.all("account").find((a) => a.id === BANK)!.balance as number;

async function refusal(run: () => Promise<unknown>): Promise<Error> {
  try {
    await run();
  } catch (err) {
    return err as Error;
  }
  throw new Error("expected a refusal and there was none");
}

describe("the life of a link: the shorter of 72 hours and the move-in date", () => {
  it("is 72 hours when the move-in date is further off than that", () => {
    expect(RESERVATION_LINK_TTL_HOURS).toBe(72);
    expect(reservationLinkExpiry(now, new Date("2026-11-20T00:00:00Z"), "Africa/Mogadishu").toISOString()).toBe("2026-11-10T09:00:00.000Z");
  });

  it("PLANTED: is the START of the move-in day where the company is when that comes first - local midnight, not the date label's UTC midnight", () => {
    // 8 November begins in Mogadishu (UTC+3) at 21:00Z on the 7th; the label 2026-11-08T00:00Z is 03:00 INTO that day.
    expect(moveInDayStart(new Date("2026-11-08T00:00:00Z"), "Africa/Mogadishu").toISOString()).toBe("2026-11-07T21:00:00.000Z");
    expect(reservationLinkExpiry(now, new Date("2026-11-08T00:00:00Z"), "Africa/Mogadishu").toISOString()).toBe("2026-11-07T21:00:00.000Z");
    // No zone on the Company is the default zone, the same one, never UTC.
    expect(reservationLinkExpiry(now, new Date("2026-11-08T00:00:00Z"), null).toISOString()).toBe("2026-11-07T21:00:00.000Z");
  });

  it("PLANTED: is what is written on the row, both ways round", async () => {
    const ctx = setup();
    const far = await issue(ctx);
    expect(far.expiresAt.toISOString()).toBe("2026-11-10T09:00:00.000Z");
    const near = await issue(ctx, { personId: HODAN, holdFrom: "2026-11-08", holdUntil: "2026-11-12" });
    expect(near.expiresAt.toISOString()).toBe("2026-11-07T21:00:00.000Z");
    expect((ctx.link(near.id).expiresAt as Date).toISOString()).toBe("2026-11-07T21:00:00.000Z");
  });

  /**
   * THE WINDOW THE FIRST SUITE NEVER STOOD IN (the review of 18 November 2026). Every case above is
   * pinned at 09:00Z, which is midday in Mogadishu, where the Company's day and the UTC day agree.
   * Between 21:00Z and midnight UTC they do not: it is already tomorrow where the Company is.
   */
  describe("between 21:00Z and midnight UTC, when it is already tomorrow in Mogadishu", () => {
    const lateNow = new Date("2026-11-20T22:30:00Z"); // 01:30 on the 21st, local

    it("PLANTED: a link for the 21st is refused at 01:30 on the 21st - the move-in day has begun - and not issued with ninety minutes to live", async () => {
      const ctx = setup();
      const err = await refusal(() => issue(ctx, { now: lateNow, holdFrom: "2026-11-21", holdUntil: "2026-11-25" }));
      expect(err).toBeInstanceOf(ReservationRuleError);
      expect(err.message).toBe("The move-in date has already begun, so a link would end before it could be opened. Record the deposit directly instead. No link was made.");
      expect(ctx.links()).toHaveLength(0);
      expect(ctx.sent).toHaveLength(0);
    });

    it("the same request is the same refusal an hour and a half later, after 03:00 local: one answer for the whole day", async () => {
      const ctx = setup();
      const err = await refusal(() => issue(ctx, { now: new Date("2026-11-21T00:30:00Z"), holdFrom: "2026-11-21", holdUntil: "2026-11-25" }));
      expect(err.message).toMatch(/The move-in date has already begun/);
    });

    it("PLANTED: a link for the 22nd ends when the 22nd begins THERE (21:00Z on the 21st): it reads one second before and is dead on the stroke", async () => {
      const ctx = setup();
      const view = await issue(ctx, { now: lateNow, holdFrom: "2026-11-22", holdUntil: "2026-11-25" });
      expect(view.expiresAt.toISOString()).toBe("2026-11-21T21:00:00.000Z");
      const token = ctx.tokenOf(view.id);
      expect((await readReservationLink(ctx.db, token, new Date("2026-11-21T20:59:59Z"))).id).toBe(view.id);
      await expect(readReservationLink(ctx.db, token, new Date("2026-11-21T21:00:00Z"))).rejects.toBeInstanceOf(ReservationLinkNotValid);
      // And the deposit cannot be recorded against it once the move-in day has begun there.
      const err = await refusal(() => reserve(ctx, { now: new Date("2026-11-21T21:00:00Z"), holdFrom: "2026-11-22", reservationLinkId: view.id }));
      expect(err.message).toMatch(/The reservation link has expired/);
    });
  });

  it("refuses a link whose move-in date has already begun: it would be dead before it was opened", async () => {
    const ctx = setup();
    const err = await refusal(() => issue(ctx, { holdFrom: "2026-11-07", holdUntil: "2026-11-09" }));
    expect(err).toBeInstanceOf(ReservationRuleError);
    expect(err.message).toMatch(/No link was made/);
    expect(ctx.links()).toHaveLength(0);
    expect(ctx.sent).toHaveLength(0);
  });
});

describe("issuing a link", () => {
  it("PLANTED: stores only the SHA-256 of the token, and never answers the token to staff", async () => {
    const ctx = setup();
    const view = await issue(ctx);
    const token = ctx.tokenOf(view.id);
    const row = ctx.link(view.id);
    expect(row.tokenHash).toBe(hashReservationLinkToken(token));
    expect(JSON.stringify(row)).not.toContain(token);
    expect(JSON.stringify(view)).not.toContain(token);
    expect(view).not.toHaveProperty("tokenHash");
    expect(JSON.stringify(view)).not.toContain(String(row.tokenHash));
  });

  it("snapshots the quoted terms, the number and the channel onto the row", async () => {
    const ctx = setup();
    const view = await issue(ctx, { channel: "WHATSAPP" });
    expect(ctx.link(view.id)).toMatchObject({
      companyId: C,
      unitId: UNIT,
      personId: AYAAN,
      holdFrom: new Date("2026-11-20T00:00:00Z"),
      holdUntil: new Date("2026-11-25T00:00:00Z"),
      depositMinor: 20000,
      currency: "USD",
      sentTo: "+252610000001",
      channel: "WHATSAPP",
      createdById: STAFF,
    });
    expect(view.status).toBe("OPEN");
    expect(ctx.sent[0]).toMatchObject({ channel: "WHATSAPP", to: "+252610000001" });
  });

  it("the message carries the client company's name, the person's first name only, and says it reserves nothing", async () => {
    const ctx = setup();
    await issue(ctx);
    const body = ctx.sent[0].body;
    expect(body.startsWith("Hamar Homes: Ayaan, unit 305 at Waberi Heights")).toBe(true);
    expect(body).toContain("USD 200.00");
    expect(body).toContain("reserves nothing until the deposit is paid");
    // The end is told on the company's own clock (09:00Z on the 10th is 12:00 in Mogadishu), never in UTC.
    expect(body.endsWith("and ends 2026-11-10 at 12:00.")).toBe(true);
    expect(body).not.toContain("UTC");
    expect(body).not.toContain("Prospect");
    expect(body).not.toMatch(/sukaan/i);
  });

  it("PLANTED: holds nothing - no Reservation, no letting guard, no money - and another person may still reserve the Unit", async () => {
    const ctx = setup();
    await issue(ctx);
    expect(ctx.fake.all("reservation")).toHaveLength(0);
    expect(ctx.fake.all("unitLettingGuard")).toHaveLength(0);
    expect(ctx.fake.all("journalEntry")).toHaveLength(0);
    expect(bank(ctx)).toBe(1000);
    // First payer wins: Hodan's deposit is recorded while Ayaan's link is still open.
    const hodans = await reserve(ctx, { personId: HODAN });
    expect(hodans.state).toBe("HELD");
  });

  it("PLANTED: a channel that is off refuses BY NAME, before any row is written and with nothing sent", async () => {
    const ctx = setup();
    ctx.state.off.SMS = "SMS is not configured";
    const err = await refusal(() => issue(ctx));
    expect(err).toBeInstanceOf(ReservationLinkChannelOff);
    expect((err as ReservationLinkChannelOff).channel).toBe("SMS");
    expect((err as ReservationLinkChannelOff).statusCode).toBe(409);
    expect(err.message).toBe("SMS is off for this company (SMS is not configured), so no link was made and nothing was sent. WhatsApp is on and can be used instead.");
    expect(ctx.links()).toHaveLength(0);
    expect(ctx.sent).toHaveLength(0);
  });

  it("names the other channel only when that one is on (a refusal names only an action that exists)", async () => {
    const ctx = setup();
    ctx.state.off.SMS = "SMS is not configured";
    ctx.state.off.WHATSAPP = "WhatsApp is not connected";
    const err = await refusal(() => issue(ctx, { channel: "WHATSAPP" }));
    expect(err.message).toBe("WhatsApp is off for this company (WhatsApp is not connected), so no link was made and nothing was sent.");
  });

  it.each([
    ["the provider answered no", (ctx: Ctx) => (ctx.state.refuse = "Hormuud refused the number")],
    ["the sender threw", (ctx: Ctx) => (ctx.state.throws = "Hormuud refused the number")],
  ])("PLANTED: only an accepted message counts as sent - %s: the link is withdrawn with the reason and the caller is told", async (_name, arrange) => {
    const ctx = setup();
    arrange(ctx);
    const err = await refusal(() => issue(ctx));
    expect(err).toBeInstanceOf(ReservationLinkNotSent);
    expect((err as ReservationLinkNotSent).statusCode).toBe(502);
    expect(err.message).toContain("Hormuud refused the number");
    // Nothing is deleted: the row stays, revoked, with why.
    expect(ctx.links()).toHaveLength(1);
    expect(ctx.links()[0].revokedAt).toEqual(now);
    expect(String(ctx.links()[0].revokedReason)).toContain("Not sent: SMS did not accept the message (Hormuud refused the number)");
    expect((await listReservationLinks({ companyId: C, unitId: UNIT, now }, ctx.db))[0].status).toBe("REVOKED");
  });

  const open = (ctx: Ctx) => ctx.links().filter((l) => !l.usedAt && !l.revokedAt);

  it("PLANTED: two links to one person for one Unit, one straight after the other: exactly one is open, and it is the newer", async () => {
    const ctx = setup();
    const first = await issue(ctx);
    const second = await issue(ctx, { depositMinor: 30000 });
    expect(open(ctx).map((l) => l.id)).toEqual([second.id]);
    expect(ctx.link(first.id).revokedReason).toBe("Replaced by a newer link to the same person");
    expect(second.status).toBe("OPEN");
    // Another person's link on the same Unit is not touched, and touches nobody's.
    const hodans = await issue(ctx, { personId: HODAN });
    expect(open(ctx).map((l) => l.id).sort()).toEqual([second.id, hodans.id].sort());
  });

  it("PLANTED: THE RACE - a second member of staff issues while the first one's message is still being sent: one link is open, never none, and each screen is told the truth", async () => {
    const ctx = setup();
    let theirs: Awaited<ReturnType<typeof issue>> | undefined;
    ctx.state.meanwhile = async () => {
      theirs = await issue(ctx, { depositMinor: 30000 });
    };
    const mine = await issue(ctx);
    // Withdrawing AFTER the send, each call withdrew the other's new link: two dead links, two screens saying "open".
    expect(open(ctx).map((l) => l.id)).toEqual([theirs!.id]);
    expect(theirs!.status).toBe("OPEN");
    expect(mine.status).toBe("REVOKED");
    expect(mine.revokedReason).toBe("Replaced by a newer link to the same person");
    for (const answer of [mine, theirs!]) {
      const stored = ctx.link(answer.id);
      expect(answer.status).toBe(stored.revokedAt ? "REVOKED" : "OPEN");
    }
  });

  it("PLANTED: two issues at the very same moment never leave the person with no open link, and neither answer says open of a dead one", async () => {
    const ctx = setup();
    const answers = await Promise.all([issue(ctx), issue(ctx, { depositMinor: 30000 })]);
    expect(open(ctx).length).toBeGreaterThanOrEqual(1);
    for (const answer of answers) expect(answer.status).toBe(ctx.link(answer.id).revokedAt ? "REVOKED" : "OPEN");
  });

  it("a re-send the provider refuses leaves the person with no link, and the refusal says so", async () => {
    const ctx = setup();
    const first = await issue(ctx);
    ctx.state.refuse = "no route";
    const err = await refusal(() => issue(ctx, { depositMinor: 30000 }));
    expect(err).toBeInstanceOf(ReservationLinkNotSent);
    expect(err.message).toBe(
      "SMS did not accept the message (no route), so the link was not sent and has been withdrawn. Nothing reached the person. " +
        "The link they already held for this unit was withdrawn when this one was made, so they now hold none: send it again.",
    );
    expect(ctx.link(first.id).revokedReason).toBe("Replaced by a newer link to the same person");
    expect(open(ctx)).toHaveLength(0);
  });

  it("PLANTED: a server that does not know its public web address refuses BY NAME, before anything is written, sent or withdrawn", async () => {
    const ctx = setup();
    const first = await issue(ctx);
    ctx.state.noUrl = "FRONTEND_URL is not set, so the link would point at localhost";
    const err = await refusal(() => issue(ctx, { depositMinor: 30000 }));
    expect(err).toBeInstanceOf(ReservationLinkUrlNotSet);
    expect((err as ReservationLinkUrlNotSet).statusCode).toBe(503);
    expect(err.message).toBe("A link cannot be sent from this server: FRONTEND_URL is not set, so the link would point at localhost. No link was made and nothing was sent.");
    expect(ctx.links()).toHaveLength(1);
    expect(ctx.sent).toHaveLength(1);
    expect(ctx.link(first.id).revokedAt ?? null).toBeNull();
  });

  /**
   * THE LINK HOLDS NOTHING, SEEN FROM THE LEASE WRITER (the review of 18 November 2026). The reviewer
   * planted a refusal in lease.service.ts and nothing went red: no test had ever put an open link and
   * a letting on one Unit. The pre-paid hold was refused by name, so this is the test that would see
   * one arrive.
   */
  it("PLANTED: an open link does not stand in the way of a Lease - another person is let the Unit on the very days the link quotes", async () => {
    const ctx = setup();
    const view = await issue(ctx);
    const lease = await runCreateLeaseTransaction({
      companyId: C,
      unitId: UNIT,
      data: { startDate: new Date("2026-11-20T00:00:00Z"), endDate: new Date("2027-11-19T00:00:00Z"), rentAmount: 550, tenants: [{ tenantId: HODAN_TENANT, role: "PRIMARY" }] } as never,
    });
    expect(lease.status).toBe("PENDING");
    expect(ctx.fake.all("lease").filter((l) => l.unitId === UNIT)).toHaveLength(1);
    // And the link is untouched by it: still open, still nobody's reservation.
    expect(ctx.link(view.id)).toMatchObject({ unitId: UNIT, personId: AYAAN });
    expect(open(ctx).map((l) => l.id)).toEqual([view.id]);
    expect(ctx.fake.all("reservation")).toHaveLength(0);
  });

  it.each([
    ["no channel", { channel: undefined }, "Choose how the link is sent: SMS or WHATSAPP"],
    ["e-mail, which is not a link channel", { channel: "EMAIL" }, "Choose how the link is sent: SMS or WHATSAPP"],
    ["a deleted person", { personId: GONE }, "The prospective tenant was not found"],
    ["another company's person", { personId: FOREIGN }, "The prospective tenant was not found"],
    ["the company itself", { personId: SELF }, "The company itself cannot be the prospective tenant"],
    ["no person", { personId: undefined }, "Choose the prospective tenant"],
    ["a deposit of nothing", { depositMinor: 0 }, "The holding deposit must be a whole, positive amount in minor units (cents)"],
    ["a hold that ends before it begins", { holdUntil: "2026-11-19" }, "The hold-until date cannot be before the move-in date"],
    ["a person with no number and none given", { personId: SELF.replace(/3$/, "6") }, "This person has no phone number; give the number the link is sent to"],
  ])("refuses %s, with no row and nothing sent", async (_name, over, message) => {
    const ctx = setup();
    ctx.fake.seed("person", { id: SELF.replace(/3$/, "6"), companyId: C, name: "No Phone", origin: "BACKFILL_TENANT", isDeleted: false });
    const err = await refusal(() => issue(ctx, over));
    expect(err).toBeInstanceOf(ReservationRuleError);
    expect(err.message).toBe(message);
    expect(ctx.links()).toHaveLength(0);
    expect(ctx.sent).toHaveLength(0);
  });

  it("the same Person lookup as a Reservation: each person the link refuses, createReservation refuses in the same words", async () => {
    const ctx = setup();
    for (const personId of [GONE, FOREIGN, SELF, undefined]) {
      const a = await refusal(() => issue(ctx, { personId }));
      const b = await refusal(() => reserve(ctx, { personId }));
      expect(a.message).toBe(b.message);
    }
  });

  it("PLANTED: refuses a Unit that is outside Property Management for the quoted days, by name", async () => {
    const ctx = setup();
    // The Building is in Property Management from 1 October and this Unit was never added to it.
    ctx.fake.seed("pmBuildingAttachment", { companyId: C, buildingId: BUILDING, effectiveFrom: new Date("2026-10-01T00:00:00Z"), effectiveTo: null, openSlot: "OPEN" });
    const err = await refusal(() => issue(ctx));
    expect(err.message).toBe("Unit 305 is not in Property Management for the days of this hold, so it cannot be offered to a tenant. No link was made.");
    expect(ctx.links()).toHaveLength(0);
    expect(ctx.sent).toHaveLength(0);
  });

  it("PLANTED: layer 4 in the service - a caller scoped to another Building is refused, with or without a route", async () => {
    const ctx = setup();
    const scope = { companyId: C, buildingIds: [BUILDING2] };
    await expect(issue(ctx, { scope })).rejects.toBeInstanceOf(RecordNotInScope);
    expect(ctx.links()).toHaveLength(0);
    const made = await issue(ctx);
    await expect(listReservationLinks({ companyId: C, unitId: UNIT, scope, now }, ctx.db)).rejects.toBeInstanceOf(RecordNotInScope);
    await expect(revokeReservationLink({ ...by, scope, linkId: made.id, reason: "x" }, ctx.db)).rejects.toBeInstanceOf(RecordNotInScope);
    expect(ctx.link(made.id).revokedAt ?? null).toBeNull();
  });
});

describe("reading a link by its token", () => {
  it("a good token reads; one second before its end it still reads", async () => {
    const ctx = setup();
    const view = await issue(ctx);
    const row = await readReservationLink(ctx.db, ctx.tokenOf(view.id), later(72 - 1 / 3600));
    expect(row.id).toBe(view.id);
  });

  it("PLANTED: what a reader is handed never includes the token's hash, nor the stamps", async () => {
    const ctx = setup();
    const view = await issue(ctx);
    const row = await readReservationLink(ctx.db, ctx.tokenOf(view.id), now);
    expect(Object.keys(row).sort()).toEqual(["companyId", "currency", "depositMinor", "expiresAt", "holdFrom", "holdUntil", "id", "personId", "unitId"]);
    expect(JSON.stringify(row)).not.toContain(String(ctx.link(view.id).tokenHash));
  });

  it("PLANTED: not-found, expired, revoked and used are four facts and ONE sentence and ONE status", async () => {
    const ctx = setup();
    const expired = await issue(ctx);
    const revoked = await issue(ctx, { personId: HODAN });
    await revokeReservationLink({ ...by, linkId: revoked.id, reason: "Quoted the wrong unit" }, ctx.db);
    const used = await issue(ctx, { unitId: UNIT2 });
    await reserve(ctx, { unitId: UNIT2, reservationLinkId: used.id });

    const refusals = {
      NOT_FOUND: await refusal(() => readReservationLink(ctx.db, "0".repeat(64), now)),
      EXPIRED: await refusal(() => readReservationLink(ctx.db, ctx.tokenOf(expired.id), later(72))),
      REVOKED: await refusal(() => readReservationLink(ctx.db, ctx.tokenOf(revoked.id), now)),
      USED: await refusal(() => readReservationLink(ctx.db, ctx.tokenOf(used.id), now)),
    };
    for (const [code, err] of Object.entries(refusals)) {
      expect(err, code).toBeInstanceOf(ReservationLinkNotValid);
      expect((err as ReservationLinkNotValid).code, code).toBe(code);
      expect(err.message, code).toBe(RESERVATION_LINK_NOT_VALID);
      expect((err as ReservationLinkNotValid).statusCode, code).toBe(404);
    }
  });

  it.each([["not a string", 42], ["too short", "abc"], ["upper case", "A".repeat(64)], ["a Mongo operator", { $ne: null }]])(
    "a token of the wrong shape (%s) is the same refusal, without a query",
    async (_name, token) => {
      const ctx = setup();
      const err = await refusal(() => readReservationLink(ctx.db, token, now));
      expect(err).toBeInstanceOf(ReservationLinkNotValid);
      expect(err.message).toBe(RESERVATION_LINK_NOT_VALID);
    },
  );

  it("PLANTED: a row whose usedAt and revokedAt are ABSENT (as mongod stores a new row) is unused: it reads, lists as OPEN, and can be consumed", async () => {
    const ctx = setup();
    const token = "ab".repeat(32);
    const id = "9".repeat(24);
    ctx.fake.seed("reservationLink", {
      id,
      companyId: C,
      unitId: UNIT,
      personId: AYAAN,
      tokenHash: hashReservationLinkToken(token),
      holdFrom: new Date("2026-11-20T00:00:00Z"),
      holdUntil: new Date("2026-11-25T00:00:00Z"),
      depositMinor: 20000,
      currency: "USD",
      sentTo: "+252610000001",
      channel: "SMS",
      expiresAt: later(72),
    });
    const stored = ctx.link(id);
    for (const key of ["usedAt", "usedReservationId", "revokedAt", "revokedReason"]) delete stored[key];
    expect("usedAt" in stored || "revokedAt" in stored).toBe(false);

    expect((await readReservationLink(ctx.db, token, now)).id).toBe(id);
    expect((await reservationLinkPage(token, ctx.db, now)).terms.depositMinor).toBe(20000);
    expect((await listReservationLinks({ companyId: C, unitId: UNIT, now }, ctx.db))[0]).toMatchObject({ status: "OPEN", usedAt: null, revokedAt: null });
    const reservation = await reserve(ctx, { reservationLinkId: id });
    expect(ctx.link(id).usedReservationId).toBe(reservation.id);
  });
});

describe("a row whose usedAt and revokedAt are an explicit null", () => {
  it("PLANTED: is unused too - the filter must match null as well as absent - so it can be consumed, and another like it revoked", async () => {
    const ctx = setup();
    const seed = (id: string, token: string) =>
      ctx.fake.seed("reservationLink", {
        id,
        companyId: C,
        unitId: UNIT,
        personId: AYAAN,
        tokenHash: hashReservationLinkToken(token),
        holdFrom: new Date("2026-11-20T00:00:00Z"),
        holdUntil: new Date("2026-11-25T00:00:00Z"),
        depositMinor: 20000,
        currency: "USD",
        sentTo: "+252610000001",
        channel: "SMS",
        expiresAt: later(72),
        usedAt: null,
        usedReservationId: null,
        revokedAt: null,
        revokedReason: null,
      });
    seed("9".repeat(24), "ab".repeat(32));
    seed("7".repeat(24), "cd".repeat(32));
    expect(ctx.link("9".repeat(24)).usedAt).toBeNull();
    const revoked = await revokeReservationLink({ ...by, linkId: "7".repeat(24), reason: "Withdrawn" }, ctx.db);
    expect(revoked.status).toBe("REVOKED");
    const reservation = await reserve(ctx, { reservationLinkId: "9".repeat(24) });
    expect(ctx.link("9".repeat(24)).usedReservationId).toBe(reservation.id);
  });
});

describe("the public page", () => {
  it("PLANTED: carries the client's name and logo, the Unit, the quoted terms and the person's first name - and nothing else of anybody", async () => {
    const ctx = setup();
    const view = await issue(ctx);
    const page = await reservationLinkPage(ctx.tokenOf(view.id), ctx.db, now);
    expect(page).toEqual({
      company: { name: "Hamar Homes", logo: "https://cdn.example.test/hamar.png" },
      firstName: "Ayaan",
      unit: { unitNumber: "305", unitType: "2+1", floorNumber: 3, rooms: 3, bathrooms: null, sizeSqm: null, imageUrl: null, buildingName: "Waberi Heights", city: "Muqdisho" },
      terms: { holdFrom: "2026-11-20", holdUntil: "2026-11-25", depositMinor: 20000, currency: "USD" },
      expiresAt: "2026-11-10T09:00:00.000Z",
      /*
       * THE COMPANY'S OWN WORDS FOR THE SAME INSTANT, added 18 November 2026 out of the review of the
       * fix round. The SMS quoted the end on the company's clock while this payload sent only the UTC
       * instant, which a browser renders in the PHONE's zone - so a traveller, or anyone whose phone
       * zone is wrong, saw the message and the page name different end times for the same offer, and
       * the page is the one a person trusts because it is "the terms".
       *
       * This whole-object equality is why the addition could not be quiet: the landing gate refused
       * until these two lines were written, which is exactly what "and nothing else of anybody" is
       * for. 09:00 UTC is 12:00 in Africa/Mogadishu.
       */
      expiresAtLocal: "2026-11-10 at 12:00",
      timezone: "Africa/Mogadishu",
    });
    const text = JSON.stringify(page);
    expect(text).not.toContain("Prospect");
    expect(text).not.toContain("+2526");
    expect(text).not.toMatch(/[0-9a-f]{24}/);
  });

  it("PLANTED: shows the terms that were SENT - the currency on the row, not what the company uses today - and no rent", async () => {
    const ctx = setup();
    const view = await issue(ctx);
    ctx.fake.all("company").find((c) => c.id === C)!.currency = "SOS";
    ctx.fake.all("unit").find((u) => u.id === UNIT)!.monthlyRent = 900;
    const page = await reservationLinkPage(ctx.tokenOf(view.id), ctx.db, now);
    expect(page.terms).toEqual({ holdFrom: "2026-11-20", holdUntil: "2026-11-25", depositMinor: 20000, currency: "USD" });
    expect(JSON.stringify(page)).not.toContain("900");
  });

  it("a link whose Unit has since been removed is the same dead link", async () => {
    const ctx = setup();
    const view = await issue(ctx);
    ctx.fake.all("unit").find((u) => u.id === UNIT)!.isDeleted = true;
    const err = await refusal(() => reservationLinkPage(ctx.tokenOf(view.id), ctx.db, now));
    expect(err).toBeInstanceOf(ReservationLinkNotValid);
    expect(err.message).toBe(RESERVATION_LINK_NOT_VALID);
  });
});

describe("listing a Unit's links", () => {
  it("PLANTED: a removed Unit is not found, as it is for issuing", async () => {
    const ctx = setup();
    await issue(ctx);
    expect(await listReservationLinks({ companyId: C, unitId: UNIT, now }, ctx.db)).toHaveLength(1);
    ctx.fake.all("unit").find((u) => u.id === UNIT)!.isDeleted = true;
    await expect(listReservationLinks({ companyId: C, unitId: UNIT, now }, ctx.db)).rejects.toThrow("Unit not found");
  });
});

describe("revoking a link", () => {
  it("PLANTED: stamps revokedAt and the reason; the row stays; a second revoke is refused", async () => {
    const ctx = setup();
    const view = await issue(ctx);
    const revoked = await revokeReservationLink({ ...by, now: later(1), linkId: view.id, reason: "  Quoted the wrong unit  " }, ctx.db);
    expect(revoked).toMatchObject({ status: "REVOKED", revokedAt: later(1), revokedReason: "Quoted the wrong unit" });
    expect(ctx.link(view.id)).toMatchObject({ revokedAt: later(1), revokedReason: "Quoted the wrong unit" });
    const again = await refusal(() => revokeReservationLink({ ...by, now: later(2), linkId: view.id, reason: "again" }, ctx.db));
    expect(again).toBeInstanceOf(ReservationLinkChanged);
    expect(ctx.link(view.id)).toMatchObject({ revokedAt: later(1), revokedReason: "Quoted the wrong unit" });
  });

  it("needs a reason, and is refused for another company's link and for a used one", async () => {
    const ctx = setup();
    const view = await issue(ctx);
    await expect(revokeReservationLink({ ...by, linkId: view.id, reason: "  " }, ctx.db)).rejects.toThrow("Give the reason the link is withdrawn");
    await expect(revokeReservationLink({ ...by, companyId: OTHER_C, linkId: view.id, reason: "x" }, ctx.db)).rejects.toThrow("Link not found");
    await reserve(ctx, { reservationLinkId: view.id });
    const err = await refusal(() => revokeReservationLink({ ...by, linkId: view.id, reason: "x" }, ctx.db));
    expect(err).toBeInstanceOf(ReservationLinkChanged);
    expect(err.message).toBe("A reservation has already been recorded against this link, so it cannot be withdrawn");
    expect(ctx.link(view.id).revokedAt ?? null).toBeNull();
  });

  it("PLANTED: the revoke is a compare-and-set - a link used between the read and the write is not stamped", async () => {
    const ctx = setup();
    const view = await issue(ctx);
    // The read sees an open link; the deposit lands before the write.
    const raced = new Proxy(ctx.db, {
      get(target, prop) {
        if (prop !== "reservationLink") return (target as unknown as Record<string | symbol, unknown>)[prop];
        const real = target.reservationLink;
        return new Proxy(real, {
          get(t, p) {
            if (p !== "updateMany") return (t as unknown as Record<string | symbol, unknown>)[p];
            return async (args: unknown) => {
              ctx.link(view.id).usedAt = now;
              return (real.updateMany as (a: unknown) => Promise<{ count: number }>)(args);
            };
          },
        });
      },
    });
    const err = await refusal(() => revokeReservationLink({ ...by, linkId: view.id, reason: "x" }, raced));
    expect(err).toBeInstanceOf(ReservationLinkChanged);
    expect(ctx.link(view.id).revokedAt ?? null).toBeNull();
  });
});

describe("the link is consumed when the deposit is recorded", () => {
  it("PLANTED: createReservation with the link stamps usedAt and the Reservation's id, in the same transaction as the deposit", async () => {
    const ctx = setup();
    const view = await issue(ctx);
    const reservation = await reserve(ctx, { reservationLinkId: view.id, now: later(1) });
    expect(ctx.link(view.id)).toMatchObject({ usedAt: later(1), usedReservationId: reservation.id });
    expect(bank(ctx)).toBe(1200);
    expect((await listReservationLinks({ companyId: C, unitId: UNIT, now: later(1) }, ctx.db))[0].status).toBe("USED");
  });

  it("a Reservation without a link is exactly as before, and touches no link", async () => {
    const ctx = setup();
    const view = await issue(ctx);
    const reservation = await reserve(ctx);
    expect(reservation.state).toBe("HELD");
    expect(bank(ctx)).toBe(1200);
    expect(ctx.link(view.id).usedAt ?? null).toBeNull();
  });

  it("PLANTED: a second use is refused by the compare-and-set, and the second deposit is rolled back whole", async () => {
    const ctx = setup();
    const view = await issue(ctx);
    const first = await reserve(ctx, { reservationLinkId: view.id });
    await refundReservation({ ...by, reservationId: first.id }, ctx.db);
    expect(bank(ctx)).toBe(1000);
    const entries = ctx.fake.all("journalEntry").length;
    const cashRows = ctx.fake.all("accountTransaction").length;

    const err = await refusal(() => reserve(ctx, { reservationLinkId: view.id }));
    expect(err).toBeInstanceOf(ReservationRuleError);
    expect(err.message).toBe("A reservation has already been recorded against this link. No deposit was taken.");
    // "No deposit was taken" is true: no second Reservation, no cash, no entry, and the stamp is the first one's.
    expect(ctx.fake.all("reservation")).toHaveLength(1);
    expect(bank(ctx)).toBe(1000);
    expect(ctx.fake.all("journalEntry")).toHaveLength(entries);
    expect(ctx.fake.all("accountTransaction")).toHaveLength(cashRows);
    expect(ctx.link(view.id).usedReservationId).toBe(first.id);
  });

  it("PLANTED: the stamp itself is the guard - two consumes of one link, with no read between them, and only the first moves the row", async () => {
    const ctx = setup();
    const view = await issue(ctx);
    const input = { companyId: C, linkId: view.id, unitId: UNIT, personId: AYAAN, now };
    await consumeReservationLink(ctx.db, { ...input, reservationId: "1".repeat(24) });
    await expect(consumeReservationLink(ctx.db, { ...input, reservationId: "2".repeat(24) })).rejects.toThrow("already been recorded against this link");
    expect(ctx.link(view.id).usedReservationId).toBe("1".repeat(24));
  });

  it.each([
    ["an expired link", {}, 72, "The reservation link has expired. Record the deposit without it, or send a new link. No deposit was taken."],
    ["a link sent to another person", { personId: HODAN }, 1, "The reservation link was sent to another person. No deposit was taken."],
    ["a link for another unit", { unitId: UNIT2 }, 1, "The reservation link is for another unit. No deposit was taken."],
    ["a link that does not exist", { reservationLinkId: "8".repeat(24) }, 1, "The reservation link was not found. No deposit was taken."],
    ["something that is not a link id", { reservationLinkId: "" }, 1, "The reservation link was not found. No deposit was taken."],
  ])("PLANTED: %s is refused and no deposit is taken", async (_name, over, hours, message) => {
    const ctx = setup();
    const view = await issue(ctx);
    const err = await refusal(() => reserve(ctx, { reservationLinkId: view.id, now: later(hours), ...over }));
    expect(err.message).toBe(message);
    expect(ctx.fake.all("reservation")).toHaveLength(0);
    expect(bank(ctx)).toBe(1000);
    expect(ctx.fake.all("journalEntry")).toHaveLength(0);
    expect(ctx.link(view.id).usedAt ?? null).toBeNull();
  });

  it("PLANTED: a revoked link is refused and no deposit is taken", async () => {
    const ctx = setup();
    const view = await issue(ctx);
    await revokeReservationLink({ ...by, linkId: view.id, reason: "Withdrawn" }, ctx.db);
    const err = await refusal(() => reserve(ctx, { reservationLinkId: view.id }));
    expect(err.message).toBe("The reservation link was withdrawn. No deposit was taken.");
    expect(ctx.fake.all("reservation")).toHaveLength(0);
    expect(bank(ctx)).toBe(1000);
  });

  it("another company cannot consume the link", async () => {
    const ctx = setup();
    const view = await issue(ctx);
    await expect(consumeReservationLink(ctx.db, { companyId: OTHER_C, linkId: view.id, reservationId: "1".repeat(24), unitId: UNIT, personId: AYAAN, now })).rejects.toThrow(
      "The reservation link was not found. No deposit was taken.",
    );
    expect(ctx.link(view.id).usedAt ?? null).toBeNull();
  });
});

/**
 * THE OWNER, 18 November 2026, 20:15 section 2.3: "Record the mismatch, do not refuse it. Copy the
 * quoted figures onto the reservation's event facts so the difference is visible without a dispute
 * ... Visible beats forbidden."
 */
describe("what the link quoted is on the Reservation's event, beside what was taken", () => {
  const eventOf = (ctx: Ctx, reservationId: string) => {
    const events = ctx.fake.all("reservationEvent").filter((e) => e.reservationId === reservationId);
    expect(events).toHaveLength(1);
    return events[0] as { facts: Record<string, unknown> };
  };

  it("PLANTED: a deposit recorded as quoted carries the link's id, deposit, currency and both hold dates, in the same forms as the recorded ones", async () => {
    const ctx = setup();
    const view = await issue(ctx);
    const reservation = await reserve(ctx, { reservationLinkId: view.id });
    const { facts } = eventOf(ctx, reservation.id);
    expect(facts.reservationLink).toEqual({
      id: view.id,
      quotedDepositMinor: 20000,
      quotedCurrency: "USD",
      quotedHoldFrom: "2026-11-20T00:00:00.000Z",
      quotedHoldUntil: "2026-11-25T00:00:00.000Z",
    });
    expect(facts).toMatchObject({ effect: "RECEIVE", amountMinor: 20000, holdFrom: "2026-11-20T00:00:00.000Z", holdUntil: "2026-11-25T00:00:00.000Z" });
  });

  it("PLANTED: A DIFFERENT DEPOSIT AND DIFFERENT DATES ARE RECORDED, NOT REFUSED - the money is what staff typed, and the event shows both", async () => {
    const ctx = setup();
    const view = await issue(ctx); // quoted: 20000, the 20th to the 25th
    const reservation = await reserve(ctx, { reservationLinkId: view.id, depositMinor: 15000, holdFrom: "2026-11-21", holdUntil: "2026-11-26", now: later(1) });

    // What was taken is what was typed: the row, the cash and the entry. Nothing took the link's figure.
    expect(reservation).toMatchObject({ state: "HELD", depositMinor: 15000, holdFrom: new Date("2026-11-21T00:00:00Z"), holdUntil: new Date("2026-11-26T00:00:00Z") });
    expect(bank(ctx)).toBe(1150);
    const entries = ctx.fake.all("journalEntry");
    expect(entries).toHaveLength(1);
    expect(entries[0].totalAmount).toBe(150);
    expect(ctx.fake.all("journalLine").map((l) => [l.debit, l.credit]).sort()).toEqual([[0, 150], [150, 0]].sort());

    // The link is consumed all the same.
    expect(ctx.link(view.id)).toMatchObject({ usedAt: later(1), usedReservationId: reservation.id });

    // And one row holds both sides of the difference.
    const { facts } = eventOf(ctx, reservation.id);
    expect(facts).toMatchObject({
      effect: "RECEIVE",
      amountMinor: 15000,
      holdFrom: "2026-11-21T00:00:00.000Z",
      holdUntil: "2026-11-26T00:00:00.000Z",
      reservationLink: { id: view.id, quotedDepositMinor: 20000, quotedCurrency: "USD", quotedHoldFrom: "2026-11-20T00:00:00.000Z", quotedHoldUntil: "2026-11-25T00:00:00.000Z" },
    });
    // No warning rides along: not on the answer, not on the event.
    expect(JSON.stringify([reservation, facts]).toLowerCase()).not.toMatch(/mismatch|differ|warning/);
  });

  it("PLANTED: the rest of the event is untouched - with a link or without, every other fact is the same, and without one there is no such key", async () => {
    const withLink = setup();
    const view = await issue(withLink);
    const a = eventOf(withLink, (await reserve(withLink, { reservationLinkId: view.id })).id).facts;
    const without = setup();
    await issue(without);
    const b = eventOf(without, (await reserve(without)).id).facts;

    expect("reservationLink" in b).toBe(false);
    expect(Object.keys(b)).toEqual(["effect", "amountMinor", "holdFrom", "holdUntil", "accountId", "accountTransactionId", "journalEntryId"]);
    expect(Object.keys(a)).toEqual([...Object.keys(b), "reservationLink"]);
    const { reservationLink: _quoted, ...rest } = a;
    const ids = ({ accountTransactionId: _t, journalEntryId: _j, ...others }: Record<string, unknown>) => others;
    expect(ids(rest)).toEqual(ids(b));
  });

  it("PLANTED: the read is this Company's own - another company's link, an unknown id and a thing that is no id are all nothing", async () => {
    const ctx = setup();
    const view = await issue(ctx);
    expect(await quotedByReservationLink(ctx.db, { companyId: C, linkId: view.id })).toMatchObject({ id: view.id, quotedDepositMinor: 20000 });
    expect(await quotedByReservationLink(ctx.db, { companyId: OTHER_C, linkId: view.id })).toBeNull();
    expect(await quotedByReservationLink(ctx.db, { companyId: C, linkId: "f".repeat(24) })).toBeNull();
    expect(await quotedByReservationLink(ctx.db, { companyId: C, linkId: { id: view.id } })).toBeNull();
  });

  it("a link that is refused leaves no event at all: the quoted figures are never recorded against a deposit that was not taken", async () => {
    const ctx = setup();
    const view = await issue(ctx);
    await revokeReservationLink({ ...by, linkId: view.id, reason: "Quoted the wrong unit" }, ctx.db);
    await refusal(() => reserve(ctx, { reservationLinkId: view.id }));
    await refusal(() => reserve(ctx, { reservationLinkId: "f".repeat(24) }));
    await refusal(() => reserve(ctx, { reservationLinkId: "not-an-id" }));
    expect(ctx.fake.all("reservationEvent")).toHaveLength(0);
    expect(ctx.fake.all("reservation")).toHaveLength(0);
    expect(bank(ctx)).toBe(1000);
  });
});

/** The owner, 18 November 2026, 20:15 section 2.1: "Nobody needs to read a one-time URL back out of a log." */
describe("the token and the message logs", () => {
  it("PLANTED: the sender is handed the token beside the body, so it can be told what the log must not keep", async () => {
    const ctx = setup();
    const handed: Array<{ body: string; token: string }> = [];
    const view = await issueReservationLink({ ...by, ...terms }, ctx.db, {
      ...ctx.delivery,
      send: async (input) => {
        handed.push({ body: input.body, token: input.token });
        return { accepted: true };
      },
    });
    expect(handed).toHaveLength(1);
    expect(handed[0].token).toMatch(/^[0-9a-f]{64}$/);
    expect(handed[0].body).toContain(`https://web.example.test/reservation-link/${handed[0].token} `);
    expect(ctx.link(view.id).tokenHash).toBe(hashReservationLinkToken(handed[0].token));
  });

  it.each(["refuses", "throws"] as const)("PLANTED: a sender that %s with the message in its reason leaves no token on the link's row or in what staff are told", async (how) => {
    const ctx = setup();
    let token = "";
    const err = await refusal(() =>
      issueReservationLink({ ...by, ...terms }, ctx.db, {
        ...ctx.delivery,
        send: async (input) => {
          token = input.token;
          if (how === "throws") throw new Error(`could not deliver: ${input.body}`);
          return { accepted: false, reason: `could not deliver: ${input.body}` };
        },
      }),
    );
    expect(err).toBeInstanceOf(ReservationLinkNotSent);
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    const row = ctx.links()[0];
    expect(String(row.revokedReason)).toContain("reservation-link/[one-time link, not kept in this log]");
    expect(JSON.stringify([row, err.message, (err as ReservationLinkNotSent).reason])).not.toContain(token);
  });
});
