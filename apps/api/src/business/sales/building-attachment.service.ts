import type { BuildingOwnerOrigin, Prisma, SalesCapacity, SalesSellMode } from "@prisma/client";
import { assertBuilding, attachBuildingRole, detachBuildingRole, unitsOfBuilding, type BuildingUnit } from "@/business/core/building-role.service";
import { assertMayDetach, BuildingRoleRuleError, OPEN_SLOT, openPeriod, toUtcDayKey } from "@/business/core/building-roles";
import { assertCompanyAdmin, assertOwnerGiven, type BuildingOwnerActor } from "@/business/core/building-owner";
import { assertOwnerPerson } from "@/business/core/building-owner.service";
import { UnitRoleRuleError } from "@/business/core/unit-role.service";
import { companyTimeZone } from "@/platform/company-time-zone";
import { businessDateOf } from "@/utils/business-timezone";
import { AppError } from "@/utils/errors";
import { isCleared } from "@/business/sales/double-sale";
import { TERMINAL_DEAL_STATES } from "@/business/sales/deal-rules";
import { activeInventoryItem, attachInventoryItem, detachInventoryItem } from "@/business/sales/inventory-item.service";
import { OPEN_LISTING_STATES } from "@/business/sales/listing-rules";

/**
 * sales's building attachment (Brief 16 item 4; BRIEF-16-contracts.md section 2, rulings D1, D4).
 * `SalesBuildingAttachment` (`sales_building_attachments`) says "this Building is in the Company's
 * sales business from effectiveFrom to effectiveTo", with what belongs to the Building there: how it
 * is offered (`sellMode`, `capacity`), what the Company paid (`costMinor`), the asking price and the
 * offer's words. The ONLY writer of the table
 * (src/business/sales/building-attachment-single-writer.test.ts fails the build otherwise).
 *
 * The period row's table access comes first:
 *   - which Units are for sale is the per-unit role table (`SalesInventoryItem`,
 *     inventory-item.service.ts);
 *   - the price sold is the sum of the closed Deals and is never stored;
 *   - nothing is posted to the books for the cost (ruling D4). Money is integer minor units (ADR-010);
 *   - `sellMode: WHOLE` is a recorded fact: no flow sells a Building as one item.
 *
 * The bulk work (contract 3.1) is below it: `attachSalesBuilding` and `endSalesBuilding` open and
 * close the period AND call the existing per-unit `attachInventoryItem` / `detachInventoryItem` for
 * the Building's Units, in the caller's one transaction; the truth stays per Unit (the role table).
 * `readSalesBuildingPeriods` is the read the building page composes.
 *
 * Rows are never deleted: ending sets `effectiveTo` once, and attaching again is a new row. The rules
 * (one open period per Building, no overlap, UTC day keys) are the core building-attachment
 * service's, shared with pm and assoc. No Unit Event is written for the period itself; the per-unit
 * functions write the Units' own. Callers pass a transaction.
 *
 * One open period per Building is also held by the database (ledger review F1): `openSlot` under a
 * unique index (core building-roles.ts, `OPEN_SLOT`). The period row is the FIRST write of the tick,
 * so a tick the index refuses has put no Unit into inventory.
 */

type Db = Prisma.TransactionClient;

export type OpenSalesBuildingAttachment = {
  companyId: string;
  buildingId: string;
  effectiveFrom: Date;
  sellMode: SalesSellMode;
  capacity: SalesCapacity;
  /** Integer minor units of `currency` (ADR-010). */
  costMinor?: number | null;
  /** Integer minor units of `currency` (ADR-010). */
  askingPriceMinor?: number | null;
  /** ISO code: the Company's currency (ADR-010), supplied by the caller from the Company, never from a request body. */
  currency: string;
  offerTerms?: string | null;
  description?: string | null;
  viewingArrangements?: string | null;
  byUserId?: string | null;
  /**
   * THE SELLER, AND IT IS REQUIRED (the owner's ruling of 18 November 2026, 21:10 point 2;
   * BUILDINGS-AND-OWNERS section 10.2 - one owner record, and the KIND IS THE ATTACHMENT, so the
   * same Person is a building's owner under Property Management and its seller here). Required in
   * the SERVICE and not only on the form, because a job or an import never passes a request schema.
   * The core Person the form chose, or the Company's own Person when "This company owns it" was
   * clicked - which is how a Company sells its own building, one row and no new concept (§10.7).
   * UNDATED (§10.4): no money is computed from it, and the books key on no seller.
   */
  ownerPersonId: string;
  /** Who is recording it: the Company's administrator, checked again by the core rule. */
  actor: BuildingOwnerActor;
};
export type CloseSalesBuildingAttachment = { companyId: string; buildingId: string; effectiveTo: Date; byUserId?: string | null };

