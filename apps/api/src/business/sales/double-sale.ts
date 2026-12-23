/**
 * Double-sale detection, run before a sale closes (Brief 8 section H). Section G calls
 * `assertNoDoubleSale(db, { companyId, dealId })` at closing (BRIEF-8-contracts.md §3).
 *
 * It refuses to close while any of these is unresolved:
 * - SAME_UNIT: the same Unit is in another live sale, or was sold to someone the title chain does
 *   not show ever receiving title;
 * - SAME_COORDINATES: another chain's coordinates are within the location radius;
 * - SAME_PLOT: another chain describes the same plot (parcel or plot number, or the same
 *   normalised description);
 * - SAME_ADDRESS: another chain names the same Address, or one that normalises to the same text;
 * - SHARED_PRIOR_OWNER: another chain has an owner, prior or current, who may be the same human (the
 *   same Person, a shared identity number, or, with no identity numbers to tell them apart, the same
 *   normalised name or phone), whatever the dates (brief 9 SA: R6-H-1 read as R7-H-1(a));
 * - NO_TITLE_CHAIN: the Unit has no chain, or one with no owner or nothing that places the plot,
 *   so the checks above could not run (brief 9 SA, review A3 H-2);
 * - SELLER_NOT_TITLE_HOLDER: the deal's seller is not the chain's current owner (brief 9 SA, H-1);
 * - SAME_UNIT_NUMBER: another Unit in the same Building has the same normalised unit number (R6-H-1).
 *
 * Brief 9 SA: coordinates, plot and parcel numbers and Addresses are compared on every value a
 * chain has ever held, not only the current one (H-3), and a match key carries the standing of the
 * other side's sales, so a clearance does not outlive a change in them (H-8).
 *
 * On a hit it BLOCKS: it records a DoubleSaleHold (everything matched, both parties, both chains,
 * with dates) and throws DoubleSaleBlocked carrying it. It never warns and carries on. A hold is
 * lifted only by an explicit, attributed, dated resolution (resolveDoubleSaleHold). A retried close
 * finds the same hold and is refused again; the same hits never make a second hold.
 *
 * The hold is written even when the caller's transaction is about to roll back: given a
 * transaction client, the hold goes through the global client (see `holdDb`).
 *
 * Thresholds: title/title-match-rules.ts (MATCH_THRESHOLDS). Sales area: reads core and platform.
 */
import crypto from "crypto";
import type { DoubleSaleHold, DoubleSaleResolution, Prisma } from "@prisma/client";
import { appendUnitEvent } from "@/business/core/unit-history.service";
import { findPersonIdByLogin } from "@/business/core/person.service";
import { assertSalesRecordInScope, type SalesRecordScope } from "./record-scope";
import { plainStateLabel } from "./state-labels";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/utils/errors";
import {
  addressKey,
  datesClose,
  dealStanding,
  describePlot,
  distanceMetres,
  identityKeys,
  isLocationEvidence,
  looseIdentityKeys,
  MATCH_THRESHOLDS,
  matchDescription,
  matchLocationLoose,
  personNameKey,
  phoneKey,
  unitNumberKey,
  type AddressText,
  type DatePrecision,
  type DealStanding,
} from "./title/title-match-rules";
import { loadTitleChainView, loadTitleChainViews, titleChainCompleteness, type PersonView, type TitleChainView } from "./title/title-chain.service";

type Db = Prisma.TransactionClient;

export type DoubleSaleMatchKind =
  | "SAME_UNIT"
  | "SAME_COORDINATES"
  | "SAME_PLOT"
  | "SAME_ADDRESS"
  | "SHARED_PRIOR_OWNER"
  | "NO_TITLE_CHAIN"
  // ----- brief 9 SA -----
  | "SELLER_NOT_TITLE_HOLDER"
  | "SAME_UNIT_NUMBER";
// ----- end brief 9 SA -----

export type PartyBrief = { personId: string | null; name: string | null; identityNumbers: string[] };
export type CounterpartDeal = {
  dealId: string;
  state: string;
  standing: DealStanding;
  buyer: PartyBrief;
  events: Array<{ fromState: string | null; toState: string; occurredAt: string }>;
};
export type DoubleSaleMatch = {
  /** Stable identity of the hit: a resolution clears exactly these keys. */
  key: string;
  kind: DoubleSaleMatchKind;
  /** One sentence: what matched, against which deal or chain. */
  summary: string;
  detail: Record<string, unknown>;
  counterpart: { unitId: string | null; unitNumber: string | null; titleChainId: string | null; deals: CounterpartDeal[] };
};

export type ChainBrief = {
  titleChainId: string;
  unitId: string;
  unitNumber: string | null;
  plotNumber: string | null;
  parcelNumber: string | null;
  plotDescription: string | null;
  coordinates: { latitude: number; longitude: number; accuracyM: number | null } | null;
  address: string | null;
  owners: Array<{ sequence: number; personId: string; name: string | null; identityNumbers: string[]; acquiredOn: string | null; relinquishedOn: string | null }>;
  completenessScore: number;
};

/** The printable record a hold carries: self-contained, so it reads the same after records change. */
export type DoubleSaleRecord = {
  raisedAt: string;
  thisSale: { dealId: string; state: string; unitId: string; unitNumber: string | null; buyer: PartyBrief; seller: PartyBrief | null; chain: ChainBrief | null };
  matches: DoubleSaleMatch[];
  counterparts: Array<{ unitId: string | null; unitNumber: string | null; chain: ChainBrief | null; deals: CounterpartDeal[] }>;
};

export class DoubleSaleBlocked extends ConflictError {
  readonly code = "DOUBLE_SALE_BLOCKED";
  /** The hold that blocks this close (the newest, when several do). */
  readonly hold: DoubleSaleHold;
  /** Every hold that blocks it. */
  readonly holds: DoubleSaleHold[];
  constructor(hold: DoubleSaleHold, holds: DoubleSaleHold[] = [hold]) {
    const matches = (hold.matches as unknown as DoubleSaleMatch[]) ?? [];
    super(
      `Sale refused: possible double sale, hold ${hold.id} (${hold.status === "OPEN" ? "open" : "upheld"}). ` +
        matches.map((m) => m.summary).join(" ") +
        " Resolve the hold, with the parties, before closing.",
    );
    this.hold = hold;
    this.holds = holds;
  }
}

// ------------------------------------------------------------------ reading

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const dayOf = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "no date");

function party(p: PersonView | null | undefined, fallbackId: string | null = null): PartyBrief {
  return { personId: p?.id ?? fallbackId, name: p?.name ?? null, identityNumbers: p ? identityKeys(p) : [] };
}

type Who = { same: boolean; how: string };
const NOT_SAME: Who = { same: false, how: "" };

/**
 * The same human, for certain: the same Person row, or two rows sharing a normalised identity
 * number. Used wherever a match LETS something through (the seller holds the title; a closed sale's
 * buyer is on the chain), so a look-alike can never satisfy it.
 */
function sameHuman(a: PersonView | null | undefined, b: PersonView | null | undefined): Who {
  if (!a || !b) return NOT_SAME;
  if (a.id === b.id) return { same: true, how: "the same Person" };
  const shared = identityKeys(a).filter((k) => identityKeys(b).includes(k));
  return shared.length ? { same: true, how: `two Person records sharing identity number ${shared.join(", ")}` } : NOT_SAME;
}

