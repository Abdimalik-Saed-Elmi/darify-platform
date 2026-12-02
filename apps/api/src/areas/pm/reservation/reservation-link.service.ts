/**
 * THE NAMED-LINK RESERVATION OFFER (the owner, 18 November 2026, 15:25 section 1).
 *
 * Staff send a link to a named Person by SMS or WhatsApp. The person opens it and sees the Unit and
 * the terms, and that is all: **there is no payment on it, no gateway, and no public write of
 * anything.** His ruling took "the whole of your idea except who types the payment", because money
 * taken from a stranger for a reservation that then cannot be made, with nothing that reverses the
 * charge, "is the kind of thing we have spent two weeks removing from this system".
 *
 * WHAT THE LINK HOLDS: NOTHING. The Unit is not held, the first deposit recorded wins, and the link's
 * expiry is the release. The pre-paid hold was refused by name, so nothing here writes a Reservation,
 * a UnitLettingGuard or a Lease, and no Lease writer reads this collection.
 *
 * By pattern of the invitation (src/areas/platform/onboarding/user-invitation.service.ts), never by
 * import (that is platform's, about a login; this is pm's, about a letting):
 *  1. The token is 32 random bytes. **Only its SHA-256 is stored.**
 *  2. It expires, and the expiry is checked on every read.
 *  3. It is used once, and "used" means a Reservation was recorded against it: the stamp is a
 *     compare-and-set inside the Reservation's own transaction (`consumeReservationLink`, called by
 *     reservation.service.ts::createReservation), so two deposits cannot both consume one link.
 *  4. A stranger is told one sentence. Not-found, expired, revoked and used are four facts in the
 *     `code` (for our log) and ONE message and ONE status to the caller - the invitation answers
 *     404 for one and 410 for the others, which tells them apart; this does not.
 *  5. One open link per Person per Unit: issuing a new one withdraws the older ones BEFORE the new
 *     row is written, exactly as the invitation does (its rule 1), so nobody holds two different
 *     quotes for one Unit. Before, not after the send: withdrawing afterwards let two staff issuing
 *     at the same moment each withdraw the OTHER's new link, and the person was left holding two dead
 *     ones while both screens said "open" (the review of 18 November 2026).
 *
 * Nothing is deleted: a link that was never delivered, or was replaced, is revoked with its reason.
 * Layer 4 (record scope) is checked here as well as at the route, as reservation.service.ts does.
 */
import crypto from "crypto";
import type { Prisma, ReservationLink } from "@prisma/client";
import prisma from "@/lib/prisma";
import { NotFoundError } from "@/utils/errors";
import { nullOrUnsetArms } from "@/utils/mongo-filters";
import { companyCurrency } from "@/services/company-currency";
import { assertPmRecordInScope, type PmRecordScope } from "../record-scope";
import { assertUnitsInPm } from "../pm-unit-scope";
import { getZonedParts, resolveCompanyTimeZone, zonedTimeToUtc } from "@/utils/business-timezone";
import { companyToday, minorToMajor, parseHoldDates, positiveMinor, ReservationRuleError, utcDayOf } from "./reservation-rules";
import { defaultLinkDelivery, LINK_CHANNELS, withoutLinkToken, type LinkChannel, type LinkDelivery } from "./reservation-link-delivery";
import { recordIdPattern } from "@/utils/record-id";

type Db = Prisma.TransactionClient;

const defaultDb = () => prisma as unknown as Db;

/**
 * Seventy-two hours, the same as `INVITATION_TTL_HOURS`: it is the only durable token life in this
 * codebase, and its reason holds here too - long enough for a weekend, short enough that a forwarded
 * message goes stale.
 */
export const RESERVATION_LINK_TTL_HOURS = 72;

/**
 * The instant the move-in DAY begins where the Company is: local midnight of that calendar day, in
 * the Company's zone.
 *
 * `holdFrom` is a date label - UTC midnight of the calendar day (R10-G3 (a)) - and is NOT that
 * instant. Reading it as one was a hole (the review of 18 November 2026): in Mogadishu (UTC+3) the
 * label 21 November 00:00Z is 03:00 on the 21st, three hours INTO the day it names, so a link lived
 * into its own move-in day, and one issued at 01:30 local on the 21st for the 21st was accepted with
 * ninety minutes to live. A day is compared with a day, and an instant with an instant.
 */
