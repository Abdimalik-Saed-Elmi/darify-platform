/**
 * Occupancy of a Unit — occupied or vacant — is always derived from its active
 * Lease and never recorded separately (see CONTEXT.md).
 *
 *   an active Lease  → OCCUPIED
 *   no active Lease  → VACANT
 *
 * ONE OCCUPANCY PATH (the owner, 23 November 2026, 17:00 section 1). RENTED versus OWNER_OCCUPIED is
 * WITHDRAWN. "When a building is registered as property, its owner is stated then — and that is the
 * end of the owner question. From that point everything is a tenant. Even the owner, if he wants to
 * live in his own unit, is handled as a tenant and as nothing else."
 *
 * Why the distinction had to go rather than merely being tidied: it was TWO SETS OF MONEY RULES, and
 * the owner-occupied one was the under-tested one by construction. On this very seam it granted an
 * owner-occupied Lease two exemptions no other Lease had — no tenant was required, and the rent was
 * excused from the positivity check. So "owner-occupied" was not a kind of occupancy; it was a
 * discount with a flag on it.
 *
 * And the thing it was trying to carry is a FIGURE, NOT A KIND: a lease at market rent, a lease at a
 * reduced rent and a lease at zero are one record with a different number on it. The management fee
 * computes from the Lease, so a lease at zero earns zero and the fee machinery is untouched.
 *
 * What this buys, in one line: nobody could previously tell you whether "32 occupied of 42" counted
 * owner-occupied units. Now occupied means a running Lease, and nothing else.
 *
 * Unit.status and Ownership.occupancyType still exist in the schema, but only
 * as derived caches: they are written solely by syncUnitOccupancy()
 * (services/unit-occupancy.service.ts), which runs on every Lease state change.
 * Reads, filters and reports must use this module, not those columns.
 *
 * Pure: no Prisma client here, so it is unit-tested directly.
 */

export type Occupancy = "OCCUPIED" | "VACANT";

/**
 * Filter value. It used to be `Occupancy | "OCCUPIED"` because OCCUPIED was the UNION of the two
 * occupied kinds; now it is one of the two values themselves, so the union has nothing left to name.
 */
export type OccupancyFilter = Occupancy;

export const OCCUPANCIES: readonly Occupancy[] = ["OCCUPIED", "VACANT"];

/** The Prisma `where` for "this Lease is the Unit's active Lease". */
export const ACTIVE_LEASE_WHERE = {
  status: "ACTIVE",
  isDeleted: false,
} as const;

/*
 * `occupantType` is OPTIONAL here now, and nothing in this module reads it. It stays on the type
 * only so rows loaded by the select below still satisfy it; the day the column goes, this goes with
 * it and no derivation changes.
 */
type LeaseLike = {
  status: string;
  occupantType?: string | null;
  isDeleted?: boolean | null;
  startDate?: Date | string | null;
};

/**
 * THE WHOLE RULE: a Unit with a running Lease is occupied; without one it is vacant. The parameter is
 * deliberately untyped beyond "something or nothing" — who the occupant is cannot change the answer,
 * and that is the ruling rather than an omission here.
 */
export function deriveOccupancy(
  activeLease: object | null | undefined,
): Occupancy {
  return activeLease ? "OCCUPIED" : "VACANT";
}

export function isActiveLease(lease: {
  status: string;
  isDeleted?: boolean | null;
}): boolean {
  return lease.status === ACTIVE_LEASE_WHERE.status && !lease.isDeleted;
}

/** The Unit's active Lease among any set of its Leases (latest start wins). */
export function pickActiveLease<T extends LeaseLike>(
  leases: readonly T[] | null | undefined,
): T | null {
  const active = (leases ?? []).filter(isActiveLease);
  if (!active.length) return null;
  const time = (d: LeaseLike["startDate"]) => (d ? new Date(d).getTime() : 0);
  return active.reduce((best, l) =>
    time(l.startDate) > time(best.startDate) ? l : best,
  );
}

export function occupancyFromLeases(
  leases: readonly LeaseLike[] | null | undefined,
): Occupancy {
  return deriveOccupancy(pickActiveLease(leases));
}

export function isOccupied(occupancy: Occupancy): boolean {
  return occupancy === "OCCUPIED";
}

/** Derived cache value for Unit.status. */
export function unitStatusCache(
  occupancy: Occupancy,
): "AVAILABLE" | "OCCUPIED" {
  return occupancy === "VACANT" ? "AVAILABLE" : "OCCUPIED";
}

/**
 * Derived cache value for Ownership.occupancyType. OWNER_OCCUPIED is RETIRED and is never written
 * from here again — exactly as UnitStatus.MAINTENANCE was retired in this schema: the enum keeps the
 * value so legacy rows still load, and nothing produces it. Measured before deciding, not after:
 * across every database on this machine there were ZERO rows carrying it and ZERO Leases with
 * occupantType OWNER, so retiring it strands nothing.
 */
export function ownershipOccupancyCache(
  occupancy: Occupancy,
): "RENTAL" | "VACANT" {
  return occupancy === "OCCUPIED" ? "RENTAL" : "VACANT";
}