// ----- brief 9 SA (review A3 H-7, H-16) -----
/**
 * Possibly the same human: sameHuman, or (cannot be ruled out) identity numbers that differ only in
 * leading zeros, or, when the two records do not carry different identity numbers, the same full
 * name once Somali spelling is normalised, or the same phone number. Used wherever a match BLOCKS.
 * ADR-003 makes duplicate Person rows normal, and informal chains often carry no identity number.
 */
function possiblySamePerson(a: PersonView | null | undefined, b: PersonView | null | undefined): Who {
  const certain = sameHuman(a, b);
  if (certain.same || !a || !b) return certain;
  const loose = looseIdentityKeys(a).filter((k) => looseIdentityKeys(b).includes(k));
  if (loose.length) return { same: true, how: `two Person records whose identity numbers differ only in leading zeros (${loose.join(", ")})` };
  if (identityKeys(a).length && identityKeys(b).length) return NOT_SAME; // two different identity numbers: two people
  const na = personNameKey(a.name);
  if (na && na === personNameKey(b.name)) {
    return { same: true, how: `two Person records with the same name once spelling is normalised ("${a.name}" / "${b.name}") and no identity number to tell them apart` };
  }
  const pa = phoneKey(a.phone);
  if (pa && pa === phoneKey(b.phone)) return { same: true, how: "two Person records with the same phone number and no identity number to tell them apart" };
  return NOT_SAME;
}
// ----- end brief 9 SA -----

function chainBrief(view: TitleChainView): ChainBrief {
  const c = view.chain;
  const a = view.address;
  return {
    titleChainId: c.id,
    unitId: c.unitId,
    unitNumber: view.unit?.unitNumber ?? null,
    plotNumber: c.plotNumber,
    parcelNumber: c.parcelNumber,
    plotDescription: c.plotDescription,
    coordinates: c.latitude !== null && c.longitude !== null ? { latitude: c.latitude, longitude: c.longitude, accuracyM: c.coordinateAccuracyM } : null,
    address: a ? [a.line, a.street, a.locality, a.city, a.country].filter(Boolean).join(", ") || null : null,
    owners: view.links.map((l) => ({
      sequence: l.sequence,
      personId: l.ownerPersonId,
      name: l.owner?.name ?? null,
      identityNumbers: l.owner ? identityKeys(l.owner) : [],
      acquiredOn: iso(l.acquiredOn),
      relinquishedOn: iso(l.relinquishedOn),
    })),
    completenessScore: titleChainCompleteness(view).score,
  };
}

async function loadCompanyChains(db: Db, companyId: string, exceptChainId: string | null): Promise<TitleChainView[]> {
  return (await loadTitleChainViews(db, { companyId })).filter((v) => v.chain.id !== exceptChainId);
}

const PERSON_FIELDS = { id: true, name: true, idType: true, nationalId: true, passportNumber: true, phone: true, isCompanySelf: true, isDeleted: true } as const;

type CounterpartWithPersons = CounterpartDeal & { buyerPerson: PersonView | null; sellerPerson: PersonView | null };

/** Deals on a Unit, with their buyers' and sellers' Persons (kept out of the record) and dated events. */
async function counterpartDeals(db: Db, companyId: string, unitId: string, exceptDealId: string): Promise<CounterpartWithPersons[]> {
  const deals = await db.deal.findMany({ where: { companyId, unitId }, orderBy: { id: "asc" } });
  const out: CounterpartWithPersons[] = [];
  for (const d of deals) {
    if (d.id === exceptDealId) continue;
    const [buyer, seller, events] = await Promise.all([
      db.person.findFirst({ where: { id: d.buyerPersonId }, select: PERSON_FIELDS }),
      d.sellerPersonId ? db.person.findFirst({ where: { id: d.sellerPersonId }, select: PERSON_FIELDS }) : Promise.resolve(null),
      db.dealEvent.findMany({ where: { dealId: d.id }, orderBy: [{ occurredAt: "asc" }, { id: "asc" }] }),
    ]);
    out.push({
      dealId: d.id,
      state: String(d.state),
      standing: dealStanding(String(d.state)),
      buyer: party(buyer as PersonView | null, d.buyerPersonId),
      buyerPerson: (buyer as PersonView | null) ?? null,
      sellerPerson: (seller as PersonView | null) ?? null,
      events: events.map((e) => ({ fromState: e.fromState === null ? null : String(e.fromState), toState: String(e.toState), occurredAt: e.occurredAt.toISOString() })),
    });
  }
  return out;
}

const brief = ({ buyerPerson: _p, sellerPerson: _s, ...d }: CounterpartDeal & { buyerPerson?: unknown; sellerPerson?: unknown }): CounterpartDeal => d;

// ----- brief 9 SA (review A3 H-8) -----
/**
 * The standing of the sales on a counterpart, as part of a match key: a clearance covers exactly its
 * keys, so a clearance given while the other unit was in no sale, or in a live offer, does not cover
 * it once that sale has closed (or a new one has opened). Dead deals are left out.
 */
function standingKey(deals: CounterpartDeal[]): string {
  const live = deals.filter((d) => d.standing !== "DEAD").map((d) => `${d.dealId}:${d.standing}`).sort();
  return live.length ? live.join(",") : "NO_SALE";
}
// ----- end brief 9 SA -----

// ----- brief 9 SA (review A3 H-3) -----
/** How a chain identifies its plot: the fields `updateTitleChainLocation` may edit. */
type ChainIdentifiers = {
  plotNumber: string | null;
  parcelNumber: string | null;
  plotDescription: string | null;
  latitude: number | null;
  longitude: number | null;
  coordinateAccuracyM: number | null;
  /** The precision recorded at entry (re-check N-1); null for a reading recorded before it was kept. */
  coordinateDecimals: number | null;
  addressId: string | null;
};
type IdentifierState = ChainIdentifiers & { earlier: boolean; address: AddressText | null };
const IDENTIFIER_KEYS = ["plotNumber", "parcelNumber", "plotDescription", "latitude", "longitude", "coordinateAccuracyM", "coordinateDecimals", "addressId"] as const;

/**
 * Every set of identifiers each chain has ever held: the current one, then each earlier one,
 * replayed backwards from the CHAIN_LOCATION_CHANGED facts written to Unit History on every edit
 * (title-chain.service.ts). Identifiers are edited in place, so a plot moved away before the first
 * check, and moved back after the close, would otherwise never be compared at all.
 */
