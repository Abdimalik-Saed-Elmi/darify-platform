/**
 * Pure rules for a sales Listing (brief 8 F). No Prisma here.
 *
 * STATE. A Listing's state is explicit and stored; it is never inferred from another record.
 *   DRAFT        being prepared; not offered to buyers.
 *   LISTED       offered for sale at its asking price.
 *   UNDER_OFFER  a Deal (section G) holds it: an offer or reservation is in progress.
 *   WITHDRAWN    taken off the market by the Company; may be listed again.
 *   SOLD         the sale closed (section G). Terminal.
 * Who may move it:
 *   by staff (the listing API):  DRAFT -> LISTED, DRAFT -> WITHDRAWN, LISTED -> WITHDRAWN, WITHDRAWN -> LISTED
 *   by the Deal (section G):     LISTED -> UNDER_OFFER, UNDER_OFFER -> LISTED (the deal fell through),
 *                                UNDER_OFFER -> SOLD (closing)
 * A listing UNDER_OFFER cannot be withdrawn by staff: the Deal has to end first, so a buyer's
 * reservation is never orphaned by a listing screen.
 *
 * OPEN. DRAFT, LISTED and UNDER_OFFER are open. A sales inventory item has at most one open listing.
 *
 * PRICE. askingPriceMinor is an integer number of minor units (cents) of `currency`, the Company's
 * currency when the listing was made (ADR-010; the books' toCents convention). It is set while the
 * listing is DRAFT, LISTED or WITHDRAWN, and frozen once a Deal holds it or it is sold.
 *
 * AVAILABILITY. Two facts, kept apart:
 *   availableFrom      the Company's own date from which the Unit is offered (stored; optional);
 *   possession         read, never stored: VACANT_POSSESSION, or SUBJECT_TO_TENANCY until
 *                      tenancyEndsOn. It comes from pm through the composition root (listing.service.ts),
 *                      because occupancy is a pm-only fact (ADR-005).
 */

import { plainStateLabel } from "./state-labels";

export const LISTING_STATES = ["DRAFT", "LISTED", "UNDER_OFFER", "WITHDRAWN", "SOLD"] as const;
export type ListingState = (typeof LISTING_STATES)[number];
export const OPEN_LISTING_STATES: readonly ListingState[] = ["DRAFT", "LISTED", "UNDER_OFFER"];
export type TransitionActor = "STAFF" | "DEAL";

const MOVES: Record<TransitionActor, Partial<Record<ListingState, readonly ListingState[]>>> = {
  STAFF: { DRAFT: ["LISTED", "WITHDRAWN"], LISTED: ["WITHDRAWN"], WITHDRAWN: ["LISTED"] },
  DEAL: { LISTED: ["UNDER_OFFER"], UNDER_OFFER: ["LISTED", "SOLD"] },
};

export const PRICE_EDITABLE_STATES: readonly ListingState[] = ["DRAFT", "LISTED", "WITHDRAWN"];

export class ListingRuleError extends Error {
  constructor(
    readonly code: "BAD_TRANSITION" | "BAD_PRICE" | "PRICE_FROZEN" | "NO_INVENTORY_ITEM" | "OPEN_LISTING_EXISTS" | "BAD_INITIAL_STATE",
    message: string,
  ) {
    super(message);
    this.name = "ListingRuleError";
  }
}

export function isOpen(state: ListingState): boolean {
  return OPEN_LISTING_STATES.includes(state);
}

export function mayTransition(from: ListingState, to: ListingState, by: TransitionActor): boolean {
  return (MOVES[by][from] ?? []).includes(to);
}

export function assertTransition(from: ListingState, to: ListingState, by: TransitionActor): void {
  if (mayTransition(from, to, by)) return;
  const other: TransitionActor = by === "STAFF" ? "DEAL" : "STAFF";
  const hint = mayTransition(from, to, other) ? (by === "STAFF" ? " Only a deal can make that change." : " Only staff can make that change.") : "";
  throw new ListingRuleError("BAD_TRANSITION", `A listing cannot move from ${plainStateLabel(from)} to ${plainStateLabel(to)}.${hint}`);
}

/** A price in minor units: a positive safe integer (ADR-010). */
export function assertAskingPriceMinor(value: unknown): asserts value is number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    throw new ListingRuleError("BAD_PRICE", "The asking price must be a whole number of cents greater than zero.");
  }
}

/**
 * The price is frozen UNDER_OFFER and SOLD (F-5). The refusal names the state in words (round 10
 * H4). Staff cannot withdraw a listing UNDER_OFFER (F-4), so the sentence does not suggest it:
 * the Deal has to close or fall through first.
 */
export function assertPriceEditable(state: ListingState): void {
  if (PRICE_EDITABLE_STATES.includes(state)) return;
  const message =
    state === "SOLD"
      ? "The asking price cannot change once the unit is sold."
      : "The asking price cannot change while an offer is being considered. Let the offer close or fall through first.";
  throw new ListingRuleError("PRICE_FROZEN", message);
}

/** The read-time availability of a listing's Unit. */
export type Possession =
  | { possession: "VACANT_POSSESSION"; tenancyEndsOn: null }
  | { possession: "SUBJECT_TO_TENANCY"; tenancyEndsOn: Date | null }
  | { possession: "UNKNOWN"; tenancyEndsOn: null };

export function possessionOf(enc: { subjectToTenancy: boolean; tenancyEndsOn: Date | null } | null): Possession {
  if (!enc) return { possession: "UNKNOWN", tenancyEndsOn: null };
  return enc.subjectToTenancy ? { possession: "SUBJECT_TO_TENANCY", tenancyEndsOn: enc.tenancyEndsOn } : { possession: "VACANT_POSSESSION", tenancyEndsOn: null };
}