export function moveInDayStart(holdFrom: Date, timezone: string | null | undefined): Date {
  const day = utcDayOf(holdFrom);
  return zonedTimeToUtc(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), 0, 0, 0, 0, resolveCompanyTimeZone(timezone));
}

/**
 * THE LIFE OF A LINK: the earlier of (now + 72 hours) and the start of the move-in day
 * (`holdFrom`) where the Company is - the owner's "the shorter of 72 hours and the move-in date".
 *
 * Why the move-in date caps it: the link quotes a hold that begins on that day, and a Reservation
 * cannot be made for a move-in date that has passed ("The move-in date cannot be before today"). A
 * link that outlived its own move-in date would look good on the page and fail at the moment it was
 * used, which is the one thing a link must never do to the person holding it.
 */
export function reservationLinkExpiry(now: Date, holdFrom: Date, timezone: string | null | undefined): Date {
  return new Date(Math.min(now.getTime() + RESERVATION_LINK_TTL_HOURS * 60 * 60 * 1000, moveInDayStart(holdFrom, timezone).getTime()));
}

export const hashReservationLinkToken = (token: string): string => crypto.createHash("sha256").update(token, "utf8").digest("hex");

/** The one sentence, for every reason a link is no good. */
export const RESERVATION_LINK_NOT_VALID = "This link is no longer valid. Ask whoever sent it to you for a new one.";

export type ReservationLinkRefusal = "NOT_FOUND" | "EXPIRED" | "REVOKED" | "USED";

/**
 * A link that cannot be opened. `code` is the truth, for our log; `message` and `statusCode` are the
 * same for all four, so nothing that reaches the stranger tells one reason from another.
 */
export class ReservationLinkNotValid extends Error {
  readonly statusCode = 404;
  constructor(readonly code: ReservationLinkRefusal) {
    super(RESERVATION_LINK_NOT_VALID);
    this.name = "ReservationLinkNotValid";
  }
}

const CHANNEL_NAME: Record<LinkChannel, string> = { SMS: "SMS", WHATSAPP: "WhatsApp" };

/** The channel the link was to go by is off for this Company: refused by name, before any link is made (409). */
export class ReservationLinkChannelOff extends Error {
  readonly statusCode = 409;
  readonly code = "CHANNEL_OFF";
  constructor(
    readonly channel: LinkChannel,
    message: string,
  ) {
    super(message);
    this.name = "ReservationLinkChannelOff";
  }
}

/** The provider did not accept the message, so the link does not count as sent and was withdrawn (502). */
export class ReservationLinkNotSent extends Error {
  readonly statusCode = 502;
  readonly code = "LINK_NOT_SENT";
  constructor(
    readonly channel: LinkChannel,
    readonly reason: string,
    /** How many earlier open links of this person on this Unit the attempt had already withdrawn. */
    readonly earlierWithdrawn = 0,
  ) {
    super(
      `${CHANNEL_NAME[channel]} did not accept the message (${reason}), so the link was not sent and has been withdrawn. Nothing reached the person.` +
        (earlierWithdrawn > 0 ? " The link they already held for this unit was withdrawn when this one was made, so they now hold none: send it again." : ""),
    );
    this.name = "ReservationLinkNotSent";
  }
}

/** This server does not know its own public web address, so a link would point nowhere: refused by name, before any link is made (503). */
export class ReservationLinkUrlNotSet extends Error {
  readonly statusCode = 503;
  readonly code = "LINK_URL_NOT_SET";
  constructor(why: string) {
    super(`A link cannot be sent from this server: ${why}. No link was made and nothing was sent.`);
    this.name = "ReservationLinkUrlNotSet";
  }
}

/** The link was used or withdrawn before this change could be made (409). */
export class ReservationLinkChanged extends Error {
  readonly statusCode = 409;
  constructor(message: string) {
    super(message);
    this.name = "ReservationLinkChanged";
  }
}

const OBJECT_ID = recordIdPattern(/^[0-9a-f]{24}$/i);
const TOKEN = /^[0-9a-f]{64}$/;

/**
 * "Not used" and "not revoked", written the way Prisma on MongoDB needs them. Both fields are optional
 * and are NOT written when the row is created, so in the document they are **missing, not null**, and
 * `{ usedAt: null }` alone does not match a missing field on mongod (the invitation's first live run
 * found exactly this; FakePrisma is kinder and matches either way). In code the same care is
 * `!row.usedAt`, never `row.usedAt === null`.
 */