async function identifierHistory(db: Db, companyId: string, views: TitleChainView[]): Promise<Map<string, IdentifierState[]>> {
  const ids = views.map((v) => v.chain.id);
  const events = ids.length
    ? await db.unitEvent.findMany({ where: { companyId, sourceKind: "TITLE_CHAIN", sourceRef: { in: ids } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] })
    : [];
  const changes = new Map<string, Array<Record<string, unknown>>>();
  for (const e of events) {
    const facts = ((e.summary as { facts?: Record<string, unknown> } | null)?.facts ?? {}) as Record<string, unknown>;
    if (facts.kind !== "CHAIN_LOCATION_CHANGED" || !facts.before || typeof facts.before !== "object") continue;
    changes.set(e.sourceRef, [...(changes.get(e.sourceRef) ?? []), facts.before as Record<string, unknown>]);
  }
  const addressIds = new Set<string>();
  const raw = new Map<string, ChainIdentifiers[]>();
  for (const v of views) {
    let state: ChainIdentifiers = Object.fromEntries(IDENTIFIER_KEYS.map((k) => [k, v.chain[k] ?? null])) as ChainIdentifiers;
    const states = [state];
    for (const before of [...(changes.get(v.chain.id) ?? [])].reverse()) {
      state = { ...state };
      for (const k of IDENTIFIER_KEYS) if (k in before) (state as Record<string, unknown>)[k] = before[k] ?? null;
      // An earlier reading whose edit recorded no precision (a fact from before re-check N-1) has
      // none, and under round 7's N-1 a reading with no stated precision is no location evidence.
      if (("latitude" in before || "longitude" in before) && !("coordinateDecimals" in before)) state.coordinateDecimals = null;
      states.push(state);
    }
    for (const s of states) if (s.addressId) addressIds.add(s.addressId);
    raw.set(v.chain.id, states);
  }
  const known = new Map(views.flatMap((v) => (v.address ? [[v.address.id, v.address] as const] : [])));
  const missing = [...addressIds].filter((id) => !known.has(id));
  if (missing.length) for (const a of await db.address.findMany({ where: { id: { in: missing } } })) known.set(a.id, a);
  const out = new Map<string, IdentifierState[]>();
  for (const [chainId, states] of raw) {
    const seen = new Set<string>();
    out.set(
      chainId,
      states.flatMap((s, i) => {
        const sig = JSON.stringify(IDENTIFIER_KEYS.map((k) => s[k]));
        if (seen.has(sig)) return [];
        seen.add(sig);
        return [{ ...s, earlier: i > 0, address: s.addressId ? (known.get(s.addressId) ?? null) : null }];
      }),
    );
  }
  return out;
}

const coordsOf = (s: ChainIdentifiers) =>
  s.latitude !== null && s.longitude !== null ? { latitude: s.latitude, longitude: s.longitude, accuracyM: s.coordinateAccuracyM, decimals: s.coordinateDecimals } : null;
const plotOf = (s: IdentifierState) => describePlot({ plotNumber: s.plotNumber, parcelNumber: s.parcelNumber, description: s.plotDescription, address: s.address });

// ----- brief 11 S11 (round 7, R7-SA-8): the shared-owner rule is a proxy, so it behaves like one -----
/**
 * Whether two chains are already told apart by the evidence that places them, so a shared owner
 * proves nothing about them (R7-SA-8). The shared-owner test is a proxy for "these two chains might
 * be the same land", used when the location evidence cannot settle it. Two chains are distinguished
 * when, on their CURRENT identifiers:
 * - both carry coordinates that count as location evidence (round 7 N-1) and no reading of any
 *   pair of values the chains have held fell within the radius (`loc` is null); or
 * - both carry a plot identity (a plot or parcel number) and no pair matched (`plot` is null; a
 *   plot number shared across two districts is told apart too, SA-RD-7's veto).
 * A chain with no usable location and no plot identity distinguishes nothing: then the shared
 * owner is the only signal there is, and the rule fires as before (P11 and P12).
 */
export type ChainDistinction = { by: "LOCATION" | "PLOT_IDENTITY"; detail: string };
function distinguishedBy(mine: IdentifierState | null, theirs: IdentifierState | null, matched: { loc: boolean; plot: boolean }): ChainDistinction | null {
  if (!mine || !theirs) return null;
  const ca = coordsOf(mine);
  const cb = coordsOf(theirs);
  if (ca && cb && isLocationEvidence(ca) && isLocationEvidence(cb) && !matched.loc) {
    return { by: "LOCATION", detail: `coordinates ${Math.round(distanceMetres(ca, cb))} m apart (more than ${MATCH_THRESHOLDS.sameLocationRadiusM} m in every reading)` };
  }
  const pa = plotOf(mine);
  const pb = plotOf(theirs);
  const keysA = [...pa.plotKeys, ...pa.parcelKeys];
  const keysB = [...pb.plotKeys, ...pb.parcelKeys];
  if (keysA.length && keysB.length && !matched.plot) {
    return { by: "PLOT_IDENTITY", detail: `plot ${keysA.join("/")} here, plot ${keysB.join("/")} there` };
  }
  return null;
}

/**
 * SA's option (d), kept as a secondary filter: the title links written by a sale that closed
 * through the system (recordSaleOnTitleChain marks its link's Unit Event LINK_RECORDED_BY_SALE).
 * A shared owner whose link on the other chain the system itself wrote at a checked close is no
 * double-sale signal.
 */
async function systemSaleLinkIds(db: Db, companyId: string, views: TitleChainView[]): Promise<Set<string>> {
  const linkIds = views.flatMap((v) => v.links.map((l) => l.id));
  if (!linkIds.length) return new Set();
  const events = await db.unitEvent.findMany({ where: { companyId, sourceKind: "TITLE_LINK", sourceRef: { in: linkIds } }, select: { sourceRef: true, summary: true } });
  return new Set(events.filter((e) => ((e.summary as { facts?: { kind?: unknown } } | null)?.facts?.kind ?? null) === "LINK_RECORDED_BY_SALE").map((e) => e.sourceRef));
}
// ----- end brief 11 S11 -----

/**
 * Whether a chain gives a check anything to compare (review A3 H-2): an owner, and some way to place
 * the plot. Round 7 N-1 (the owner): coordinates place the plot only when they count as location
 * evidence (precise enough for the 15 m radius); coarser ones are no location evidence at all.
 */
function emptyChainReason(view: TitleChainView): string | null {
  const c = view.chain;
  const located =
    c.latitude !== null && c.longitude !== null && isLocationEvidence({ latitude: c.latitude, longitude: c.longitude, accuracyM: c.coordinateAccuracyM, decimals: c.coordinateDecimals });
  const placed = located || !!c.plotNumber?.trim() || !!c.parcelNumber?.trim() || !!c.addressId || /\d/.test(c.plotDescription ?? "");
  const nothing = "nothing that places the plot (no coordinates precise enough to count, plot or parcel number, Address, or numbered description)";
  if (!view.links.length && !placed) return `no owner and ${nothing}`;
  if (!view.links.length) return "no owner";
  if (!placed) return nothing;
  return null;
}
// ----- end brief 9 SA -----

export type DoubleSaleCheck = {
  deal: { id: string; unitId: string; state: string; buyerPersonId: string };
  chain: TitleChainView | null;
  matches: DoubleSaleMatch[];
  record: DoubleSaleRecord;
};

/**
 * Every hit for a deal, without writing anything. `assertNoDoubleSale` is this plus the hold.
 * Used directly only by the preview endpoint; closing always goes through assertNoDoubleSale.
 */
