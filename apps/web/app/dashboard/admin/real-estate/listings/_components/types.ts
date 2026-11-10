// Follows: app/dashboard/admin/units/_components/types.ts (catalogue rows 19-21)
// Shapes returned by GET /api/v1/admin/sales/listings and /listings/:id (listing.service.ts, sales.controller.ts).
// Money is an integer in cents (askingPriceMinor); the API's own `askingPrice` string is not shown (pattern 12).
import { formatMoney } from "@/lib/money";
import { minorToMajor } from "@/lib/association-statements";
import type { UnitRow } from "@/app/dashboard/admin/units/_components/types";

export type ListingState = "DRAFT" | "LISTED" | "UNDER_OFFER" | "WITHDRAWN" | "SOLD";
export type Possession = "VACANT_POSSESSION" | "SUBJECT_TO_TENANCY" | "UNKNOWN";

export interface ListingRow {
  id: string;
  unitId: string;
  salesInventoryItemId: string;
  askingPriceMinor: number;
  currency: string;
  askingPrice: string;
  state: ListingState;
  stateChangedAt: string;
  listedAt: string | null;
  availableFrom: string | null;
  notes: string | null;
  possession: Possession;
  tenancyEndsOn: string | null;
  createdAt: string;
  updatedAt: string;
}

/** One row of GET /sales/units/:unitId/inventory-items. A null effectiveTo is an open period. */
export interface InventoryItemPeriod {
  id: string;
  unitId: string;
  effectiveFrom: string;
  effectiveTo: string | null;
}

/** A listing joined to its unit (the listing read carries unitId only, round-9 R9-9). */
export interface ListingTableRow extends ListingRow {
  unitNumber: string;
  floorNumber: number | null;
  buildingName: string | null;
}

export function joinUnit(listing: ListingRow, unit: UnitRow | undefined): ListingTableRow {
  return {
    ...listing,
    unitNumber: unit?.unitNumber ?? "Unknown unit",
    floorNumber: unit?.floorNumber ?? null,
    buildingName: unit?.building?.name ?? null,
  };
}

// One local map beside the table, in the shape of GenerateOwnerInvoices.tsx:64-85 (pattern 14).
const EMERALD = "bg-emerald-100 text-emerald-700 ring-1 ring-emerald-600/15";
const AMBER = "bg-amber-100 text-amber-800 ring-1 ring-amber-600/15";
const SKY = "bg-sky-100 text-sky-800 ring-1 ring-sky-600/15";
const SLATE = "bg-slate-100 text-slate-600 ring-1 ring-slate-300/40";

export const LISTING_STATE_LABELS: Record<ListingState, string> = {
  DRAFT: "Draft",
  LISTED: "Listed",
  UNDER_OFFER: "Under offer",
  WITHDRAWN: "Withdrawn",
  SOLD: "Sold",
};

export const LISTING_STATE_TONES: Record<ListingState, string> = {
  DRAFT: SLATE,
  LISTED: SKY,
  UNDER_OFFER: AMBER,
  WITHDRAWN: SLATE,
  SOLD: EMERALD,
};

export const POSSESSION_LABELS: Record<Possession, string> = {
  VACANT_POSSESSION: "Vacant possession",
  SUBJECT_TO_TENANCY: "Subject to tenancy",
  UNKNOWN: "Not known",
};

export const POSSESSION_TONES: Record<Possession, string> = {
  VACANT_POSSESSION: EMERALD,
  SUBJECT_TO_TENANCY: AMBER,
  UNKNOWN: SLATE,
};

export const askingPriceLabel = (l: Pick<ListingRow, "askingPriceMinor" | "currency">) =>
  formatMoney(minorToMajor(l.askingPriceMinor), l.currency);

/** Dollars typed by the user to cents (pattern 10: a local Math.round(n * 100)). */
export const toCents = (v: string): number => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
};

/** The stored cents as the text of the price input. */
export const centsToInput = (minor: number): string => (minor / 100).toFixed(2);