/** Every period of the Building in sales, closed ones included, oldest first. */
export const listSalesBuildingAttachmentPeriods = (db: Db, companyId: string, buildingId: string) =>
  db.salesBuildingAttachment.findMany({ where: { companyId, buildingId }, orderBy: [{ effectiveFrom: "asc" }, { id: "asc" }] });

export async function openSalesBuildingAttachment(db: Db, args: OpenSalesBuildingAttachment) {
  // The seller: required, the administrator's to record, and a live Person of this Company. Core's
  // own rules and sentences, so all three doors refuse alike (src/business/core/building-owner.ts).
  //
  // The Building is checked FIRST, by its own read, even though `attachBuildingRole` checks it again:
  // a call naming another Company's building answered `BuildingNotFoundError` before this field
  // existed, and that answer is recorded (ADR-018), so this change is not the place to move it. It is
  // not about secrecy - `companyId` comes from the token on every HTTP path, so the admin check can
  // only fail on the role - and core orders the two the other way round in its own writes.
  assertOwnerGiven("SALES_BUILDING_ATTACHMENT", { ownerPersonId: args.ownerPersonId });
  await assertBuilding(db, args.companyId, args.buildingId);
  assertCompanyAdmin(args.actor, args.companyId, "SALES_BUILDING_ATTACHMENT");
  await assertOwnerPerson(db, args.companyId, "SALES_BUILDING_ATTACHMENT", args.ownerPersonId);
  return attachBuildingRole(db, { companyId: args.companyId, buildingId: args.buildingId, kind: "SALES_BUILDING_ATTACHMENT", effectiveFrom: args.effectiveFrom }, {
    periods: () => listSalesBuildingAttachmentPeriods(db, args.companyId, args.buildingId),
    create: (effectiveFrom) =>
      db.salesBuildingAttachment.create({
        data: {
          companyId: args.companyId,
          buildingId: args.buildingId,
          effectiveFrom,
          effectiveTo: null,
          openSlot: OPEN_SLOT,
          sellMode: args.sellMode,
          capacity: args.capacity,
          costMinor: args.costMinor ?? null,
          askingPriceMinor: args.askingPriceMinor ?? null,
          currency: args.currency,
          offerTerms: args.offerTerms ?? null,
          description: args.description ?? null,
          viewingArrangements: args.viewingArrangements ?? null,
          ownerPersonId: args.ownerPersonId,
          // Somebody was asked and answered. The constant is honest HERE, unlike on the pm period row:
          // this function cannot reach this line without an owner (the refusals are at its top and the
          // id is written on this same row), so RECORDED with nothing behind it is unreachable.
          ownerOrigin: "RECORDED",
          attachedByUserId: args.byUserId ?? null,
          detachedByUserId: null,
        },
      }),
  });
}

export async function closeSalesBuildingAttachment(db: Db, args: CloseSalesBuildingAttachment) {
  return detachBuildingRole(db, { companyId: args.companyId, buildingId: args.buildingId, kind: "SALES_BUILDING_ATTACHMENT", effectiveTo: args.effectiveTo }, {
    periods: () => listSalesBuildingAttachmentPeriods(db, args.companyId, args.buildingId),
    // The slot is freed in the write that ends the period: a closed row holds its own id (ledger review F1).
    close: (id, effectiveTo) => db.salesBuildingAttachment.update({ where: { id }, data: { effectiveTo, openSlot: id, ...(args.byUserId ? { detachedByUserId: args.byUserId } : {}) } }),
  });
}

// ----- brief 16 SA: the bulk work, the PATCH and the read -----

/** A refusal with a stable code (409). `details` names what blocked it. */
export class SalesBuildingRuleError extends AppError {
  constructor(
    readonly code: "UNIT_NOT_IN_BUILDING" | "BUILDING_HAS_NO_UNITS" | "BUILDING_HAS_OPEN_SALES" | "END_BEFORE_LAST_CLOSING",
    message: string,
    readonly details?: unknown,
  ) {
    super(message, 409);
    this.name = "SalesBuildingRuleError";
  }
}