export async function findDoubleSaleHits(db: Db, args: { companyId: string; dealId: string; now?: Date }): Promise<DoubleSaleCheck> {
  const deal = await db.deal.findFirst({ where: { id: args.dealId, companyId: args.companyId } });
  if (!deal) throw new NotFoundError("Deal not found");
  const unit = await db.unit.findFirst({ where: { id: deal.unitId }, select: { id: true, unitNumber: true, buildingId: true } });
  const chain = await loadTitleChainView(db, { companyId: args.companyId, unitId: deal.unitId });
  const buyer = await db.person.findFirst({ where: { id: deal.buyerPersonId }, select: PERSON_FIELDS });
  const seller = deal.sellerPersonId ? await db.person.findFirst({ where: { id: deal.sellerPersonId }, select: PERSON_FIELDS }) : null;
  const matches: DoubleSaleMatch[] = [];
  const counterparts = new Map<string, { unitId: string | null; unitNumber: string | null; chain: ChainBrief | null; deals: CounterpartDeal[] }>();
  const unitLabel = unit?.unitNumber ?? deal.unitId;
  const chainOwners = chain?.links ?? [];

  // ---- SAME_UNIT
  const sameUnitDeals = await counterpartDeals(db, args.companyId, deal.unitId, deal.id);
  for (const other of sameUnitDeals) {
    if (other.standing === "DEAD") continue;
    let why: string | null = null;
    if (other.standing === "LIVE") {
      why = `Unit ${unitLabel} is already in another live sale, deal ${other.dealId} (${plainStateLabel(other.state)}) to ${other.buyer.name ?? "an unnamed buyer"}.`;
    } else {
      // A closed sale is a resale only when the chain shows title passing from that sale's seller
      // to its buyer (brief 9 SA, review A3 H-1, P6b: a buyer who is on the chain only as an owner
      // from before that seller does not count), and the buyer now is not the same human again.
      const otherBuyer = other.buyerPerson ?? ({ id: other.buyer.personId ?? "" } as PersonView);
      const sellerSeq = other.sellerPerson ? Math.max(0, ...chainOwners.filter((l) => sameHuman(l.owner, other.sellerPerson).same).map((l) => l.sequence)) : 0;
      const buyerLink = chainOwners.find((l) => l.sequence > sellerSeq && sameHuman(l.owner, otherBuyer).same);
      const sameBuyer = possiblySamePerson(buyer as PersonView | null, otherBuyer).same;
      if (!buyerLink) {
        why = `Unit ${unitLabel} was already sold, deal ${other.dealId} to ${other.buyer.name ?? "an unnamed buyer"}, and the title chain does not show title passing to that buyer.`;
      } else if (sameBuyer) {
        why = `Unit ${unitLabel} was already sold to this same buyer, deal ${other.dealId}.`;
      }
    }
    if (why) {
      matches.push({
        key: `SAME_UNIT:${other.dealId}:${other.standing}`,
        kind: "SAME_UNIT",
        summary: why,
        detail: { otherDealId: other.dealId, otherState: other.state, standing: other.standing },
        counterpart: { unitId: deal.unitId, unitNumber: unit?.unitNumber ?? null, titleChainId: chain?.chain.id ?? null, deals: [brief(other)] },
      });
      counterparts.set(`unit:${deal.unitId}`, { unitId: deal.unitId, unitNumber: unit?.unitNumber ?? null, chain: chain ? chainBrief(chain) : null, deals: sameUnitDeals.map(brief) });
    }
  }

  // ---- NO_TITLE_CHAIN: none, or one with nothing to compare (brief 9 SA, review A3 H-2)
  if (!chain) {
    matches.push({
      key: `NO_TITLE_CHAIN:${deal.unitId}`,
      kind: "NO_TITLE_CHAIN",
      summary: `Unit ${unitLabel} has no title evidence chain, so its coordinates, plot description and prior owners could not be checked against other sales.`,
      detail: { unitId: deal.unitId },
      counterpart: { unitId: null, unitNumber: null, titleChainId: null, deals: [] },
    });
  } else {
    const empty = emptyChainReason(chain);
    if (empty) {
      matches.push({
        key: `NO_TITLE_CHAIN:${deal.unitId}:EMPTY`,
        kind: "NO_TITLE_CHAIN",
        summary: `Unit ${unitLabel} has a title evidence chain with ${empty}, so it could not be checked against other sales.`,
        detail: { unitId: deal.unitId, titleChainId: chain.chain.id, reason: empty },
        counterpart: { unitId: null, unitNumber: null, titleChainId: chain.chain.id, deals: [] },
      });
    }
  }

  // ---- SELLER_NOT_TITLE_HOLDER (brief 9 SA, review A3 H-1): the deal's seller must be the chain's
  // current owner, the last link, who has not given the title up. Certain identity only.
  if (chain && chainOwners.length) {
    const last = chainOwners[chainOwners.length - 1];
    const holds = !!seller && sameHuman(seller as PersonView, last.owner).same && !last.relinquishedOn;
    if (!holds) {
      const sellerName = seller?.name ?? (deal.sellerPersonId ? "the seller" : "no seller");
      const reason = !seller
        ? "the deal names no seller"
        : !sameHuman(seller as PersonView, last.owner).same
          ? `the chain's current owner is ${last.owner?.name ?? "another person"} (owner ${last.sequence})`
          : `${last.owner?.name ?? "the current owner"} gave up title on ${dayOf(last.relinquishedOn)}`;
      matches.push({
        key: `SELLER_NOT_TITLE_HOLDER:${deal.sellerPersonId ?? "none"}:${last.id}`,
        kind: "SELLER_NOT_TITLE_HOLDER",
        summary: `The seller on this deal, ${sellerName}, does not hold the title of unit ${unitLabel}: ${reason}.`,
        detail: { sellerPersonId: deal.sellerPersonId ?? null, currentOwner: { titleLinkId: last.id, sequence: last.sequence, personId: last.ownerPersonId, relinquishedOn: iso(last.relinquishedOn) } },
        counterpart: { unitId: deal.unitId, unitNumber: unit?.unitNumber ?? null, titleChainId: chain.chain.id, deals: [] },
      });
      counterparts.set(`unit:${deal.unitId}`, { unitId: deal.unitId, unitNumber: unit?.unitNumber ?? null, chain: chainBrief(chain), deals: sameUnitDeals.map(brief) });
    }
  }

  // ---- SAME_UNIT_NUMBER (brief 9 SA, R6-H-1): one flat recorded as two Units in one Building
  // ("3A" and "3-A"), whatever either chain says.
  if (unit?.buildingId) {
    const myKey = unitNumberKey(unit.unitNumber);
    const siblings = myKey ? await db.unit.findMany({ where: { companyId: args.companyId, buildingId: unit.buildingId }, select: { id: true, unitNumber: true, isDeleted: true } }) : [];
    for (const s of siblings) {
      if (s.id === unit.id || s.isDeleted || unitNumberKey(s.unitNumber) !== myKey) continue;
      const deals = (await counterpartDeals(db, args.companyId, s.id, deal.id)).map(brief);
      const live = deals.filter((d) => d.standing !== "DEAD");
      matches.push({
        key: `SAME_UNIT_NUMBER:${s.id}|${standingKey(deals)}`,
        kind: "SAME_UNIT_NUMBER",
        summary:
          `Unit ${unitLabel} and unit ${s.unitNumber} in the same building are the same unit number once written the same way (${myKey}): one flat may be recorded twice.` +
          (live.length ? ` That unit is in ${live.map((d) => `deal ${d.dealId} (${plainStateLabel(d.state)}) to ${d.buyer.name ?? "an unnamed buyer"}`).join(", ")}.` : " That unit is in no live or closed sale."),
        detail: { unitNumberKey: myKey, mine: unit.unitNumber, theirs: s.unitNumber },
        counterpart: { unitId: s.id, unitNumber: s.unitNumber, titleChainId: null, deals },
      });
      counterparts.set(`unit:${s.id}`, { unitId: s.id, unitNumber: s.unitNumber, chain: null, deals });
    }
  }

  // ---- the chain against every other chain of the Company
  if (chain) {
    const others = await loadCompanyChains(db, args.companyId, chain.chain.id);
    const history = await identifierHistory(db, args.companyId, [chain, ...others]);
    const mineStates = history.get(chain.chain.id) ?? [];
    // brief 11 S11 (R7-SA-8, SA's option (d)): links the system wrote at a checked close.
    const systemSaleLinks = await systemSaleLinkIds(db, args.companyId, [chain, ...others]);
    for (const other of others) {
      // Units in one Building share their coordinates, plot and Address by nature (flats in a
      // block), so those are not compared (R6-H-1 keeps that). Owners still are (brief 9 SA,
      // review A3 H-11), except the first owner on both chains: the developer of the block.
      const sameBuilding = !!unit?.buildingId && other.unit?.buildingId === unit.buildingId;
      const found: Array<Omit<DoubleSaleMatch, "counterpart">> = [];
      const where = `chain ${other.chain.id} (unit ${other.unit?.unitNumber ?? other.chain.unitId})`;
      const theirStates = history.get(other.chain.id) ?? [];
      const earlierNote = (a: IdentifierState, b: IdentifierState) =>
        a.earlier && b.earlier
          ? " (both values were recorded earlier and have since been changed)"
          : a.earlier
            ? " (this unit's value was recorded earlier and has since been changed)"
            : b.earlier
              ? " (that chain's value was recorded earlier and has since been changed)"
              : "";

      // brief 11 S11 (R7-SA-8): whether location or plot identity already tells the chains apart.
      // Units in one Building are not compared on either, so they are never distinguished here.
      let distinction: ChainDistinction | null = null;
      if (!sameBuilding) {
        // Brief 9 SA (review A3 H-3): every pair of values the two chains have ever held.
        let loc: { m: NonNullable<ReturnType<typeof matchLocationLoose>>; a: IdentifierState; b: IdentifierState } | null = null;
        let plot: { m: NonNullable<ReturnType<typeof matchDescription>>; a: IdentifierState; b: IdentifierState } | null = null;
        let addr: { sameRow: boolean; key: string; a: IdentifierState; b: IdentifierState } | null = null;
        for (const a of mineStates) {
          for (const b of theirStates) {
            if (!loc) {
              const m = matchLocationLoose(coordsOf(a), coordsOf(b));
              if (m) loc = { m, a, b };
            }
            if (!plot) {
              const m = matchDescription(plotOf(a), plotOf(b));
              if (m) plot = { m, a, b };
            }
            if (!addr) {
              const sameRow = !!a.addressId && a.addressId === b.addressId;
              const ka = addressKey(a.address);
              if (sameRow || (ka && ka === addressKey(b.address))) addr = { sameRow, key: ka || addressKey(b.address), a, b };
            }
          }
        }
        if (loc) {
          const how = loc.m.reading === "SWAPPED" ? " once latitude and longitude are swapped" : loc.m.reading === "DEGREES_MINUTES" ? " once one reading is read as degrees and minutes" : "";
          found.push({
            key: `SAME_COORDINATES:${other.chain.id}`,
            kind: "SAME_COORDINATES",
            summary:
              (loc.m.identical ? `The same coordinates${how} are recorded on ${where}` : `Coordinates ${loc.m.distanceM} m apart${how} (within ${loc.m.radiusM} m) are recorded on ${where}`) +
              `${earlierNote(loc.a, loc.b)}.`,
            detail: { distanceM: loc.m.distanceM, radiusM: loc.m.radiusM, reading: loc.m.reading, mine: coordsOf(loc.a), theirs: coordsOf(loc.b), mineEarlier: loc.a.earlier, theirsEarlier: loc.b.earlier },
          });
        }
        if (plot) {
          found.push({
            key: `SAME_PLOT:${other.chain.id}`,
            kind: "SAME_PLOT",
            summary: `The same plot appears to be described on ${where}: ${plot.m.detail}${earlierNote(plot.a, plot.b)}.`,
            detail: {
              reason: plot.m.reason,
              mine: { plotNumber: plot.a.plotNumber, parcelNumber: plot.a.parcelNumber, description: plot.a.plotDescription, earlier: plot.a.earlier },
              theirs: { plotNumber: plot.b.plotNumber, parcelNumber: plot.b.parcelNumber, description: plot.b.plotDescription, earlier: plot.b.earlier },
            },
          });
        }
        if (addr) {
          found.push({
            key: `SAME_ADDRESS:${other.chain.id}`,
            kind: "SAME_ADDRESS",
            summary: `${addr.sameRow ? "The same Address record" : "An Address with the same text"} is named on ${where}${earlierNote(addr.a, addr.b)}.`,
            detail: { addressId: addr.a.addressId, otherAddressId: addr.b.addressId, normalised: addr.key },
          });
        }
        distinction = distinguishedBy(mineStates[0] ?? null, theirStates[0] ?? null, { loc: !!loc, plot: !!plot });
      }

      // brief 11 S11 (round 7, R7-SA-8): the shared-owner rule below is a SECONDARY check. It fires
      // only when location and plot identity do not already tell the two chains apart: a
      // subdivider's 80 plots have 80 locations and 80 plot numbers and separate themselves, while
      // P11 and P12 (no identifiers, or matching ones) are still caught. And (SA's option (d)) not
      // when the owner's link on the other chain was written by a closed system sale.
      // ---- SHARED_PRIOR_OWNER (brief 9 SA: R6-H-1 and R7-H-1(a), review A3 H-5): an owner on both
      // chains who GAVE UP title on at least one of them matches whatever the dates. Selling, waiting
      // years and selling again is the textbook double sale, and the gap between the two sales is
      // the method. An owner still current on both chains has sold neither: that is a person who
      // owns two units (re-check N-2 counted 25% of a clean book's sales held by it), and matches
      // only when the two acquisition dates are close (one deed recorded twice). Round 7 R7-SA-1.
      for (const la of distinction ? [] : chain.links) {
        for (const lb of other.links) {
          if (la.owner?.isCompanySelf || lb.owner?.isCompanySelf) continue;
          if (sameBuilding && la.sequence === 1 && lb.sequence === 1) continue;
          if (systemSaleLinks.has(lb.id)) continue;
          const who = possiblySamePerson(la.owner, lb.owner);
          if (!who.same) continue;
          const name = la.owner?.name ?? lb.owner?.name ?? "an owner";
          const span = (l: typeof la) => `${dayOf(l.acquiredOn)} to ${l.relinquishedOn ? dayOf(l.relinquishedOn) : "now"}`;
          const pairs: Array<[string, Date | null, DatePrecision, Date | null, DatePrecision]> = [
            ["acquired", la.acquiredOn, la.acquiredOnPrecision as DatePrecision, lb.acquiredOn, lb.acquiredOnPrecision as DatePrecision],
            ["gave up", la.relinquishedOn, la.relinquishedOnPrecision as DatePrecision, lb.relinquishedOn, lb.relinquishedOnPrecision as DatePrecision],
          ];
          const close = pairs
            .map(([what, a, pa, b, pb]) => ({ what, a, b, ...datesClose({ date: a, precision: pa }, { date: b, precision: pb }) }))
            .filter((p) => p.close);
          const gaveUp = !!la.relinquishedOn || !!lb.relinquishedOn;
          if (!gaveUp && !close.length) continue;
          const current = !la.relinquishedOn && la.sequence === chain.links[chain.links.length - 1]?.sequence ? " (the current owner here)" : "";
          found.push({
            key: `SHARED_PRIOR_OWNER:${other.chain.id}:${la.id}:${lb.id}`,
            kind: "SHARED_PRIOR_OWNER",
            summary:
              `${name}${current} is an owner on both chains (${who.how}): here ${span(la)}, there ${span(lb)}` +
              (close.length
                ? `; ${close.map((p) => `${p.what} on ${dayOf(p.a)} and ${dayOf(p.b)}`).join("; ")}, within ${close[0].windowDays} days`
                : "; an owner who gave up title on one chain matches whatever the dates") +
              `, on ${where}.`,
            detail: {
              how: who.how,
              mine: { titleLinkId: la.id, sequence: la.sequence, personId: la.ownerPersonId, acquiredOn: iso(la.acquiredOn), relinquishedOn: iso(la.relinquishedOn) },
              theirs: { titleLinkId: lb.id, sequence: lb.sequence, personId: lb.ownerPersonId, acquiredOn: iso(lb.acquiredOn), relinquishedOn: iso(lb.relinquishedOn) },
              closeDates: close.map((p) => ({ what: p.what, days: p.days, windowDays: p.windowDays })),
            },
          });
        }
      }

      if (found.length) {
        const deals = (await counterpartDeals(db, args.companyId, other.chain.unitId, deal.id)).map(brief);
        const counterpart = { unitId: other.chain.unitId, unitNumber: other.unit?.unitNumber ?? null, titleChainId: other.chain.id, deals };
        const standing = standingKey(deals);
        for (const f of found) {
          const live = deals.filter((d) => d.standing !== "DEAD");
          const suffix = live.length ? ` That unit is in ${live.map((d) => `deal ${d.dealId} (${plainStateLabel(d.state)}) to ${d.buyer.name ?? "an unnamed buyer"}`).join(", ")}.` : " That unit is in no live or closed sale.";
          matches.push({ ...f, key: `${f.key}|${standing}`, summary: f.summary + suffix, counterpart });
        }
        counterparts.set(`chain:${other.chain.id}`, { unitId: other.chain.unitId, unitNumber: other.unit?.unitNumber ?? null, chain: chainBrief(other), deals });
      }
    }
  }

  matches.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const sellerLink = chain?.links[chain.links.length - 1];
  const record: DoubleSaleRecord = {
    raisedAt: (args.now ?? new Date()).toISOString(),
    thisSale: {
      dealId: deal.id,
      state: String(deal.state),
      unitId: deal.unitId,
      unitNumber: unit?.unitNumber ?? null,
      buyer: party(buyer as PersonView | null, deal.buyerPersonId),
      seller: sellerLink ? party(sellerLink.owner, sellerLink.ownerPersonId) : null,
      chain: chain ? chainBrief(chain) : null,
    },
    matches,
    counterparts: [...counterparts.values()],
  };
  return { deal: { id: deal.id, unitId: deal.unitId, state: String(deal.state), buyerPersonId: deal.buyerPersonId }, chain, matches, record };
}

