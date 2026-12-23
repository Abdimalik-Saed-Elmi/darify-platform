import type { Prisma } from "@prisma/client";
import { activeInventoryItem } from "@/business/sales/inventory-item.service";
import {
  assertAskingPriceMinor,
  assertPriceEditable,
  assertTransition,
  isOpen,
  ListingRuleError,
  OPEN_LISTING_STATES,
  possessionOf,
  type ListingState,
  type Possession,
  type TransitionActor,
} from "@/business/sales/listing-rules";

/**
 * sales Listings (brief 8 F; rules in listing-rules.ts). A Listing offers the Unit of an open sales
 * inventory item at an asking price.
 *
 * THE HARD PART: a Unit rented and for sale at once. Both roles are attached (pm's RentalUnit and
 * sales's SalesInventoryItem) and nothing here touches the Lease: the tenant keeps it and the buyer
 * buys subject to it. A listing must still say so, and sales may not read pm (ADR-041(c)), nor ask
 * core whether a Unit is occupied (ADR-005: occupancy is a pm-only fact). So this service takes a
 * `TenancyEncumbranceReader` as an argument, a plain function it knows nothing about. The composition
 * root (src/routes/admin/sales/**) builds it from pm's readTenancyEncumbrance. Neither area imports
 * the other, and with no reader the listing's possession is UNKNOWN rather than guessed.
 */

type Db = Prisma.TransactionClient;

export type TenancyEncumbrance = { subjectToTenancy: boolean; tenancyEndsOn: Date | null };
/** Supplied by the composition root; sales never builds one itself. */
export type TenancyEncumbranceReader = (unit: { companyId: string; unitId: string }) => Promise<TenancyEncumbrance>;

export type ListingRow = NonNullable<Awaited<ReturnType<Db["listing"]["findFirst"]>>>;
export type ListingView = ListingRow & Possession;

export async function withPossession(rows: ListingRow[], read?: TenancyEncumbranceReader): Promise<ListingView[]> {
  const byUnit = new Map<string, Promise<TenancyEncumbrance | null>>();
  for (const r of rows) {
    if (!byUnit.has(r.unitId)) byUnit.set(r.unitId, read ? read({ companyId: r.companyId, unitId: r.unitId }) : Promise.resolve(null));
  }
  const out: ListingView[] = [];
  for (const r of rows) out.push({ ...r, ...possessionOf(await byUnit.get(r.unitId)!) });
  return out;
}

export async function createListing(
  db: Db,
  args: {
    companyId: string;
    unitId: string;
    askingPriceMinor: number;
    currency: string;
    availableFrom?: Date | null;
    notes?: string | null;
    state?: "DRAFT" | "LISTED";
    byUserId?: string | null;
    now?: Date;
  },
): Promise<ListingRow> {
  assertAskingPriceMinor(args.askingPriceMinor);
  const state = args.state ?? "DRAFT";
  if (state !== "DRAFT" && state !== "LISTED") throw new ListingRuleError("BAD_INITIAL_STATE", "A new listing starts as DRAFT or LISTED.");
  const item = await activeInventoryItem(db, args.companyId, args.unitId);
  if (!item) throw new ListingRuleError("NO_INVENTORY_ITEM", "This unit is not in sales inventory. Add it to sales inventory first.");
  const open = await db.listing.count({ where: { companyId: args.companyId, salesInventoryItemId: item.id, state: { in: [...OPEN_LISTING_STATES] } } });
  if (open) throw new ListingRuleError("OPEN_LISTING_EXISTS", "This unit already has an open listing.");
  const now = args.now ?? new Date();
  return db.listing.create({
    data: {
      companyId: args.companyId,
      unitId: args.unitId,
      salesInventoryItemId: item.id,
      askingPriceMinor: args.askingPriceMinor,
      currency: args.currency,
      state,
      stateChangedAt: now,
      // Optional fields are written as explicit nulls, so a `field: null` query matches on MongoDB.
      listedAt: state === "LISTED" ? now : null,
      availableFrom: args.availableFrom ?? null,
      notes: args.notes ?? null,
      createdByUserId: args.byUserId ?? null,
    },
  });
}

export const getListing = (db: Db, companyId: string, listingId: string) => db.listing.findFirst({ where: { id: listingId, companyId } });

export async function listListings(
  db: Db,
  args: { companyId: string; state?: ListingState; unitId?: string; open?: boolean; page?: number; limit?: number },
): Promise<{ rows: ListingRow[]; total: number }> {
  const where: Prisma.ListingWhereInput = {
    companyId: args.companyId,
    ...(args.state ? { state: args.state } : args.open ? { state: { in: [...OPEN_LISTING_STATES] } } : {}),
    ...(args.unitId ? { unitId: args.unitId } : {}),
  };
  const page = args.page ?? 1;
  const limit = args.limit ?? 50;
  const [rows, total] = await Promise.all([
    db.listing.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * limit, take: limit }),
    db.listing.count({ where }),
  ]);
  return { rows, total };
}

export async function updateListing(
  db: Db,
  args: { companyId: string; listingId: string; askingPriceMinor?: number; availableFrom?: Date | null; notes?: string | null },
): Promise<ListingRow | null> {
  const row = await getListing(db, args.companyId, args.listingId);
  if (!row) return null;
  const data: Prisma.ListingUpdateInput = {};
  if (args.askingPriceMinor !== undefined) {
    assertAskingPriceMinor(args.askingPriceMinor);
    assertPriceEditable(row.state as ListingState);
    data.askingPriceMinor = args.askingPriceMinor;
  }
  if (args.availableFrom !== undefined) data.availableFrom = args.availableFrom;
  if (args.notes !== undefined) data.notes = args.notes;
  if (!Object.keys(data).length) return row;
  return db.listing.update({ where: { id: row.id }, data });
}

/**
 * Moves a listing's state. `by: "STAFF"` is the listing API; `by: "DEAL"` is section G's deal
 * pipeline (offer -> UNDER_OFFER; fell through -> LISTED; closed -> SOLD). Conditional on the state
 * read, so two writers racing the same listing cannot both move it.
 */
export async function transitionListing(
  db: Db,
  args: { companyId: string; listingId: string; to: ListingState; by: TransitionActor; now?: Date },
): Promise<ListingRow | null> {
  const row = await getListing(db, args.companyId, args.listingId);
  if (!row) return null;
  const from = row.state as ListingState;
  assertTransition(from, args.to, args.by);
  if (isOpen(args.to) && !isOpen(from)) {
    // Re-opening (WITHDRAWN -> LISTED) needs the inventory item still attached, and no other open listing.
    const item = await activeInventoryItem(db, args.companyId, row.unitId);
    if (!item || item.id !== row.salesInventoryItemId) throw new ListingRuleError("NO_INVENTORY_ITEM", "This unit is no longer in sales inventory.");
    const other = await db.listing.count({ where: { companyId: args.companyId, salesInventoryItemId: item.id, id: { not: row.id }, state: { in: [...OPEN_LISTING_STATES] } } });
    if (other) throw new ListingRuleError("OPEN_LISTING_EXISTS", "This unit already has another open listing.");
  }
  const now = args.now ?? new Date();
  const moved = await db.listing.updateMany({
    where: { id: row.id, state: from },
    data: {
      state: args.to,
      stateChangedAt: now,
      ...(args.to === "LISTED" && !row.listedAt ? { listedAt: now } : {}),
    },
  });
  if (moved.count !== 1) throw new ListingRuleError("BAD_TRANSITION", "The listing changed while this was being saved. Reload it and try again.");
  return getListing(db, args.companyId, row.id);
}
