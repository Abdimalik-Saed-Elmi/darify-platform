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
 * - SHARED_PRIOR_OWNER: another chain has the same owner (the same Person, or two Persons sharing
 *   a national ID or passport number) with the same or a close date, or with dates that cannot rule
 *   it out;
 * - NO_TITLE_CHAIN: the Unit has no chain, so three of the checks above could not run.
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
import { appendUnitEvent } from "@/areas/core/unit-history.service";
import { ConflictError, NotFoundError, ValidationError } from "@/utils/errors";
import {
  addressKey,
  datesClose,
  dealStanding,
  describePlot,
  identityKeys,
  matchDescription,
  matchLocation,
  type DatePrecision,
  type DealStanding,
} from "./title/title-match-rules";
import { loadTitleChainView, loadTitleChainViews, titleChainCompleteness, type PersonView, type TitleChainView } from "./title/title-chain.service";

type Db = Prisma.TransactionClient;

export type DoubleSaleMatchKind = "SAME_UNIT" | "SAME_COORDINATES" | "SAME_PLOT" | "SAME_ADDRESS" | "SHARED_PRIOR_OWNER" | "NO_TITLE_CHAIN";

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

/** The same human: the same Person row, or two rows sharing a normalised identity number. */
function samePerson(a: PersonView | null | undefined, b: PersonView | null | undefined): { same: boolean; how: string } {
  if (!a || !b) return { same: false, how: "" };
  if (a.id === b.id) return { same: true, how: "the same Person" };
  const shared = identityKeys(a).filter((k) => identityKeys(b).includes(k));
  return shared.length ? { same: true, how: `two Person records sharing identity number ${shared.join(", ")}` } : { same: false, how: "" };
}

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

/** Deals on a Unit, with their buyers' Persons (kept out of the record) and dated events. */
async function counterpartDeals(db: Db, companyId: string, unitId: string, exceptDealId: string): Promise<Array<CounterpartDeal & { buyerPerson: PersonView | null }>> {
  const deals = await db.deal.findMany({ where: { companyId, unitId }, orderBy: { id: "asc" } });
  const out: Array<CounterpartDeal & { buyerPerson: PersonView | null }> = [];
  for (const d of deals) {
    if (d.id === exceptDealId) continue;
    const [buyer, events] = await Promise.all([
      db.person.findFirst({ where: { id: d.buyerPersonId }, select: PERSON_FIELDS }),
      db.dealEvent.findMany({ where: { dealId: d.id }, orderBy: [{ occurredAt: "asc" }, { id: "asc" }] }),
    ]);
    out.push({
      dealId: d.id,
      state: String(d.state),
      standing: dealStanding(String(d.state)),
      buyer: party(buyer as PersonView | null, d.buyerPersonId),
      buyerPerson: (buyer as PersonView | null) ?? null,
      events: events.map((e) => ({ fromState: e.fromState === null ? null : String(e.fromState), toState: String(e.toState), occurredAt: e.occurredAt.toISOString() })),
    });
  }
  return out;
}