// ------------------------------------------------------------------ holding

export function holdFingerprint(keys: string[]): string {
  return crypto.createHash("sha256").update([...new Set(keys)].sort().join("\n")).digest("hex");
}

/** The client a hold is written with: the caller's own when it is a full client, else the global one. */
async function holdClient(db: Db, explicit?: Db): Promise<Db> {
  if (explicit) return explicit;
  if (typeof (db as unknown as { $transaction?: unknown }).$transaction === "function") return db;
  const mod = await import("@/lib/prisma");
  return mod.default as unknown as Db;
}

export type AssertNoDoubleSaleOptions = {
  /** Where the hold is written. Default: `db` when it is a full client, else the global client. */
  holdDb?: Db;
  byUserId?: string | null;
  byPersonId?: string | null;
  now?: Date;
  /**
   * Brief 11 S11 (round 7, R7-SA-7; ledger review D1): match kinds this caller does not act on.
   * A match of such a kind neither raises a hold nor blocks, and is left out of the returned
   * matches. Forfeiture ignores NO_TITLE_CHAIN (both keys: no chain, and an EMPTY one): it moves
   * money and no title, so a missing chain must not freeze the deposit, while positive evidence
   * (SELLER_NOT_TITLE_HOLDER, SAME_UNIT, …) still blocks. Holds already on the deal block regardless.
   */
  ignoreKinds?: ReadonlySet<DoubleSaleMatchKind>;
};