// On PostgreSQL there is no `isSet`: both columns are measured (M2 ticket 59, absent became NULL,
// docs/docs/findings/M2-inline-isset-1202/measure-clean/09-isset-measure.json) and utils/mongo-filters.ts
// gives the measured arm. On MongoDB the arms are unchanged: `{ f: null }` then `{ f: { isSet: false } }`.
const NOT_USED = { OR: nullOrUnsetArms("usedAt", "ReservationLink") };
const NOT_REVOKED = { OR: nullOrUnsetArms("revokedAt", "ReservationLink") };
const STILL_OPEN = { AND: [NOT_USED, NOT_REVOKED] };

export type ReservationLinkStatus = "OPEN" | "USED" | "REVOKED" | "EXPIRED";

/** What a link is now. Used and revoked are stamps; expired is derived from the clock, never stored. */
export function reservationLinkStatus(link: { usedAt?: Date | null; revokedAt?: Date | null; expiresAt: Date }, now: Date): ReservationLinkStatus {
  if (link.usedAt) return "USED";
  if (link.revokedAt) return "REVOKED";
  if (link.expiresAt.getTime() <= now.getTime()) return "EXPIRED";
  return "OPEN";
}

/** A link as staff see it: every field except the token's hash, plus what it is now. */
export type ReservationLinkView = Omit<ReservationLink, "tokenHash"> & { status: ReservationLinkStatus };

function viewOf(link: ReservationLink, now: Date): ReservationLinkView {
  const { tokenHash: _never, ...rest } = link;
  return {
    ...rest,
    usedAt: link.usedAt ?? null,
    usedReservationId: link.usedReservationId ?? null,
    revokedAt: link.revokedAt ?? null,
    revokedReason: link.revokedReason ?? null,
    status: reservationLinkStatus(link, now),
  };
}

type Who = { companyId: string; byUserId?: string | null; now?: Date; scope?: PmRecordScope };

/**
 * The named Person: the same three refusals, in the same words, as reservation.service.ts::findPerson
 * (which is private to the money writer, and that file was left as it stood), and the two facts the
 * link needs beyond the id - the name it greets and the number it is sent to.
 */
async function findPerson(db: Db, companyId: string, personId: unknown): Promise<{ id: string; name: string | null; phone: string | null }> {
  if (typeof personId !== "string" || !OBJECT_ID.test(personId)) throw new ReservationRuleError("Choose the prospective tenant");
  const person = await db.person.findFirst({
    where: { id: personId, companyId, isDeleted: false },
    select: { id: true, isCompanySelf: true, name: true, phone: true },
  });
  if (!person) throw new ReservationRuleError("The prospective tenant was not found");
  if (person.isCompanySelf === true) throw new ReservationRuleError("The company itself cannot be the prospective tenant");
  return { id: person.id, name: person.name ?? null, phone: person.phone ?? null };
}