/**
 * Parse an occupancy filter from a query string. Accepts the domain words and the legacy values
 * clients still send (AVAILABLE, RENTAL). Anything else — including the retired MAINTENANCE — is no
 * filter.
 *
 * A BEHAVIOUR CHANGE WORTH SAYING OUT LOUD RATHER THAN LEAVING TO BE DISCOVERED: RENTED, RENTAL and
 * OWNER_OCCUPIED now all mean OCCUPIED, so a saved link or bookmark asking for "rented" returns
 * every occupied Unit, which is a WIDER set than it used to return. That is the ruling's own
 * consequence — those words no longer name different sets — and mapping them is better than a 400 on
 * a link somebody already has. Refusing them was the alternative and it buys nothing: there is no
 * narrower answer left to give.
 */
export function toOccupancy(
  value: string | null | undefined,
): OccupancyFilter | null {
  switch (String(value ?? "").trim().toUpperCase()) {
    case "OCCUPIED":
    case "RENTED":
    case "RENTAL":
    case "OWNER_OCCUPIED":
      return "OCCUPIED";
    case "VACANT":
    case "AVAILABLE":
      return "VACANT";
    default:
      return null;
  }
}

/** Prisma Unit `where` fragment selecting Units with the given occupancy. */
export function occupancyUnitWhere(filter: OccupancyFilter) {
  switch (filter) {
    case "VACANT":
      return { leases: { none: ACTIVE_LEASE_WHERE } };
    case "OCCUPIED":
      return { leases: { some: ACTIVE_LEASE_WHERE } };
  }
}

/** Prisma Unit `select` fragment carrying what deriveOccupancy needs. */
export const OCCUPANCY_LEASE_SELECT = {
  leases: {
    where: ACTIVE_LEASE_WHERE,
    orderBy: { startDate: "desc" as const },
    take: 1,
    select: { status: true, occupantType: true, isDeleted: true, startDate: true },
  },
} as const;

/**
 * THE WORD THAT GOES ON THE WIRE, and it is NOT the internal one. Added 23 November 2026 after an
 * independent review of this change, which reversed a decision of mine.
 *
 * The type above is `OCCUPIED | VACANT`, which is the ruling: a Unit has a running Lease or it does
 * not. **The RESPONSE keeps saying `RENTED`**, because the responses are frozen (ADR-018) and the
 * proof that no screen changed is that the JSON is identical. Changing the word broke five live
 * screens at once: `lib/occupancy.ts` in the web app has no `OCCUPIED` member, so every occupancy
 * badge rendered empty, and `floor-utils.ts` incremented a key outside its `Record` and
 * **undercounted every occupied unit** while reading `occupiedCount` as 0.
 *
 * THIS IS THE SAME CALL THIS FILE ALREADY MAKES TWICE, and that is why it is the right one:
 * `Ownership.occupancyType` keeps `RENTAL` because "renaming it would rewrite every row to say the
 * same thing", and the counts key keeps the name `rented`. A wire word is a name, not a concept —
 * the concept is withdrawn, and the name goes when the web app moves, in one cutover rather than in
 * the middle of a money change.
 */
export type OccupancyWire = "RENTED" | "VACANT";

export function occupancyWire(occupancy: Occupancy): OccupancyWire {
  return occupancy === "OCCUPIED" ? "RENTED" : "VACANT";
}

/**
 * The label a screen shows. It reads from the WIRE word, so it keeps saying "Rented" while the
 * responses do - a report whose `occupancy` says RENTED and whose `status` says "Occupied" would be
 * two answers to one question in one row.
 */
export function occupancyLabel(occupancy: Occupancy): string {
  return occupancyWire(occupancy) === "RENTED" ? "Rented" : "Vacant";
}

/**
 * Who occupies the Unit under a Lease being created or edited. There is ONE answer now, and this
 * function survives only so that the single place which writes the column keeps going through a
 * named rule rather than hard-coding a string in the middle of a service.
 *
 * It takes no input, on purpose. The previous signature read `occupantType` and `occupancyType` off
 * the request, and anything that still accepts those words here would quietly re-create the second
 * path this ruling removed. A request that NAMES the withdrawn concept is refused by the validator,
 * by name — never coerced here, because an answer that is accepted and then dropped is the fault
 * this project keeps finding.
 */
export function resolveLeaseOccupant(): "TENANT" {
  return "TENANT";
}

/**
 * Attach the derived `occupancy` to a Unit row loaded with its Leases (e.g. via
 * OCCUPANCY_LEASE_SELECT) and overwrite the cached `status` with the derived
 * value, so API consumers never see a stale or retired (MAINTENANCE) status.
 */
export function withDerivedOccupancy<
  T extends { leases?: readonly LeaseLike[] | null },
>(
  unit: T,
): Omit<T, "status"> & {
  occupancy: OccupancyWire;
  status: "AVAILABLE" | "OCCUPIED";
} {
  const occupancy = occupancyFromLeases(unit.leases);
  // The WIRE word (see occupancyWire): these rows are frozen responses, and the web app keys its
  // labels and its per-floor counts off this exact string.
  return { ...unit, occupancy: occupancyWire(occupancy), status: unitStatusCache(occupancy) };
}