export type DoubleSaleClear = { dealId: string; matches: DoubleSaleMatch[]; clearedBy: DoubleSaleHold[] };

/**
 * Fail closed: a hold lifts the block only when it is positively RESOLVED and CLEARED. Any other
 * hold blocks, including one whose resolution fields were never written (on MongoDB a missing
 * field is not null to a query, so nothing here filters on a nullable field).
 */
export const isCleared = (h: DoubleSaleHold) => h.status === "RESOLVED" && h.resolution === "CLEARED";

// ----- brief 9 SA (review A3 H-4; Brief 9 B, the deposit correction) -----
/** The holds that block a deal: every one not positively RESOLVED and CLEARED. */
export async function blockingHolds(db: Db, args: { companyId: string; dealId: string }): Promise<DoubleSaleHold[]> {
  const holds = await db.doubleSaleHold.findMany({ where: { companyId: args.companyId, dealId: args.dealId }, orderBy: [{ raisedAt: "asc" }, { id: "asc" }] });
  return holds.filter((h) => !isCleared(h));
}
// ----- end brief 9 SA -----

/**
 * Throws DoubleSaleBlocked while any hit for the deal is not cleared by a resolved hold, or while
 * any hold on the deal is open or upheld. Returns the (cleared) hits otherwise.
 */
export async function assertNoDoubleSale(db: Db, args: { companyId: string; dealId: string }, opts: AssertNoDoubleSaleOptions = {}): Promise<DoubleSaleClear> {
  const found = await findDoubleSaleHits(db, { companyId: args.companyId, dealId: args.dealId, now: opts.now });
  // brief 11 S11 (R7-SA-7, ledger D1): the kinds this caller does not act on are left out before anything is held or blocked.
  const ignored = opts.ignoreKinds;
  const check: DoubleSaleCheck = ignored ? { ...found, matches: found.matches.filter((m) => !ignored.has(m.kind)) } : found;
  const hdb = await holdClient(db, opts.holdDb);
  const holds = await hdb.doubleSaleHold.findMany({ where: { companyId: args.companyId, dealId: args.dealId }, orderBy: [{ raisedAt: "asc" }, { id: "asc" }] });
  const cleared = new Set(holds.filter(isCleared).flatMap((h) => ((h.matches as unknown as DoubleSaleMatch[]) ?? []).map((m) => m.key)));
  const blocking = holds.filter((h) => !isCleared(h));
  const uncovered = check.matches.filter((m) => !cleared.has(m.key));

  if (uncovered.length) {
    const fingerprint = holdFingerprint(uncovered.map((m) => m.key));
    let hold = holds.find((h) => h.fingerprint === fingerprint) ?? null;
    if (!hold) hold = await raiseHold(hdb, check, uncovered, fingerprint, args.companyId, opts);
    // Brief 9 SA (review A3 H-15): a hold found again gets any history entry it is missing.
    else await writeHoldEvents(hdb, hold, args.companyId, opts);
    throw new DoubleSaleBlocked(hold, [...new Map([...blocking, hold].map((h) => [h.id, h])).values()]);
  }
  if (blocking.length) {
    for (const h of blocking) await writeHoldEvents(hdb, h, args.companyId, opts);
    throw new DoubleSaleBlocked(blocking[blocking.length - 1], blocking);
  }
  return { dealId: args.dealId, matches: check.matches, clearedBy: holds.filter((h) => h.status === "RESOLVED") };
}