const brief = ({ buyerPerson: _p, ...d }: CounterpartDeal & { buyerPerson?: unknown }): CounterpartDeal => d;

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
  const matches: DoubleSaleMatch[] = [];
  const counterparts = new Map<string, { unitId: string | null; unitNumber: string | null; chain: ChainBrief | null; deals: CounterpartDeal[] }>();

  // ---- SAME_UNIT
  const sameUnitDeals = await counterpartDeals(db, args.companyId, deal.unitId, deal.id);
  const chainOwners = chain?.links ?? [];
  for (const other of sameUnitDeals) {
    if (other.standing === "DEAD") continue;
    let why: string | null = null;
    if (other.standing === "LIVE") {
      why = `Unit ${unit?.unitNumber ?? deal.unitId} is already in another live sale, deal ${other.dealId} (${other.state}) to ${other.buyer.name ?? "an unnamed buyer"}.`;
    } else {
      // A closed sale is a resale only when the chain shows title reaching that buyer, and the
      // buyer now is not the same human again.
      const otherBuyer = other.buyerPerson ?? ({ id: other.buyer.personId ?? "" } as PersonView);
      const buyerLink = chainOwners.find((l) => samePerson(l.owner, otherBuyer).same);
      const sameBuyer = samePerson(buyer as PersonView | null, otherBuyer).same;
      if (!buyerLink) {
        why = `Unit ${unit?.unitNumber ?? deal.unitId} was already sold, deal ${other.dealId} to ${other.buyer.name ?? "an unnamed buyer"}, and the title chain does not show title ever reaching that buyer.`;
      } else if (sameBuyer) {
        why = `Unit ${unit?.unitNumber ?? deal.unitId} was already sold to this same buyer, deal ${other.dealId}.`;
      }
    }
    if (why) {
      matches.push({
        key: `SAME_UNIT:${other.dealId}`,
        kind: "SAME_UNIT",
        summary: why,
        detail: { otherDealId: other.dealId, otherState: other.state, standing: other.standing },
        counterpart: { unitId: deal.unitId, unitNumber: unit?.unitNumber ?? null, titleChainId: chain?.chain.id ?? null, deals: [brief(other)] },
      });
      counterparts.set(`unit:${deal.unitId}`, { unitId: deal.unitId, unitNumber: unit?.unitNumber ?? null, chain: chain ? chainBrief(chain) : null, deals: sameUnitDeals.map(brief) });
    }
  }

  // ---- NO_TITLE_CHAIN
  if (!chain) {
    matches.push({
      key: `NO_TITLE_CHAIN:${deal.unitId}`,
      kind: "NO_TITLE_CHAIN",
      summary: `Unit ${unit?.unitNumber ?? deal.unitId} has no title evidence chain, so its coordinates, plot description and prior owners could not be checked against other sales.`,
      detail: { unitId: deal.unitId },
      counterpart: { unitId: null, unitNumber: null, titleChainId: null, deals: [] },
    });
  }

  // ---- the chain against every other chain of the Company
  if (chain) {
    const others = await loadCompanyChains(db, args.companyId, chain.chain.id);
    const mine = {
      coords: chain.chain.latitude !== null && chain.chain.longitude !== null ? { latitude: chain.chain.latitude, longitude: chain.chain.longitude, accuracyM: chain.chain.coordinateAccuracyM } : null,
      plot: describePlot({ plotNumber: chain.chain.plotNumber, parcelNumber: chain.chain.parcelNumber, description: chain.chain.plotDescription, address: chain.address }),
      address: addressKey(chain.address),
    };
    for (const other of others) {
      // Units in one Building share their coordinates, plot and Address by nature (flats in a
      // block), and a developer is a prior owner of all of them: those are not double sales.
      if (unit?.buildingId && other.unit?.buildingId === unit.buildingId) continue;
      const found: Array<Omit<DoubleSaleMatch, "counterpart">> = [];
      const where = `chain ${other.chain.id} (unit ${other.unit?.unitNumber ?? other.chain.unitId})`;

      const oc = other.chain.latitude !== null && other.chain.longitude !== null ? { latitude: other.chain.latitude, longitude: other.chain.longitude, accuracyM: other.chain.coordinateAccuracyM } : null;
      const loc = matchLocation(mine.coords, oc);
      if (loc) {
        found.push({
          key: `SAME_COORDINATES:${other.chain.id}`,
          kind: "SAME_COORDINATES",
          summary: loc.identical
            ? `The same coordinates are recorded on ${where}.`
            : `Coordinates ${loc.distanceM} m apart (within ${loc.radiusM} m) are recorded on ${where}.`,
          detail: { distanceM: loc.distanceM, radiusM: loc.radiusM, mine: mine.coords, theirs: oc },
        });
      }

      const plot = matchDescription(mine.plot, describePlot({ plotNumber: other.chain.plotNumber, parcelNumber: other.chain.parcelNumber, description: other.chain.plotDescription, address: other.address }));
      if (plot) {
        found.push({
          key: `SAME_PLOT:${other.chain.id}`,
          kind: "SAME_PLOT",
          summary: `The same plot appears to be described on ${where}: ${plot.detail}.`,
          detail: { reason: plot.reason, mine: { plotNumber: chain.chain.plotNumber, parcelNumber: chain.chain.parcelNumber, description: chain.chain.plotDescription }, theirs: { plotNumber: other.chain.plotNumber, parcelNumber: other.chain.parcelNumber, description: other.chain.plotDescription } },
        });
      }

      const theirAddress = addressKey(other.address);
      const sameAddressRow = !!chain.chain.addressId && chain.chain.addressId === other.chain.addressId;
      if (sameAddressRow || (mine.address && mine.address === theirAddress)) {
        found.push({
          key: `SAME_ADDRESS:${other.chain.id}`,
          kind: "SAME_ADDRESS",
          summary: `${sameAddressRow ? "The same Address record" : "An Address with the same text"} is named on ${where}.`,
          detail: { addressId: chain.chain.addressId, otherAddressId: other.chain.addressId, normalised: mine.address || theirAddress },
        });
      }

      for (const la of chain.links) {
        for (const lb of other.links) {
          if (la.owner?.isCompanySelf || lb.owner?.isCompanySelf) continue;
          const who = samePerson(la.owner, lb.owner);
          if (!who.same) continue;
          const pairs: Array<[string, Date | null, DatePrecision, Date | null, DatePrecision]> = [
            ["acquired", la.acquiredOn, la.acquiredOnPrecision as DatePrecision, lb.acquiredOn, lb.acquiredOnPrecision as DatePrecision],
            ["gave up", la.relinquishedOn, la.relinquishedOnPrecision as DatePrecision, lb.relinquishedOn, lb.relinquishedOnPrecision as DatePrecision],
          ];
          const close = pairs
            .map(([what, a, pa, b, pb]) => ({ what, a, b, ...datesClose({ date: a, precision: pa }, { date: b, precision: pb }) }))
            .filter((p) => p.close);
          const comparable = pairs.some(([, a, , b]) => !!a && !!b);
          if (!close.length && comparable) continue;
          const name = la.owner?.name ?? lb.owner?.name ?? "an owner";
          found.push({
            key: `SHARED_PRIOR_OWNER:${other.chain.id}:${la.id}:${lb.id}`,
            kind: "SHARED_PRIOR_OWNER",
            summary: close.length
              ? `${name} is an owner on both chains (${who.how}) and ${close.map((p) => `${p.what} on ${dayOf(p.a)} and ${dayOf(p.b)}`).join("; ")}, within ${close[0].windowDays} days, on ${where}.`
              : `${name} is an owner on both chains (${who.how}) and the dates are not recorded, so the overlap cannot be ruled out, on ${where}.`,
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
        for (const f of found) {
          const live = deals.filter((d) => d.standing !== "DEAD");
          const suffix = live.length ? ` That unit is in ${live.map((d) => `deal ${d.dealId} (${d.state}) to ${d.buyer.name ?? "an unnamed buyer"}`).join(", ")}.` : " That unit is in no live or closed sale.";
          matches.push({ ...f, summary: f.summary + suffix, counterpart });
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
};

export type DoubleSaleClear = { dealId: string; matches: DoubleSaleMatch[]; clearedBy: DoubleSaleHold[] };

/**
 * Throws DoubleSaleBlocked while any hit for the deal is not cleared by a resolved hold, or while
 * any hold on the deal is open or upheld. Returns the (cleared) hits otherwise.
 */
export async function assertNoDoubleSale(db: Db, args: { companyId: string; dealId: string }, opts: AssertNoDoubleSaleOptions = {}): Promise<DoubleSaleClear> {
  const check = await findDoubleSaleHits(db, { companyId: args.companyId, dealId: args.dealId, now: opts.now });
  const hdb = await holdClient(db, opts.holdDb);
  const holds = await hdb.doubleSaleHold.findMany({ where: { companyId: args.companyId, dealId: args.dealId }, orderBy: [{ raisedAt: "asc" }, { id: "asc" }] });
  // Fail closed: a hold lifts the block only when it is positively RESOLVED and CLEARED. Any other
  // hold blocks, including one whose resolution fields were never written (on MongoDB a missing
  // field is not null to a query, so nothing here filters on a nullable field).
  const isCleared = (h: DoubleSaleHold) => h.status === "RESOLVED" && h.resolution === "CLEARED";
  const cleared = new Set(holds.filter(isCleared).flatMap((h) => ((h.matches as unknown as DoubleSaleMatch[]) ?? []).map((m) => m.key)));
  const blocking = holds.filter((h) => !isCleared(h));
  const uncovered = check.matches.filter((m) => !cleared.has(m.key));

  if (uncovered.length) {
    const fingerprint = holdFingerprint(uncovered.map((m) => m.key));
    let hold = holds.find((h) => h.fingerprint === fingerprint) ?? null;
    if (!hold) hold = await raiseHold(hdb, check, uncovered, fingerprint, args.companyId, opts);
    throw new DoubleSaleBlocked(hold, [...new Map([...blocking, hold].map((h) => [h.id, h])).values()]);
  }
  if (blocking.length) throw new DoubleSaleBlocked(blocking[blocking.length - 1], blocking);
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
    return existing;
  }
  const units = [...new Set([check.deal.unitId, ...matches.flatMap((m) => (m.counterpart.unitId ? [m.counterpart.unitId] : []))])];
  for (const unitId of units) {
    await appendUnitEvent(db, {
      companyId,
      unitId,
      type: "DOUBLE_SALE_HOLD_RAISED",
      module: "sales",
      occurredOn: hold.raisedAt,
      sourceKind: "DOUBLE_SALE_HOLD",
      sourceRef: hold.id,
      personIds: [check.deal.buyerPersonId],
      authorisedByPersonId: opts.byPersonId ?? null,
      text:
        unitId === check.deal.unitId
          ? `Sale held: possible double sale (${hold.matchKinds.join(", ").toLowerCase().replace(/_/g, " ")}), hold ${hold.id}`
          : `Named in a possible double sale of another unit, hold ${hold.id}`,
      facts: { kind: "HOLD_RAISED", holdId: hold.id, dealId: check.deal.id, matchKeys: matches.filter((m) => unitId === check.deal.unitId || m.counterpart.unitId === unitId).map((m) => m.key) },
    });
  }
  return hold;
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
  resolvedByUserId: string;
  resolvedByPersonId?: string | null;
  now?: Date;
};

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
  if (hold.status !== "OPEN" || hold.resolution) throw new ConflictError(`Hold ${hold.id} is already resolved (${hold.resolution}) and cannot be resolved again`);
  if (input.resolvedOn.getTime() < hold.raisedAt.getTime() - 86_400_000) throw new ValidationError("A hold cannot be resolved before it was raised");
  const done = await db.doubleSaleHold.updateMany({
    where: { id: hold.id, status: "OPEN" },
    data: {
      status: "RESOLVED",
      resolution: input.outcome,
      resolutionNote: input.note.trim(),
      resolvedOn: input.resolvedOn,
      resolvedAt: now,
      resolvedByUserId: input.resolvedByUserId,
      resolvedByPersonId: input.resolvedByPersonId ?? null,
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
    personIds: input.resolvedByPersonId ? [input.resolvedByPersonId] : [],
    authorisedByPersonId: input.resolvedByPersonId ?? null,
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
