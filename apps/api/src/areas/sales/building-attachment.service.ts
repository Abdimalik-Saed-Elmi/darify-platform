import type { Prisma, SalesCapacity, SalesSellMode } from "@prisma/client";
import { assertBuilding, attachBuildingRole, detachBuildingRole, unitsOfBuilding, type BuildingUnit } from "@/areas/core/building-role.service";
import { assertMayDetach, BuildingRoleRuleError, OPEN_SLOT, openPeriod, toUtcDayKey } from "@/areas/core/building-roles";
import { UnitRoleRuleError } from "@/areas/core/unit-role.service";
import { AppError } from "@/utils/errors";
import { isCleared } from "@/areas/sales/double-sale";
import { TERMINAL_DEAL_STATES } from "@/areas/sales/deal-rules";
import { activeInventoryItem, attachInventoryItem, detachInventoryItem } from "@/areas/sales/inventory-item.service";
import { OPEN_LISTING_STATES } from "@/areas/sales/listing-rules";

/**
 * sales's building attachment (Brief 16 item 4; BRIEF-16-contracts.md section 2, rulings D1, D4).
 * `SalesBuildingAttachment` (`sales_building_attachments`) says "this Building is in the Company's
 * sales business from effectiveFrom to effectiveTo", with what belongs to the Building there: how it
 * is offered (`sellMode`, `capacity`), what the Company paid (`costMinor`), the asking price and the
 * offer's words. The ONLY writer of the table
 * (src/areas/sales/building-attachment-single-writer.test.ts fails the build otherwise).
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
  /** ISO code. The caller supplies the Company's currency when the request names none. */
  currency: string;
  offerTerms?: string | null;
  description?: string | null;
  viewingArrangements?: string | null;
  byUserId?: string | null;
};
export type CloseSalesBuildingAttachment = { companyId: string; buildingId: string; effectiveTo: Date; byUserId?: string | null };

/** Every period of the Building in sales, closed ones included, oldest first. */
export const listSalesBuildingAttachmentPeriods = (db: Db, companyId: string, buildingId: string) =>
  db.salesBuildingAttachment.findMany({ where: { companyId, buildingId }, orderBy: [{ effectiveFrom: "asc" }, { id: "asc" }] });

export async function openSalesBuildingAttachment(db: Db, args: OpenSalesBuildingAttachment) {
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
    readonly code: "UNIT_NOT_IN_BUILDING" | "BUILDING_HAS_NO_UNITS" | "BUILDING_HAS_OPEN_SALES",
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

export type SalesBuildingPatch = Partial<Pick<OpenSalesBuildingAttachment, "sellMode" | "capacity" | "costMinor" | "askingPriceMinor" | "currency" | "offerTerms" | "description" | "viewingArrangements">>;

/** The open period's descriptive fields. Its Building and dates never change here. */
export async function updateSalesBuildingAttachment(db: Db, args: { companyId: string; buildingId: string; fields: SalesBuildingPatch }) {
  await assertBuilding(db, args.companyId, args.buildingId);
  const open = openPeriod(await listSalesBuildingAttachmentPeriods(db, args.companyId, args.buildingId));
  if (!open) throw new BuildingRoleRuleError("NOT_ATTACHED", "This building is not in Real Estate.");
  const f = args.fields;
  const patch: Prisma.SalesBuildingAttachmentUpdateInput = {};
  if (f.sellMode !== undefined) patch.sellMode = f.sellMode;
  if (f.capacity !== undefined) patch.capacity = f.capacity;
  if (f.costMinor !== undefined) patch.costMinor = f.costMinor;
  if (f.askingPriceMinor !== undefined) patch.askingPriceMinor = f.askingPriceMinor;
  if (f.currency !== undefined) patch.currency = f.currency;
  if (f.offerTerms !== undefined) patch.offerTerms = f.offerTerms;
  if (f.description !== undefined) patch.description = f.description;
  if (f.viewingArrangements !== undefined) patch.viewingArrangements = f.viewingArrangements;
  return db.salesBuildingAttachment.update({ where: { id: open.id }, data: { ...patch } });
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
 * finished state, or a double-sale hold not resolved and cleared. Otherwise every Unit's still-open
 * inventory item is detached through `detachInventoryItem` and the period is closed.
 */
export async function endSalesBuilding(db: Db, args: { companyId: string; buildingId: string; effectiveTo: Date; byUserId?: string | null; authorisedByPersonId?: string | null }) {
  const { companyId, buildingId } = args;
  await assertBuilding(db, companyId, buildingId);
  // The period rules first: a Building not in sales, or an end before the start, is refused as core does.
  assertMayDetach("SALES_BUILDING_ATTACHMENT", await listSalesBuildingAttachmentPeriods(db, companyId, buildingId), toUtcDayKey(args.effectiveTo));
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
  /** Units of the Building with an inventory item overlapping the period. */
  unitCount: number;
  /** CLOSED deals on those Units whose closing falls in the period. */
  soldCount: number;
  /** The sum of their agreed prices: the price sold, never stored. */
  soldTotalMinor: number;
};

const time = (d: Date | null | undefined) => (d ? d.getTime() : Number.POSITIVE_INFINITY);

/**
 * Every period of the Building in sales, oldest first, with its counts. A Unit is counted in a period
 * when one of its inventory items overlaps it (half-open [from, to)); a CLOSED Deal is counted in the
 * period holding its closing date (`stateChangedAt`, the business date of the last transition, which
 * for a closed deal is the closing) when its Unit is one of those Units.
 */
export async function readSalesBuildingPeriods(db: Db, companyId: string, buildingId: string): Promise<SalesBuildingPeriodView[]> {
  const periods = await listSalesBuildingAttachmentPeriods(db, companyId, buildingId);
  if (!periods.length) return [];
  const unitIds = (await unitsOfBuilding(db, companyId, buildingId)).map((u) => u.id);
  const items = unitIds.length ? await db.salesInventoryItem.findMany({ where: { companyId, unitId: { in: unitIds } } }) : [];
  const deals = unitIds.length ? await db.deal.findMany({ where: { companyId, unitId: { in: unitIds }, state: "CLOSED" }, select: { unitId: true, agreedPriceMinor: true, stateChangedAt: true } }) : [];
  return periods.map((p) => {
    const from = p.effectiveFrom.getTime();
    const to = time(p.effectiveTo);
    const inPeriod = new Set(items.filter((i) => i.effectiveFrom.getTime() < to && time(i.effectiveTo) > from).map((i) => i.unitId));
    const sold = deals.filter((d) => inPeriod.has(d.unitId) && d.stateChangedAt.getTime() >= from && d.stateChangedAt.getTime() < to);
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
      soldTotalMinor: sold.reduce((sum, d) => sum + (d.agreedPriceMinor ?? 0), 0),
    };
  });
}