async function raiseHold(db: Db, check: DoubleSaleCheck, matches: DoubleSaleMatch[], fingerprint: string, companyId: string, opts: AssertNoDoubleSaleOptions): Promise<DoubleSaleHold> {
  const record: DoubleSaleRecord = { ...check.record, matches };
  let hold: DoubleSaleHold;
  try {
    hold = await db.doubleSaleHold.create({
      data: {
        companyId,
        dealId: check.deal.id,
        unitId: check.deal.unitId,
        titleChainId: check.chain?.chain.id ?? null,
        status: "OPEN",
        fingerprint,
        matchKinds: [...new Set(matches.map((m) => m.kind))].sort(),
        matches: matches as unknown as Prisma.InputJsonValue,
        record: record as unknown as Prisma.InputJsonValue,
        raisedAt: opts.now ?? new Date(),
        raisedByUserId: opts.byUserId ?? null,
        // written explicitly, so the row never relies on a missing field reading as null
        resolution: null,
        resolutionNote: null,
        resolvedOn: null,
        resolvedAt: null,
        resolvedByUserId: null,
        resolvedByPersonId: null,
      },
    });
  } catch (e) {
    // A concurrent close raised the same hold first (@@unique dealId + fingerprint): use it.
    if ((e as { code?: string }).code !== "P2002") throw e;
    const existing = await db.doubleSaleHold.findFirst({ where: { dealId: check.deal.id, fingerprint } });
    if (!existing) throw e;
    await writeHoldEvents(db, existing, companyId, opts);
    return existing;
  }
  await writeHoldEvents(db, hold, companyId, opts);
  return hold;
}

/**
 * The hold's DOUBLE_SALE_HOLD_RAISED entries in Unit History, one per Unit it names. Idempotent: a
 * Unit that already has its entry for this hold is skipped. Brief 9 SA (review A3 H-15): run after
 * the hold is written and again whenever it is found again, so an error between the hold and its
 * entries can delay an entry but never lose it.
 */
async function writeHoldEvents(db: Db, hold: DoubleSaleHold, companyId: string, opts: AssertNoDoubleSaleOptions): Promise<void> {
  const matches = (hold.matches as unknown as DoubleSaleMatch[] | null) ?? [];
  const buyerPersonId = (hold.record as unknown as DoubleSaleRecord | null)?.thisSale?.buyer?.personId ?? null;
  const units = [...new Set([hold.unitId, ...matches.flatMap((m) => (m.counterpart?.unitId ? [m.counterpart.unitId] : []))])];
  for (const unitId of units) {
    const written = await db.unitEvent.findFirst({ where: { unitId, sourceKind: "DOUBLE_SALE_HOLD", sourceRef: hold.id, type: "DOUBLE_SALE_HOLD_RAISED" }, select: { id: true } });
    if (written) continue;
    await appendUnitEvent(db, {
      companyId,
      unitId,
      type: "DOUBLE_SALE_HOLD_RAISED",
      module: "sales",
      occurredOn: hold.raisedAt,
      sourceKind: "DOUBLE_SALE_HOLD",
      sourceRef: hold.id,
      personIds: buyerPersonId ? [buyerPersonId] : [],
      authorisedByPersonId: opts.byPersonId ?? null,
      text:
        unitId === hold.unitId
          ? `Sale held: possible double sale (${hold.matchKinds.join(", ").toLowerCase().replace(/_/g, " ")}), hold ${hold.id}`
          : `Named in a possible double sale of another unit, hold ${hold.id}`,
      facts: { kind: "HOLD_RAISED", holdId: hold.id, dealId: hold.dealId, matchKeys: matches.filter((m) => unitId === hold.unitId || m.counterpart?.unitId === unitId).map((m) => m.key) },
    });
  }
}

/** Minimum length of a resolution note: a resolution says what the parties established. */
export const MIN_RESOLUTION_NOTE = 20;

export type ResolveHoldInput = {
  companyId: string;
  holdId: string;
  /** CLEARED: the parties established it is not a double sale; the matched hits stop blocking. UPHELD: it is; the deal stays blocked. */
  outcome: DoubleSaleResolution;
  note: string;
  /** The business date it was resolved with the parties. Not in the future. */
  resolvedOn: Date;
  /**
   * The signed-in user. Their Person is found from their own login and is never taken from the
   * request (brief 9 SA, review A3 H-6).
   */
  resolvedByUserId: string;
  now?: Date;
  /** brief 9 SA: layer 4, the caller's record scope (omitted: the whole Company). */
  scope?: SalesRecordScope;
};

// ----- brief 9 SA (R6-H-5; review A3 H-6) -----
/**
 * Segregation of duties. A hold may not be CLEARED by a user who raised or owns its deal: the user
 * who opened the deal, any user who moved it (every DealEvent, a refused close included) and the
 * user the hold was raised by; nor by a resolver whose own Person is the deal's buyer or seller. It
 * holds in a company with two admins. UPHELD keeps the deal blocked, so anyone may record it.
 *
 * Re-check N-3: the rule compares humans, not logins. The resolver must have a Person (a login with
 * none is refused: it cannot be told apart from anyone), and that Person is compared, as the same
 * human (sameHuman: the same row or a shared identity number), with the Person of every user who
 * worked on the deal and with the deal's buyer and seller. A second login of the same human is
 * refused like the first.
 */
export class HoldSelfClearanceRefused extends ForbiddenError {
  readonly code = "HOLD_SELF_CLEARANCE_REFUSED";
}

const RESOLVER_PERSON_SELECT = { id: true, name: true, idType: true, nationalId: true, passportNumber: true, phone: true, isCompanySelf: true, isDeleted: true, userId: true } as const;

/**
 * Refuses a CLEARED by a user who worked on the deal, or whose Person did, or who is a party to it.
 * Returns the resolver's Person id, which the resolution records.
 */
async function assertMayClear(db: Db, input: { companyId: string; resolvedByUserId: string }, hold: { id: string; dealId: string; raisedByUserId: string | null }): Promise<string> {
  const resolver = await db.person.findFirst({ where: { userId: input.resolvedByUserId }, select: RESOLVER_PERSON_SELECT });
  if (!resolver) {
    throw new HoldSelfClearanceRefused(`Hold ${hold.id} can only be cleared by a user whose login is linked to a Person record; this login has none.`);
  }
  const deal = await db.deal.findFirst({ where: { id: hold.dealId, companyId: input.companyId } });
  const events = await db.dealEvent.findMany({ where: { dealId: hold.dealId, companyId: input.companyId }, select: { byUserId: true } });
  const raisedOrOwned = new Set([deal?.createdById, hold.raisedByUserId, ...events.map((e) => e.byUserId)].filter((u): u is string => !!u));
  const refuse = () =>
    new HoldSelfClearanceRefused(`Hold ${hold.id} cannot be cleared by a user who raised or worked on deal ${hold.dealId}. Another user, who has not, must clear it.`);
  if (raisedOrOwned.has(input.resolvedByUserId)) throw refuse();
  const partyIds = [deal?.buyerPersonId, deal?.sellerPersonId].filter((p): p is string => !!p);
  const others = await db.person.findMany({
    where: { OR: [...(raisedOrOwned.size ? [{ userId: { in: [...raisedOrOwned] } }] : []), ...(partyIds.length ? [{ id: { in: partyIds } }] : [])] },
    select: RESOLVER_PERSON_SELECT,
  });
  for (const p of others) {
    if (!sameHuman(resolver, p).same) continue;
    if (partyIds.includes(p.id)) throw new HoldSelfClearanceRefused(`Hold ${hold.id} cannot be cleared by the buyer or the seller of deal ${hold.dealId}.`);
    throw refuse();
  }
  return resolver.id;
}
// ----- end brief 9 SA -----