/** The first word of a name: all of a Person that the public page or the message ever carries. */
export function firstNameOf(name: string | null | undefined): string | null {
  const first = (name ?? "").trim().split(/\s+/)[0];
  return first ? first : null;
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const money = (minor: number, currency: string) => `${currency} ${minorToMajor(minor).toFixed(2)}`;

/**
 * An instant as the Company's own clock reads it, "YYYY-MM-DD at HH:MM". The message is read by a
 * prospect where the Company is, so its end is told in the Company's business time, never in UTC.
 */
export function localMinute(at: Date, timezone: string | null | undefined): string {
  const p = getZonedParts(at, resolveCompanyTimeZone(timezone));
  const two = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${two(p.month)}-${two(p.day)} at ${two(p.hour)}:${two(p.minute)}`;
}

/** The message. It carries the client Company's name, never ours, and says plainly that it holds nothing. */
export function reservationLinkMessage(input: {
  companyName: string;
  firstName: string | null;
  unitNumber: string;
  buildingName: string | null;
  holdFrom: Date;
  depositMinor: number;
  currency: string;
  expiresAt: Date;
  timezone: string | null | undefined;
  url: string;
}): string {
  const where = input.buildingName ? `unit ${input.unitNumber} at ${input.buildingName}` : `unit ${input.unitNumber}`;
  const hello = input.firstName ? `${input.firstName}, ` : "";
  return (
    `${input.companyName}: ${hello}${where} is offered to you from ${isoDay(input.holdFrom)}, holding deposit ${money(input.depositMinor, input.currency)}. ` +
    `See the terms: ${input.url} ` +
    `This link reserves nothing until the deposit is paid, and ends ${localMinute(input.expiresAt, input.timezone)}.`
  );
}

// ------------------------------------------------------------------- issue

/**
 * Issue a link and send it. In order: the Unit (and the caller's scope), the Person, the terms, the
 * Unit's place in Property Management for the quoted days, the channel, this server's web address;
 * then the person's older open links on the Unit are withdrawn; then the row; then the send.
 *
 * - The terms are SNAPSHOTTED onto the row, so the page shows what was sent, not what is current.
 * - A channel that is off refuses BY NAME and before any row is written.
 * - Only a message the provider accepted counts as sent. If it was not accepted the row is revoked
 *   with the reason (nothing is deleted) and the caller is told; the token was never delivered.
 * - The token is not returned: it is in the message the person receives and nowhere else. The
 *   message LOGS keep a marker in its place (reservation-link-delivery.ts); only rows written before
 *   that change (18 November 2026, 20:15) still hold a token, and nothing here rewrites them.
 */
export async function issueReservationLink(
  input: Who & { unitId: unknown; personId: unknown; holdFrom: unknown; holdUntil: unknown; depositMinor: unknown; channel: unknown; sentTo?: unknown },
  db: Db = defaultDb(),
  delivery: LinkDelivery = defaultLinkDelivery,
): Promise<ReservationLinkView> {
  const now = input.now ?? new Date();
  const { companyId } = input;
  if (typeof input.unitId !== "string" || !OBJECT_ID.test(input.unitId)) throw new ReservationRuleError("Choose the unit");
  const unit = await db.unit.findFirst({ where: { id: input.unitId, companyId, isDeleted: false }, select: { id: true, buildingId: true, unitNumber: true } });
  if (!unit) throw new NotFoundError("Unit not found");
  if (input.scope) await assertPmRecordInScope(db, input.scope, { unitId: unit.id, what: `unit ${unit.id}` });
  if (typeof input.byUserId !== "string" || !input.byUserId) throw new ReservationRuleError("A link is sent by a signed-in member of staff");
  const byUserId = input.byUserId;

  const person = await findPerson(db, companyId, input.personId);
  const company = await db.company.findUnique({ where: { id: companyId }, select: { name: true, timezone: true } });
  if (!company) throw new NotFoundError("Company not found");
  const today = companyToday(now, company.timezone);
  const { holdFrom, holdUntil } = parseHoldDates({ holdFrom: input.holdFrom, holdUntil: input.holdUntil }, today);
  const depositMinor = positiveMinor(input.depositMinor, "The holding deposit");
  // The same question a Reservation asks, over the same days (brief 17): a link must not quote a hold
  // the Company could not then record.
  await assertUnitsInPm(db, {
    companyId,
    unitIds: [unit.id],
    on: holdFrom,
    through: holdUntil,
    sentence: (who) => `${who.subject} ${who.verb} not in Property Management for the days of this hold, so it cannot be offered to a tenant. No link was made.`,
  });
  // A day against a day: the move-in day must be AFTER the Company's own today. (Both are date labels,
  // UTC midnight of a calendar day; comparing the label with the instant `now` let a link through for
  // a move-in day that had already begun where the Company is.)
  if (holdFrom.getTime() <= today.getTime()) {
    throw new ReservationRuleError("The move-in date has already begun, so a link would end before it could be opened. Record the deposit directly instead. No link was made.");
  }
  const expiresAt = reservationLinkExpiry(now, holdFrom, company.timezone);

  if (typeof input.channel !== "string" || !LINK_CHANNELS.includes(input.channel as LinkChannel)) {
    throw new ReservationRuleError("Choose how the link is sent: SMS or WHATSAPP");
  }
  const channel = input.channel as LinkChannel;
  const typed = typeof input.sentTo === "string" ? input.sentTo.trim() : "";
  const sentTo = typed || (person.phone ?? "").trim();
  if (!sentTo) throw new ReservationRuleError("This person has no phone number; give the number the link is sent to");

  // A channel that is off does not silently fail (his section 7): it is refused by name, here, with
  // no row written and nothing sent.
  const off = await delivery.channelOff(db, companyId, channel);
  if (off) {
    const other: LinkChannel = channel === "SMS" ? "WHATSAPP" : "SMS";
    const otherOn = !(await delivery.channelOff(db, companyId, other));
    throw new ReservationLinkChannelOff(
      channel,
      `${CHANNEL_NAME[channel]} is off for this company (${off}), so no link was made and nothing was sent.` +
        (otherOn ? ` ${CHANNEL_NAME[other]} is on and can be used instead.` : ""),
    );
  }

  // A link sent to a real phone must never carry "localhost": refused by name when this server has
  // not been told its public web address, again before any row is written.
  const noUrl = delivery.linkUrlOff();
  if (noUrl) throw new ReservationLinkUrlNotSet(noUrl);

  const currency = await companyCurrency(companyId, db);
  const building = unit.buildingId ? await db.building.findFirst({ where: { id: unit.buildingId, companyId }, select: { name: true } }) : null;
  const token = crypto.randomBytes(32).toString("hex");

  // Rule 5, in the invitation's order: this Person's older open links on this Unit are withdrawn
  // BEFORE the new row exists, so this statement can never touch a link issued at the same moment by
  // someone else for the same person (it withdrew each other's when it ran after the send).
  /*
   * KNOWN SHAPE, NOT AN OVERSIGHT: two issues that interleave exactly (both withdraw, then both
   * create) leave TWO open links, never none. The invitation has the same property.
   *
   * AND THEY MAY QUOTE DIFFERENT FIGURES. This comment used to say "both point at the same offer",
   * and the suite's own race case disproves it - it interleaves a 20000 and a 30000 deposit, so one
   * person can hold two live pages quoting two different deposits for the same Unit and open either.
   * A reviewer caught the wording reading away the one real consequence of the residue.
   *
   * It is still the right trade, and the reasons belong here in full, because the next person decides
   * whether to close the race from this comment:
   *   - nothing is reserved by either link, no money moves, and the first deposit recorded wins by the
   *     owner's ruling of 18 November 2026;
   *   - both rows show OPEN in the Unit's list and either can be withdrawn by hand, which is not true
   *     of a silent duplicate;
   *   - a partial unique index would turn a harmless duplicate into a duplicate-key error inside a
   *     path that has just sent an SMS - introducing a failure AFTER delivery to remove one that costs
   *     nobody anything.
   */
  const earlier = await db.reservationLink.updateMany({
    where: { companyId, unitId: unit.id, personId: person.id, expiresAt: { gt: now }, ...STILL_OPEN },
    data: { revokedAt: now, revokedReason: "Replaced by a newer link to the same person" },
  });

  const row = await db.reservationLink.create({
    data: {
      companyId,
      unitId: unit.id,
      personId: person.id,
      tokenHash: hashReservationLinkToken(token),
      holdFrom,
      holdUntil,
      depositMinor,
      currency,
      sentTo,
      channel,
      expiresAt,
      createdById: byUserId,
    },
  });

  const body = reservationLinkMessage({
    companyName: company.name,
    firstName: firstNameOf(person.name),
    unitNumber: unit.unitNumber,
    buildingName: building?.name ?? null,
    holdFrom,
    depositMinor,
    currency,
    expiresAt,
    timezone: company.timezone,
    url: delivery.linkUrl(token),
  });
  // KNOWN, AND NOT CLOSED HERE: a sender that throws is taken as "not accepted". `sendSmsLogged`
  // writes its own row after the provider answers, so if the provider ACCEPTED the message and that
  // write then failed, the link below is revoked while the message is already on its way: the person
  // opens a dead link. It errs on the side the owner chose - a link is never live unless we know it
  // was sent - and staff are told to send again; telling the two cases apart is the sender's to do.
  let sent: { accepted: true } | { accepted: false; reason: string };
  try {
    sent = await delivery.send({ companyId, channel, to: sentTo, body, token, byUserId, linkId: row.id });
  } catch (err) {
    sent = { accepted: false, reason: err instanceof Error ? err.message : String(err) };
  }
  // The reason is stored on the row and told to staff. Whatever a provider or a sender put in it, the
  // token is not kept there either (the owner, 18 November 2026, 20:15 section 2.1).
  if (!sent.accepted) sent = { accepted: false, reason: withoutLinkToken(sent.reason, token) };
  if (!sent.accepted) {
    await db.reservationLink.updateMany({
      where: { id: row.id, companyId, ...STILL_OPEN },
      data: { revokedAt: now, revokedReason: `Not sent: ${CHANNEL_NAME[channel]} did not accept the message (${sent.reason})`.slice(0, 500) },
    });
    throw new ReservationLinkNotSent(channel, sent.reason, earlier.count);
  }

  // The answer is the row AS IT IS NOW, read again: a link issued for the same person while this
  // message was being sent has already withdrawn this one, and the screen must not say "open".
  const current = await db.reservationLink.findFirst({ where: { id: row.id, companyId } });
  return viewOf(current ?? row, now);
}

// -------------------------------------------------------------------- read

/** A good link, as a reader gets it: the offer and where it points. Never the token's hash. */
export type ReservationLinkFacts = Pick<ReservationLink, "id" | "companyId" | "unitId" | "personId" | "holdFrom" | "holdUntil" | "depositMinor" | "currency" | "expiresAt">;

/**
 * Read one by its token, for the public page. Refuses not-found, expired, revoked and used alike:
 * one sentence, one status, and the reason in `code` only.
 */
export async function readReservationLink(db: Db, token: unknown, now: Date = new Date()): Promise<ReservationLinkFacts> {
  // A token of the wrong shape is refused without a query, and exactly as an unknown one is.
  if (typeof token !== "string" || !TOKEN.test(token)) throw new ReservationLinkNotValid("NOT_FOUND");
  // Only what a reader needs, as `readInvitation` selects: the hash is matched on and never returned,
  // so no later caller of this function can inherit it.
  const row = await db.reservationLink.findFirst({
    where: { tokenHash: hashReservationLinkToken(token) },
    select: { id: true, companyId: true, unitId: true, personId: true, holdFrom: true, holdUntil: true, depositMinor: true, currency: true, expiresAt: true, usedAt: true, revokedAt: true },
  });
  if (!row) throw new ReservationLinkNotValid("NOT_FOUND");
  if (row.usedAt) throw new ReservationLinkNotValid("USED");
  if (row.revokedAt) throw new ReservationLinkNotValid("REVOKED");
  if (row.expiresAt.getTime() <= now.getTime()) throw new ReservationLinkNotValid("EXPIRED");
  return {
    id: row.id,
    companyId: row.companyId,
    unitId: row.unitId,
    personId: row.personId,
    holdFrom: row.holdFrom,
    holdUntil: row.holdUntil,
    depositMinor: row.depositMinor,
    currency: row.currency,
    expiresAt: row.expiresAt,
  };
}

/**
 * The public page: the Unit, the quoted terms, and whose shopfront this is.
 *
 * WHAT IS ON IT, AND WHAT IS NOT. The client Company's name and logo - never ours (his section 9: "a
 * document the client sends their customer carries the client's logo"). The Unit as a description.
 * The terms as they were quoted. The named person's own FIRST name. Nothing else of anybody: no id of
 * any record, no phone, no surname, no tenant, no owner, no rent, no other link.
 */
export interface ReservationLinkPage {
  company: { name: string; logo: string | null };
  /** The expiry in the COMPANY's own words, the same string the message quoted. */
  expiresAtLocal: string;
  /** The zone those words are in, so a screen never has to guess which clock it is reading. */
  timezone: string;
  firstName: string | null;
  unit: {
    unitNumber: string;
    unitType: string | null;
    floorNumber: number | null;
    rooms: number | null;
    bathrooms: number | null;
    sizeSqm: number | null;
    imageUrl: string | null;
    buildingName: string | null;
    city: string | null;
  };
  terms: { holdFrom: string; holdUntil: string; depositMinor: number; currency: string };
  expiresAt: string;
}

export async function reservationLinkPage(token: unknown, db: Db = defaultDb(), now: Date = new Date()): Promise<ReservationLinkPage> {
  const link = await readReservationLink(db, token, now);
  const [company, unit, person] = await Promise.all([
    db.company.findFirst({ where: { id: link.companyId }, select: { name: true, logo: true, isDeleted: true, timezone: true } }),
    db.unit.findFirst({
      where: { id: link.unitId, companyId: link.companyId, isDeleted: false },
      select: { unitNumber: true, unitType: true, floorNumber: true, rooms: true, bathrooms: true, sizeSqm: true, imageUrl: true, buildingId: true },
    }),
    db.person.findFirst({ where: { id: link.personId, companyId: link.companyId }, select: { name: true } }),
  ]);
  // A link whose Company or Unit has since gone is, to the stranger, the same dead link.
  if (!company || company.isDeleted === true || !unit) throw new ReservationLinkNotValid("NOT_FOUND");
  const building = unit.buildingId
    ? await db.building.findFirst({ where: { id: unit.buildingId, companyId: link.companyId }, select: { name: true, city: true } })
    : null;
  return {
    company: { name: company.name, logo: company.logo ?? null },
    firstName: firstNameOf(person?.name),
    unit: {
      unitNumber: unit.unitNumber,
      unitType: unit.unitType ?? null,
      floorNumber: unit.floorNumber ?? null,
      rooms: unit.rooms ?? null,
      bathrooms: unit.bathrooms ?? null,
      sizeSqm: unit.sizeSqm ?? null,
      imageUrl: unit.imageUrl ?? null,
      buildingName: building?.name ?? null,
      city: building?.city ?? null,
    },
    terms: { holdFrom: isoDay(link.holdFrom), holdUntil: isoDay(link.holdUntil), depositMinor: link.depositMinor, currency: link.currency },
    expiresAt: link.expiresAt.toISOString(),
    /*
     * THE SAME WORDS THE MESSAGE USED (18 November 2026, from the review of the fix round).
     *
     * The SMS quotes the end on the COMPANY's clock - `localMinute(expiresAt, timezone)` - while this
     * payload sent only the UTC instant, which a browser renders in the PHONE's zone. For a prospect
     * in the company's own zone with a correctly set phone the two agree; for a traveller, or any
     * phone whose zone is wrong, the message and the page named different end times for the same
     * offer - and the page is the one a person trusts, because it is "the terms".
     *
     * So the company's rendering travels with the instant rather than being derived twice. The page
     * shows this string; `expiresAt` stays for anything that needs to compare times.
     */
    expiresAtLocal: localMinute(link.expiresAt, company.timezone),
    timezone: resolveCompanyTimeZone(company.timezone),
  };
}

/** A Unit's links, newest first, for staff. A scoped caller is refused a Unit outside their Buildings. */
export async function listReservationLinks(input: { companyId: string; unitId: unknown; scope?: PmRecordScope; now?: Date }, db: Db = defaultDb()): Promise<ReservationLinkView[]> {
  const now = input.now ?? new Date();
  if (typeof input.unitId !== "string" || !OBJECT_ID.test(input.unitId)) throw new ReservationRuleError("Choose the unit");
  const unit = await db.unit.findFirst({ where: { id: input.unitId, companyId: input.companyId, isDeleted: false }, select: { id: true } });
  if (!unit) throw new NotFoundError("Unit not found");
  if (input.scope) await assertPmRecordInScope(db, input.scope, { unitId: unit.id, what: `unit ${unit.id}` });
  const rows = await db.reservationLink.findMany({ where: { companyId: input.companyId, unitId: unit.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
  return rows.map((r) => viewOf(r, now));
}

// ------------------------------------------------------------------ revoke

/**
 * Staff withdraw a link before it is used. A stamp and a reason, by compare-and-set: a link that was
 * used or withdrawn in the meantime is refused, never stamped twice. The row stays.
 */
export async function revokeReservationLink(input: Who & { linkId: unknown; reason: unknown }, db: Db = defaultDb()): Promise<ReservationLinkView> {
  const now = input.now ?? new Date();
  if (typeof input.linkId !== "string" || !OBJECT_ID.test(input.linkId)) throw new NotFoundError("Link not found");
  const reason = typeof input.reason === "string" ? input.reason.trim().slice(0, 500) : "";
  if (!reason) throw new ReservationRuleError("Give the reason the link is withdrawn");
  const link = await db.reservationLink.findFirst({ where: { id: input.linkId, companyId: input.companyId } });
  if (!link) throw new NotFoundError("Link not found");
  if (input.scope) await assertPmRecordInScope(db, input.scope, { unitId: link.unitId, what: `reservation link ${link.id}` });
  if (link.usedAt) throw new ReservationLinkChanged("A reservation has already been recorded against this link, so it cannot be withdrawn");
  if (link.revokedAt) throw new ReservationLinkChanged("This link has already been withdrawn");

  const stamped = await db.reservationLink.updateMany({
    where: { id: link.id, companyId: input.companyId, ...STILL_OPEN },
    data: { revokedAt: now, revokedReason: reason },
  });
  if (stamped.count !== 1) throw new ReservationLinkChanged("The link was changed by someone else; reload it and try again");
  return viewOf({ ...link, revokedAt: now, revokedReason: reason }, now);
}

// ----------------------------------------------------------------- consume

/** What a link quoted, as a Reservation's event records it beside what was actually taken. */
export type QuotedByReservationLink = { id: string; quotedDepositMinor: number; quotedCurrency: string; quotedHoldFrom: string; quotedHoldUntil: string };

/**
 * THE FIGURES A LINK QUOTED, FOR THE RESERVATION'S EVENT (the owner, 18 November 2026, 20:15 section
 * 2.3: "Record the mismatch, do not refuse it ... Visible beats forbidden").
 *
 * A read and nothing else. It compares nothing, refuses nothing and warns of nothing: a prospect who
 * agrees a different deposit at the desk is doing a normal thing. `createReservation` puts the answer
 * on the event's facts as `reservationLink`, beside the `amountMinor`, `holdFrom` and `holdUntil` it
 * already writes there, in the same forms (integer minor units; an ISO instant), so the difference
 * can be read off one row. The link's own currency travels with its deposit, because a figure in
 * minor units says nothing without it.
 *
 * Null when the id is not a link of this Company. That is not this function's refusal to make:
 * `consumeReservationLink` runs after it in the same transaction and refuses, by name, rolling the
 * event back with everything else.
 */
export async function quotedByReservationLink(tx: Db, input: { companyId: string; linkId: unknown }): Promise<QuotedByReservationLink | null> {
  if (typeof input.linkId !== "string" || !OBJECT_ID.test(input.linkId)) return null;
  const link = await tx.reservationLink.findFirst({
    where: { id: input.linkId, companyId: input.companyId },
    select: { id: true, depositMinor: true, currency: true, holdFrom: true, holdUntil: true },
  });
  if (!link) return null;
  return {
    id: link.id,
    quotedDepositMinor: link.depositMinor,
    quotedCurrency: link.currency,
    quotedHoldFrom: link.holdFrom.toISOString(),
    quotedHoldUntil: link.holdUntil.toISOString(),
  };
}

/**
 * THE LINK IS CONSUMED WHEN THE DEPOSIT IS RECORDED. Called by `createReservation`, inside its
 * transaction, with the Reservation it has just written.
 *
 * It is one compare-and-set: the row is stamped only if it is this Company's, for this Unit and this
 * Person, still open and not yet expired. A second deposit naming the same link changes no row and is
 * refused, and because the refusal is thrown inside the transaction the Reservation, its cash and its
 * Journal Entry are all rolled back with it: no deposit is taken against a link that cannot be used.
 *
 * The caller here is signed-in staff, not a stranger, so the reason is said plainly.
 */
export async function consumeReservationLink(
  tx: Db,
  input: { companyId: string; linkId: unknown; reservationId: string; unitId: string; personId: string; now: Date },
): Promise<void> {
  if (typeof input.linkId !== "string" || !OBJECT_ID.test(input.linkId)) throw new ReservationRuleError("The reservation link was not found. No deposit was taken.");
  const stamped = await tx.reservationLink.updateMany({
    where: { id: input.linkId, companyId: input.companyId, unitId: input.unitId, personId: input.personId, expiresAt: { gt: input.now }, ...STILL_OPEN },
    data: { usedAt: input.now, usedReservationId: input.reservationId },
  });
  if (stamped.count === 1) return;

  // Nothing moved. Say which rule it was; every one of them leaves the link as it stood.
  const link = await tx.reservationLink.findFirst({ where: { id: input.linkId, companyId: input.companyId } });
  if (!link) throw new ReservationRuleError("The reservation link was not found. No deposit was taken.");
  if (link.unitId !== input.unitId) throw new ReservationRuleError("The reservation link is for another unit. No deposit was taken.");
  if (link.personId !== input.personId) throw new ReservationRuleError("The reservation link was sent to another person. No deposit was taken.");
  if (link.usedAt) throw new ReservationRuleError("A reservation has already been recorded against this link. No deposit was taken.");
  if (link.revokedAt) throw new ReservationRuleError("The reservation link was withdrawn. No deposit was taken.");
  throw new ReservationRuleError("The reservation link has expired. Record the deposit without it, or send a new link. No deposit was taken.");
}