/** The refusal for unit ids that are not live Units of the Building: names each by its number. */
async function unitsNotInBuilding(db: Db, companyId: string, ids: string[]) {
  const known = await db.unit.findMany({ where: { id: { in: ids }, companyId }, select: { id: true, unitNumber: true } });
  const number = new Map(known.map((u) => [u.id, u.unitNumber]));
  const units = ids.map((id) => ({ unitId: id, unitNumber: number.get(id) ?? null }));
  const named = units.map((u) => (u.unitNumber ? `unit ${u.unitNumber}` : `an unknown unit (${u.unitId})`)).join(", ");
  return new SalesBuildingRuleError("UNIT_NOT_IN_BUILDING", `These are not in this building: ${named}.`, { units });
}

export type AttachSalesBuilding = OpenSalesBuildingAttachment & {
  /** Default: every Unit of the Building. */
  unitIds?: string[];
  authorisedByPersonId?: string | null;
};

/**
 * Opens the Building's period, then puts each Unit (default every Unit of the Building, or `unitIds`)
 * that has no open inventory item into sales inventory, through `attachInventoryItem`. A Unit that
 * already has an open item is left as it is and reported. Refuses, before anything is written:
 * `BUILDING_HAS_NO_UNITS`, `UNIT_NOT_IN_BUILDING`; and from the core rules `ALREADY_ATTACHED`.
 */
export async function attachSalesBuilding(db: Db, args: AttachSalesBuilding) {
  const { companyId, buildingId } = args;
  await assertBuilding(db, companyId, buildingId);
  const units = await unitsOfBuilding(db, companyId, buildingId);
  if (!units.length) throw new SalesBuildingRuleError("BUILDING_HAS_NO_UNITS", "This building has no units yet, so there is nothing to put into sales.");
  let chosen: BuildingUnit[] = units;
  if (args.unitIds) {
    const ids = [...new Set(args.unitIds)];
    const inBuilding = new Set(units.map((u) => u.id));
    const outside = ids.filter((id) => !inBuilding.has(id));
    if (outside.length) throw await unitsNotInBuilding(db, companyId, outside);
    chosen = units.filter((u) => ids.includes(u.id));
  }
  const attachment = await openSalesBuildingAttachment(db, args);
  const attachedUnitIds: string[] = [];
  const alreadyInSalesUnitIds: string[] = [];
  for (const u of chosen) {
    if (await activeInventoryItem(db, companyId, u.id)) {
      alreadyInSalesUnitIds.push(u.id);
      continue;
    }
    try {
      await attachInventoryItem(db, { companyId, unitId: u.id, effectiveFrom: attachment.effectiveFrom, byUserId: args.byUserId, authorisedByPersonId: args.authorisedByPersonId });
    } catch (e) {
      if (e instanceof UnitRoleRuleError) throw new UnitRoleRuleError(e.code, `Unit ${u.unitNumber}: ${e.message}`);
      throw e;
    }
    attachedUnitIds.push(u.id);
  }
  return { attachment, attachedUnitIds, alreadyInSalesUnitIds };
}

/** What may be amended on the open period. Not `currency`: it is the Company's, set once on the tick (ledger review F3). */
export type SalesBuildingPatch = Partial<Pick<OpenSalesBuildingAttachment, "sellMode" | "capacity" | "costMinor" | "askingPriceMinor" | "offerTerms" | "description" | "viewingArrangements" | "ownerPersonId">>;

/**
 * The open period's descriptive fields. Its Building, dates and currency never change here. The row
 * is amended in place, so the row as it was is returned beside it (`before`): the caller audits the
 * change with that before-image, which is the only history a changed cost or asking price has
 * (ledger review F3).
 */
