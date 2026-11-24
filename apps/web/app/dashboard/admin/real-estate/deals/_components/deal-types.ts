// Follows: app/dashboard/admin/leases/_components/types.ts (route-local types and status map, catalogue pattern 14 and 24, rows 22-26)
// Types of what the deal endpoints return, the one local STATUS map, and the money helpers. Nothing here computes money.

import { formatMoney } from "@/lib/money";
import { minorToMajor } from "@/lib/association-statements";
import { todayLocal } from "@/lib/local-day";

export type DealState =
  | "LISTED"
  | "OFFER"
  | "RESERVATION"
  | "CLOSING"
  | "CLOSED"
  | "WITHDRAWN"
  | "FALLEN_THROUGH"
  | "FORFEITED";

export type DealRow = {
  id: string;
  listingId: string;
  unitId: string;
  buyerPersonId: string;
  sellerPersonId: string | null;
  state: DealState;
  offerPriceMinor: number;
  agreedPriceMinor: number | null;
  currency: string;
  depositMinor: number;
  depositAccountId: string | null;
  depositPaymentMethodId: string | null;
  depositReceivedAt: string | null;
  depositOutcome: "REFUNDED" | "FORFEITED" | "APPLIED_TO_PRICE" | null;
  depositSettledAt: string | null;
  depositSettledAccountId: string | null;
  stateChangedAt: string;
  version: number;
  createdById: string | null;
  createdAt: string;
  updatedAt: string;
};

export type DealEventRow = {
  id: string;
  kind: string;
  fromState: DealState;
  toState: DealState;
  occurredAt: string;
  byUserId: string | null;
  note: string | null;
  facts: Record<string, unknown> | null;
  createdAt: string;
};

export type DealDocumentRow = { id: string; documentId: string; kind: string; attachedAt: string };
export type DealView = DealRow & { events: DealEventRow[]; documents: DealDocumentRow[] };

export type ListingRead = {
  id: string;
  unitId: string;
  state: string;
  askingPriceMinor: number;
  askingPrice: string;
  currency: string;
};

export type UnitRead = { id: string; unitNumber: string; building?: { id: string; name: string } | null };

/** One local STATUS map beside the table, in the shape of GenerateOwnerInvoices.tsx:64-85. Tones are the ones already in the app (pattern 14). */
export const DEAL_STATUS: Record<DealState, { label: string; tone: string }> = {
  LISTED: { label: "Listed", tone: "bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-400/25" },
  OFFER: { label: "Offer", tone: "bg-amber-100 text-amber-900 ring-1 ring-inset ring-amber-700/25" },
  RESERVATION: { label: "Reservation", tone: "bg-sky-100 text-sky-800 ring-1 ring-inset ring-sky-700/25" },
  CLOSING: { label: "Closing", tone: "bg-teal-100 text-teal-800 ring-1 ring-inset ring-teal-700/20" },
  CLOSED: { label: "Closed", tone: "bg-emerald-100 text-emerald-800 ring-1 ring-inset ring-emerald-700/25" },
  WITHDRAWN: { label: "Withdrawn", tone: "bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-400/30" },
  FALLEN_THROUGH: { label: "Fell through", tone: "bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-400/30" },
  FORFEITED: { label: "Forfeited", tone: "bg-rose-100 text-rose-800 ring-1 ring-inset ring-rose-700/25" },
};

export const dealStatus = (s: string) => DEAL_STATUS[s as DealState] ?? DEAL_STATUS.LISTED;

export const DEAL_LIST_TABS = ["ALL", "OFFER", "RESERVATION", "CLOSING", "CLOSED", "ENDED"] as const;
export type DealListTab = (typeof DEAL_LIST_TABS)[number];
export const DEAL_LIST_TAB_LABELS: Record<DealListTab, string> = {
  ALL: "All",
  OFFER: "Offer",
  RESERVATION: "Reservation",
  CLOSING: "Closing",
  CLOSED: "Closed",
  ENDED: "Ended",
};
export const ENDED_STATES: DealState[] = ["WITHDRAWN", "FALLEN_THROUGH", "FORFEITED"];
export const TERMINAL_STATES: DealState[] = ["CLOSED", ...ENDED_STATES];

/** The events' kind label, shown as the History "What" badge (the StockHistorySection TYPE_LABEL / TYPE_CLASS shape). */
export function eventLabel(e: Pick<DealEventRow, "kind" | "toState" | "fromState">): { label: string; cls: string } {
  if (e.kind === "DEPOSIT_CORRECTED") return { label: "Deposit corrected", cls: "border-amber-200 bg-amber-50 text-amber-800" };
  if (e.kind === "CLOSE_BLOCKED") return { label: "Close refused", cls: "border-rose-200 bg-rose-50 text-rose-800" };
  if (e.kind === "FORFEIT_BLOCKED") return { label: "Forfeit refused", cls: "border-rose-200 bg-rose-50 text-rose-800" };
  const s = dealStatus(e.toState);
  const cls: Record<string, string> = {
    OFFER: "border-amber-200 bg-amber-50 text-amber-800",
    RESERVATION: "border-sky-200 bg-sky-50 text-sky-800",
    CLOSING: "border-teal-200 bg-teal-50 text-teal-800",
    CLOSED: "border-emerald-200 bg-emerald-50 text-emerald-800",
    FORFEITED: "border-rose-200 bg-rose-50 text-rose-800",
  };
  return { label: s.label, cls: cls[e.toState] ?? "border-slate-200 bg-slate-50 text-slate-700" };
}

/** Minor units to the web's money style ("$12.50"). */
export const moneyMinor = (minor: number | null | undefined) => formatMoney(minorToMajor(minor ?? 0));

/** Major units typed by a person to cents (pattern 10: no shared helper exists, so a local one-liner). */
export const toCents = (v: string) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
};

/**
 * A deal move's date field as the API's `occurredAt`. Today is sent as nothing, so the API dates it "now": a day sent as 00:00 UTC
 * would fall before the deal's own earlier move made today (the API refuses a move dated before the previous one). Any other day
 * is sent as that UTC day.
 */
export const dealOccurredAt = (ymd: string): string | undefined => (!ymd || ymd === todayLocal() ? undefined : `${ymd}T00:00:00.000Z`);

export const DEALS_HREF = "/dashboard/admin/real-estate/deals";
export const dealHref = {
  list: DEALS_HREF,
  new: `${DEALS_HREF}/new`,
  detail: (id: string) => `${DEALS_HREF}/${id}`,
  reserve: (id: string) => `${DEALS_HREF}/${id}/reserve`,
};

export const dealKeys = {
  list: ["sales-deals"] as const,
  one: (id: string) => ["sales-deal", id] as const,
};