/** The only way a hold is lifted. Once resolved it cannot be resolved again. */
export async function resolveDoubleSaleHold(db: Db, input: ResolveHoldInput): Promise<DoubleSaleHold> {
  const now = input.now ?? new Date();
  if (input.outcome !== "CLEARED" && input.outcome !== "UPHELD") throw new ValidationError("Outcome must be CLEARED or UPHELD");
  if (!input.resolvedByUserId) throw new ValidationError("A resolution must say who resolved it");
  if (!input.note || input.note.trim().length < MIN_RESOLUTION_NOTE) {
    throw new ValidationError(`A resolution needs a note of at least ${MIN_RESOLUTION_NOTE} characters saying what the parties established`);
  }
  if (!(input.resolvedOn instanceof Date) || Number.isNaN(input.resolvedOn.getTime())) throw new ValidationError("A resolution needs the date it was resolved");
  if (input.resolvedOn.getTime() > now.getTime() + 86_400_000) throw new ValidationError("A resolution cannot be dated in the future");
  const hold = await db.doubleSaleHold.findFirst({ where: { id: input.holdId, companyId: input.companyId } });
  if (!hold) throw new NotFoundError("Hold not found");
  if (input.scope) await assertSalesRecordInScope(db, input.scope, { unitId: hold.unitId, what: `hold ${hold.id}` });
  if (hold.status !== "OPEN" || hold.resolution) throw new ConflictError(`Hold ${hold.id} is already resolved (${hold.resolution}) and cannot be resolved again`);
  if (input.resolvedOn.getTime() < hold.raisedAt.getTime() - 86_400_000) throw new ValidationError("A hold cannot be resolved before it was raised");
  // ----- brief 9 SA -----
  const resolvedByPersonId = input.outcome === "CLEARED" ? await assertMayClear(db, input, hold) : await findPersonIdByLogin(db, input.resolvedByUserId);
  // ----- end brief 9 SA -----
  const done = await db.doubleSaleHold.updateMany({
    where: { id: hold.id, status: "OPEN" },
    data: {
      status: "RESOLVED",
      resolution: input.outcome,
      resolutionNote: input.note.trim(),
      resolvedOn: input.resolvedOn,
      resolvedAt: now,
      resolvedByUserId: input.resolvedByUserId,
      resolvedByPersonId: resolvedByPersonId ?? null,
    },
  });
  if (done.count !== 1) throw new ConflictError(`Hold ${hold.id} was resolved by someone else first`);
  const resolved = (await db.doubleSaleHold.findFirst({ where: { id: hold.id } }))!;
  await appendUnitEvent(db, {
    companyId: input.companyId,
    unitId: hold.unitId,
    type: "DOUBLE_SALE_HOLD_RESOLVED",
    module: "sales",
    occurredOn: input.resolvedOn,
    sourceKind: "DOUBLE_SALE_HOLD",
    sourceRef: hold.id,
    personIds: resolvedByPersonId ? [resolvedByPersonId] : [],
    authorisedByPersonId: resolvedByPersonId ?? null,
    text: `Double-sale hold ${hold.id} ${input.outcome === "CLEARED" ? "cleared: not a double sale" : "upheld: the sale stays blocked"}`,
    facts: { kind: "HOLD_RESOLVED", holdId: hold.id, outcome: input.outcome, note: input.note.trim() },
  });
  return resolved;
}

// ------------------------------------------------------------------ printing

/** The hold as plain text a person can print and take to the parties. */
export function renderHoldText(hold: DoubleSaleHold): string {
  const r = hold.record as unknown as DoubleSaleRecord;
  const out: string[] = [];
  const partyLine = (p: PartyBrief | null) => (p ? `${p.name ?? "(no name)"}${p.identityNumbers.length ? ` [ID ${p.identityNumbers.join(", ")}]` : " [no identity number]"}` : "(not recorded)");
  const chainLines = (c: ChainBrief | null, indent: string) => {
    if (!c) return [`${indent}No title evidence chain.`];
    const lines = [
      `${indent}Title chain ${c.titleChainId}, completeness ${c.completenessScore}/100`,
      `${indent}Plot no.: ${c.plotNumber ?? "-"}   Parcel no.: ${c.parcelNumber ?? "-"}`,
      `${indent}Described as: ${c.plotDescription ?? "-"}`,
      `${indent}Address: ${c.address ?? "-"}`,
      `${indent}Coordinates: ${c.coordinates ? `${c.coordinates.latitude}, ${c.coordinates.longitude}${c.coordinates.accuracyM !== null ? ` (+/- ${c.coordinates.accuracyM} m)` : ""}` : "-"}`,
      `${indent}Owners, oldest first:`,
    ];
    for (const o of c.owners) {
      lines.push(`${indent}  ${o.sequence}. ${o.name ?? "(no name)"}${o.identityNumbers.length ? ` [ID ${o.identityNumbers.join(", ")}]` : ""}: from ${o.acquiredOn?.slice(0, 10) ?? "?"} to ${o.relinquishedOn?.slice(0, 10) ?? "now"}`);
    }
    if (!c.owners.length) lines.push(`${indent}  (none recorded)`);
    return lines;
  };
  out.push("POSSIBLE DOUBLE SALE: SALE HELD", "");
  out.push(`Hold: ${hold.id}`, `Raised: ${hold.raisedAt.toISOString()}`, `Status: ${hold.status}${hold.resolution ? ` (${hold.resolution})` : ""}`, "");
  out.push("THIS SALE", `  Deal ${r.thisSale.dealId} (${r.thisSale.state}), unit ${r.thisSale.unitNumber ?? r.thisSale.unitId}`);
  out.push(`  Buyer: ${partyLine(r.thisSale.buyer)}`, `  Seller (current owner on the chain): ${partyLine(r.thisSale.seller)}`);
  out.push(...chainLines(r.thisSale.chain, "  "), "");
  out.push("WHAT MATCHED");
  r.matches.forEach((m, i) => out.push(`  ${i + 1}. [${m.kind}] ${m.summary}`));
  out.push("");
  r.counterparts.forEach((c, i) => {
    out.push(`OTHER SIDE ${i + 1}: unit ${c.unitNumber ?? c.unitId ?? "-"}`);
    out.push(...chainLines(c.chain, "  "));
    if (!c.deals.length) out.push("  No sale recorded on that unit.");
    for (const d of c.deals) {
      out.push(`  Deal ${d.dealId} (${d.state}, ${d.standing.toLowerCase()}), buyer ${partyLine(d.buyer)}`);
      for (const e of d.events) out.push(`    ${e.occurredAt.slice(0, 10)}: ${e.fromState ?? "-"} -> ${e.toState}`);
    }
    out.push("");
  });
  if (hold.status === "RESOLVED") {
    out.push("RESOLUTION", `  ${hold.resolution} on ${hold.resolvedOn?.toISOString().slice(0, 10)} by user ${hold.resolvedByUserId}${hold.resolvedByPersonId ? ` (person ${hold.resolvedByPersonId})` : ""}`, `  ${hold.resolutionNote}`);
  } else {
    out.push("TO RESOLVE", "  Take this record to both parties. Record the outcome (CLEARED or UPHELD), the date and what", "  the parties established. Until then the sale cannot close. Retrying the close does not clear it.");
  }
  return out.join("\n");
}