export async function updateSalesBuildingAttachment(db: Db, args: { companyId: string; buildingId: string; fields: SalesBuildingPatch; actor: BuildingOwnerActor }) {
  await assertBuilding(db, args.companyId, args.buildingId);
  // The administrator's, in the service as well as at the route - and this is the path that changes
  // WHO THE COMPANY SELLS FOR. It was the one write in this group with no service-level check, which
  // was not a principle but an asymmetry: the attach beside it checks in both places.
  assertCompanyAdmin(args.actor, args.companyId, "SALES_BUILDING_ATTACHMENT");
  const open = openPeriod(await listSalesBuildingAttachmentPeriods(db, args.companyId, args.buildingId));
  if (!open) throw new BuildingRoleRuleError("NOT_ATTACHED", "This building is not in Real Estate.");
  const f = args.fields;
  const patch: Prisma.SalesBuildingAttachmentUpdateInput = {};
  if (f.sellMode !== undefined) patch.sellMode = f.sellMode;
  if (f.capacity !== undefined) patch.capacity = f.capacity;
  if (f.costMinor !== undefined) patch.costMinor = f.costMinor;
  if (f.askingPriceMinor !== undefined) patch.askingPriceMinor = f.askingPriceMinor;
  if (f.offerTerms !== undefined) patch.offerTerms = f.offerTerms;
  if (f.description !== undefined) patch.description = f.description;
  if (f.viewingArrangements !== undefined) patch.viewingArrangements = f.viewingArrangements;
  // The seller is UNDATED (§10.4), so a change is an amend in place and the before-image returned
  // below IS its history: the caller's audit row is where "who it was" lives. The Person is checked
  // again here, because this door is reached without the attach.
  if (f.ownerPersonId !== undefined) {
    assertOwnerGiven("SALES_BUILDING_ATTACHMENT", { ownerPersonId: f.ownerPersonId });
    await assertOwnerPerson(db, args.companyId, "SALES_BUILDING_ATTACHMENT", f.ownerPersonId);
    patch.ownerPersonId = f.ownerPersonId;
  }
  const attachment = await db.salesBuildingAttachment.update({ where: { id: open.id }, data: { ...patch } });
  return { before: open, attachment };
}

const dayText = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Every Unit that is or was in the Building, soft-deleted ones included (ledger review F2): a flat
 * deleted after it was sold was still sold, and its sale stays in the Building's history.
 */
const everyUnitOfBuilding = (db: Db, companyId: string, buildingId: string) => db.unit.findMany({ where: { companyId, buildingId }, select: { id: true, unitNumber: true } });

/**
 * The CLOSED Deals on the Units, each with the business DAY it closed on (ledger review F2).
 * `Deal.stateChangedAt` is an INSTANT (`transitionDate`: the date given, or now); for a CLOSED deal it
 * is the closing. The periods are day keys, so the instant is first taken to its calendar day in the
 * Company's time zone, by the one resolver every area uses (Brief 15 A: `companyTimeZone` and
 * `businessDateOf`). The day is a date label, UTC midnight, the same form as `effectiveFrom`.
 */
async function closingsOnUnits(db: Db, companyId: string, unitIds: string[]) {
  if (!unitIds.length) return [];
  const deals = await db.deal.findMany({ where: { companyId, unitId: { in: unitIds }, state: "CLOSED" }, select: { id: true, unitId: true, agreedPriceMinor: true, stateChangedAt: true } });
  if (!deals.length) return [];
  const zone = await companyTimeZone(db, companyId);
  return deals.map((deal) => ({ id: deal.id, unitId: deal.unitId, agreedPriceMinor: deal.agreedPriceMinor ?? 0, closedOn: businessDateOf(deal.stateChangedAt, zone) }));
}

/** The Units with open business, each with its reasons: an open listing, a deal not finished, a hold not resolved. */
async function unitsWithOpenSales(db: Db, companyId: string, units: BuildingUnit[]) {
  const ids = units.map((u) => u.id);
  const reasons = new Map<string, Set<string>>();
  const note = (unitId: string, reason: string) => reasons.set(unitId, (reasons.get(unitId) ?? new Set<string>()).add(reason));
  const listings = await db.listing.findMany({ where: { companyId, unitId: { in: ids }, state: { in: [...OPEN_LISTING_STATES] } }, select: { unitId: true } });
  for (const l of listings) note(l.unitId, "OPEN_LISTING");
  const deals = await db.deal.findMany({ where: { companyId, unitId: { in: ids }, state: { notIn: [...TERMINAL_DEAL_STATES] } }, select: { unitId: true } });
  for (const d of deals) note(d.unitId, "UNFINISHED_DEAL");
  const holds = await db.doubleSaleHold.findMany({ where: { companyId, unitId: { in: ids } } });
  for (const h of holds) if (!isCleared(h)) note(h.unitId, "UNRESOLVED_HOLD");
  return units.filter((u) => reasons.has(u.id)).map((u) => ({ unitId: u.id, unitNumber: u.unitNumber, reasons: [...(reasons.get(u.id) ?? [])] }));
}

