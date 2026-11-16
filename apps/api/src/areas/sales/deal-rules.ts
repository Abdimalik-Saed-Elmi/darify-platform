/**
 * The Deal pipeline as an explicit state machine (pure, no Prisma). Brief 8 G.
 *
 *   LISTED --offer--> OFFER --reserve (deposit)--> RESERVATION --start closing--> CLOSING --close--> CLOSED
 *
 * and three exits:
 *   WITHDRAWN       from OFFER or RESERVATION: a party withdraws. A held deposit is refunded.
 *   FALLEN_THROUGH  from RESERVATION or CLOSING: the deal fails for a reason that is not the
 *                   buyer's default (title, finance, the seller). A held deposit is refunded.
 *   FORFEITED       from RESERVATION or CLOSING: the buyer defaults. The held deposit is
 *                   forfeited, and this is the only exit that keeps it from the buyer.
 *
 * LISTED is where every Deal starts: the Listing is on the market and no offer exists yet. No Deal
 * is ever stored in LISTED; the first DealEvent records LISTED -> OFFER.
 *
 * A transition is only ever requested, by name, by a person. None is inferred from another record's
 * state (the Listing, the money, the documents). Modelled on the WaafiPay transaction's states:
 * the move is a compare-and-set on the state it was read in (deal.service.ts), so two writers can
 * never both move one Deal.
 */
import { fromMinor } from "@/lib/money-minor";

export const DEAL_STATES = ["LISTED", "OFFER", "RESERVATION", "CLOSING", "CLOSED", "WITHDRAWN", "FALLEN_THROUGH", "FORFEITED"] as const;
export type DealState = (typeof DEAL_STATES)[number];

/** States a Deal can no longer leave. */
export const TERMINAL_DEAL_STATES: readonly DealState[] = ["CLOSED", "WITHDRAWN", "FALLEN_THROUGH", "FORFEITED"];

/** States in which a deposit may be held. */
export const DEPOSIT_HOLDING_STATES: readonly DealState[] = ["RESERVATION", "CLOSING"];

/** What happens to a held deposit on entering a state. */
export type DepositEffect = "NONE" | "RECEIVE" | "REFUND" | "FORFEIT" | "APPLY";

/** Every legal move, and what it does to the deposit. Anything not listed is refused. */
export const DEAL_TRANSITIONS: Readonly<Record<DealState, Partial<Record<DealState, DepositEffect>>>> = {
  LISTED: { OFFER: "NONE" },
  OFFER: { RESERVATION: "RECEIVE", WITHDRAWN: "NONE" },
  RESERVATION: { CLOSING: "NONE", WITHDRAWN: "REFUND", FALLEN_THROUGH: "REFUND", FORFEITED: "FORFEIT" },
  CLOSING: { CLOSED: "APPLY", FALLEN_THROUGH: "REFUND", FORFEITED: "FORFEIT" },
  CLOSED: {},
  WITHDRAWN: {},
  FALLEN_THROUGH: {},
  FORFEITED: {},
};

/** A move the state machine does not allow (the API answers 409). */
export class IllegalDealTransition extends Error {
  readonly statusCode = 409;
  constructor(
    readonly from: DealState,
    readonly to: DealState,
  ) {
    super(
      TERMINAL_DEAL_STATES.includes(from)
        ? `The deal is ${label(from)} and can no longer change`
        : `A deal in ${label(from)} cannot move to ${label(to)}`,
    );
    this.name = "IllegalDealTransition";
  }
}

/** A rule the user broke (the API answers 400). */
export class DealRuleError extends Error {
  readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = "DealRuleError";
  }
}

export function label(state: DealState): string {
  return state.toLowerCase().replace(/_/g, " ");
}

export function isDealState(v: unknown): v is DealState {
  return typeof v === "string" && (DEAL_STATES as readonly string[]).includes(v);
}

/** The deposit effect of `from -> to`, or throws IllegalDealTransition. */
export function assertTransition(from: DealState, to: DealState): DepositEffect {
  const effect = DEAL_TRANSITIONS[from]?.[to];
  if (!effect) throw new IllegalDealTransition(from, to);
  return effect;
}

export function canTransition(from: DealState, to: DealState): boolean {
  return !!DEAL_TRANSITIONS[from]?.[to];
}

/**
 * What a Deal transition asks of its Listing (F's deal moves), named explicitly here, never read
 * back: a reservation takes the Listing off the market, an exit from a reservation or a closing puts
 * it back, a closing sells it. An offer, or an offer withdrawn, leaves it as it is.
 */
export function listingMoveFor(from: DealState, to: DealState): "UNDER_OFFER" | "LISTED" | "SOLD" | null {
  if (to === "RESERVATION") return "UNDER_OFFER";
  if (to === "CLOSED") return "SOLD";
  if (DEPOSIT_HOLDING_STATES.includes(from) && TERMINAL_DEAL_STATES.includes(to)) return "LISTED";
  return null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The business date of a transition: given, or now. It may not be before the Deal's last
 * transition (the history reads in order) nor more than a day in the future.
 */
export function transitionDate(input: { occurredAt?: Date | string | null; lastChangedAt?: Date | null; now: Date }): Date {
  const raw = input.occurredAt ?? input.now;
  const at = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(at.getTime())) throw new DealRuleError("The date of the change is not a valid date");
  if (at.getTime() > input.now.getTime() + DAY_MS) throw new DealRuleError("A deal change cannot be dated in the future");
  if (input.lastChangedAt && at.getTime() < input.lastChangedAt.getTime()) {
    throw new DealRuleError("A deal change cannot be dated before the deal's previous change");
  }
  return at;
}

/** A whole, positive amount in minor units (cents), or throws. */
export function positiveMinor(value: unknown, what: string): number {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n <= 0) {
    throw new DealRuleError(`${what} must be a whole, positive amount in minor units (cents)`);
  }
  return n;
}

/** Minor units -> major units. The kernel's one money module; this was the second of three copies. */
export function minorToMajor(minor: number): number {
  return fromMinor(minor);
}

/** The reservation's money rules: a deposit no larger than the price it secures. */
export function planReservation(input: { depositMinor: unknown; agreedPriceMinor?: unknown; offerPriceMinor: number }): {
  depositMinor: number;
  agreedPriceMinor: number;
} {
  const depositMinor = positiveMinor(input.depositMinor, "The deposit");
  const agreedPriceMinor =
    input.agreedPriceMinor === undefined || input.agreedPriceMinor === null
      ? input.offerPriceMinor
      : positiveMinor(input.agreedPriceMinor, "The agreed price");
  if (depositMinor > agreedPriceMinor) throw new DealRuleError("The deposit cannot be more than the agreed price");
  return { depositMinor, agreedPriceMinor };
}

/** Kinds of signed paper a Deal holds (DealDocument.kind). */
export const DEAL_PAPER_KINDS = ["OFFER_LETTER", "RESERVATION_AGREEMENT", "DEPOSIT_RECEIPT", "SALE_AGREEMENT", "TRANSFER_DEED", "REFUND_RECEIPT", "FORFEITURE_NOTICE", "OTHER"] as const;
export type DealPaperKind = (typeof DEAL_PAPER_KINDS)[number];

export function dealPaperKind(v: unknown): DealPaperKind {
  if (typeof v === "string" && (DEAL_PAPER_KINDS as readonly string[]).includes(v)) return v as DealPaperKind;
  throw new DealRuleError(`The paper kind must be one of ${DEAL_PAPER_KINDS.join(", ")}`);
}