const REASON_WORDS: Record<string, string> = { OPEN_LISTING: "open listing", UNFINISHED_DEAL: "unfinished deal", UNRESOLVED_HOLD: "unresolved double-sale hold" };

/**
 * Takes the Building out of sales from `effectiveTo`. Refused (`BUILDING_HAS_OPEN_SALES`, `details`
 * naming the Units) while any Unit of the Building has a Listing in an open state, a Deal not in a
 * finished state, or a double-sale hold not resolved and cleared. Refused (`END_BEFORE_LAST_CLOSING`,
 * ledger review F2) when `effectiveTo` is before the day a sale in the period closed: the period
 * would otherwise end before a sale it made, and that sale would fall out of what the period sold.
 * The closing day itself is accepted (the end day is inclusive for a closing: close the last flat
 * today, end the period today). Otherwise every Unit's still-open inventory item is detached through
 * `detachInventoryItem` and the period is closed.
 */
export async function endSalesBuilding(db: Db, args: { companyId: string; buildingId: string; effectiveTo: Date; byUserId?: string | null; authorisedByPersonId?: string | null }) {
  const { companyId, buildingId } = args;
  await assertBuilding(db, companyId, buildingId);
  // The period rules first: a Building not in sales, or an end before the start, is refused as core does.
  const to = toUtcDayKey(args.effectiveTo);
  const open = assertMayDetach("SALES_BUILDING_ATTACHMENT", await listSalesBuildingAttachmentPeriods(db, companyId, buildingId), to);
  // Ledger review F2: no end before a sale the period made. Deleted flats are read too.
  const everyUnit = await everyUnitOfBuilding(db, companyId, buildingId);
  const inPeriod = (await closingsOnUnits(db, companyId, everyUnit.map((u) => u.id))).filter((c) => c.closedOn.getTime() >= open.effectiveFrom.getTime());
  const last = inPeriod.reduce<(typeof inPeriod)[number] | null>((latest, c) => (latest && latest.closedOn.getTime() >= c.closedOn.getTime() ? latest : c), null);
  if (last && to.getTime() < last.closedOn.getTime()) {
    const unitNumber = everyUnit.find((u) => u.id === last.unitId)?.unitNumber ?? null;
    throw new SalesBuildingRuleError(
      "END_BEFORE_LAST_CLOSING",
      `A sale in this building closed on ${dayText(last.closedOn)}${unitNumber ? ` (unit ${unitNumber})` : ""}. The building's sales period cannot end before that date: choose ${dayText(last.closedOn)} or later.`,
      { lastClosingOn: dayText(last.closedOn), unitId: last.unitId, unitNumber, effectiveTo: dayText(to) },
    );
  }
  const units = await unitsOfBuilding(db, companyId, buildingId);
  const blocked = await unitsWithOpenSales(db, companyId, units);
  if (blocked.length) {
    const named = blocked.map((b) => `${b.unitNumber} (${b.reasons.map((r) => REASON_WORDS[r] ?? r).join(", ")})`).join("; ");
    throw new SalesBuildingRuleError("BUILDING_HAS_OPEN_SALES", `These units still have open sales business: ${named}. Withdraw the listing, finish the deal or resolve the hold first.`, { units: blocked });
  }
  const detachedUnitIds: string[] = [];
  for (const u of units) {
    if (!(await activeInventoryItem(db, companyId, u.id))) continue;
    await detachInventoryItem(db, { companyId, unitId: u.id, effectiveTo: args.effectiveTo, byUserId: args.byUserId, authorisedByPersonId: args.authorisedByPersonId });
    detachedUnitIds.push(u.id);
  }
  const attachment = await closeSalesBuildingAttachment(db, { companyId, buildingId, effectiveTo: args.effectiveTo, byUserId: args.byUserId });
  return { attachment, detachedUnitIds };
}

/** One period as the API returns it (contract 3.1). Dates are ISO strings; money is integer minor units. */
export type SalesBuildingPeriodView = {
  id: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  sellMode: SalesSellMode;
  capacity: SalesCapacity;
  costMinor: number | null;
  askingPriceMinor: number | null;
  currency: string;
  offerTerms: string | null;
  description: string | null;
  viewingArrangements: string | null;
  /** Units of the Building (deleted ones included) with an inventory item overlapping the period, or sold in it. */
  unitCount: number;
  /** CLOSED deals on the Building's Units whose closing DAY falls in the period, its end day included. */
  soldCount: number;
  /** The sum of their agreed prices: the price sold, never stored. */
  soldTotalMinor: number;
  /** The SELLER on record, and their name for the screen (section 10.4: record them, SHOW them). */
  ownerPersonId: string | null;
  ownerName: string | null;
  ownerIsCompanySelf: boolean;
  /**
   * RECORDED or NOT_ASKED (schema `BuildingOwnerOrigin`): returned so a screen can tell "nobody was
   * ever asked about this period" from "the seller went missing", which read the same before it existed.
   */
  ownerOrigin: BuildingOwnerOrigin;
};

const time = (d: Date | null | undefined) => (d ? d.getTime() : Number.POSITIVE_INFINITY);

/**
 * Every period of the Building in sales, oldest first, with its counts (ledger review F2).
 *
 * A CLOSED Deal on a Unit of the Building is counted in the period holding its closing DAY: the
 * business day, in the Company's time zone, of `stateChangedAt` (an instant, which for a closed deal
 * is the closing). The period's end day is INCLUSIVE for a closing: a flat closed on the day the
 * period ends is in it. When one period ends and the next begins on the same day, a closing on that
 * day is counted once, in the period that ended (the periods are read oldest first and a deal is
 * never counted twice).
 *
 * The Units are every Unit that is or was in the Building, soft-deleted ones included: a flat deleted
 * after its sale was still sold. A Unit is counted in a period when one of its inventory items
 * overlaps it (half-open [from, to)), or when it was sold in it.
 */
export async function readSalesBuildingPeriods(db: Db, companyId: string, buildingId: string): Promise<SalesBuildingPeriodView[]> {
  const periods = await listSalesBuildingAttachmentPeriods(db, companyId, buildingId);
  if (!periods.length) return [];
  const unitIds = (await everyUnitOfBuilding(db, companyId, buildingId)).map((u) => u.id);
  const items = unitIds.length ? await db.salesInventoryItem.findMany({ where: { companyId, unitId: { in: unitIds } } }) : [];
  const closings = await closingsOnUnits(db, companyId, unitIds);
  // The sellers of these periods, by one read, so a screen gets a name and not an id. A period that
  // predates the field has none, and that is answered as null rather than as a blank name.
  const sellerIds = [...new Set(periods.map((p) => p.ownerPersonId).filter((id): id is string => !!id))];
  const sellers = sellerIds.length ? await db.person.findMany({ where: { id: { in: sellerIds }, companyId }, select: { id: true, name: true, isCompanySelf: true } }) : [];
  const sellerOf = new Map(sellers.map((x) => [x.id, x]));
  const counted = new Set<string>();
  return periods.map((p) => {
    const from = p.effectiveFrom.getTime();
    const to = time(p.effectiveTo);
    const sold = closings.filter((c) => !counted.has(c.id) && c.closedOn.getTime() >= from && c.closedOn.getTime() <= to);
    for (const c of sold) counted.add(c.id);
    const inPeriod = new Set([...items.filter((i) => i.effectiveFrom.getTime() < to && time(i.effectiveTo) > from).map((i) => i.unitId), ...sold.map((c) => c.unitId)]);
    return {
      id: p.id,
      effectiveFrom: p.effectiveFrom.toISOString(),
      effectiveTo: p.effectiveTo ? p.effectiveTo.toISOString() : null,
      sellMode: p.sellMode,
      capacity: p.capacity,
      costMinor: p.costMinor ?? null,
      askingPriceMinor: p.askingPriceMinor ?? null,
      currency: p.currency,
      offerTerms: p.offerTerms ?? null,
      description: p.description ?? null,
      viewingArrangements: p.viewingArrangements ?? null,
      unitCount: inPeriod.size,
      soldCount: sold.length,
      soldTotalMinor: sold.reduce((sum, c) => sum + c.agreedPriceMinor, 0),
      ownerPersonId: p.ownerPersonId ?? null,
      ownerName: p.ownerPersonId ? (sellerOf.get(p.ownerPersonId)?.name ?? null) : null,
      ownerIsCompanySelf: p.ownerPersonId ? (sellerOf.get(p.ownerPersonId)?.isCompanySelf ?? false) : false,
      ownerOrigin: p.ownerOrigin,
    };
  });
}
