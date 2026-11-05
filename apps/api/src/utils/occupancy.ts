/**
 * Occupancy of a Unit — rented, owner-occupied, or vacant — is always derived
 * from its active Lease and never recorded separately (see CONTEXT.md).
 *
 *   active Lease with occupantType TENANT → RENTED
 *   active Lease with occupantType OWNER  → OWNER_OCCUPIED
 *   no active Lease                       → VACANT
 *
 * Unit.status and Ownership.occupancyType still exist in the schema, but only
 * as derived caches: they are written solely by syncUnitOccupancy()
 * (services/unit-occupancy.service.ts), which runs on every Lease state change.
 * Reads, filters and reports must use this module, not those columns.
 *
 * Pure: no Prisma client here, so it is unit-tested directly.
 */

export type Occupancy = "RENTED" | "OWNER_OCCUPIED" | "VACANT";

/** Filter value: a specific Occupancy, or OCCUPIED = rented or owner-occupied. */
export type OccupancyFilter = Occupancy | "OCCUPIED";

export const OCCUPANCIES: readonly Occupancy[] = [
  "RENTED",
  "OWNER_OCCUPIED",
  "VACANT",
];

/** The Prisma `where` for "this Lease is the Unit's active Lease". */
export const ACTIVE_LEASE_WHERE = {
  status: "ACTIVE",
  isDeleted: false,
} as const;

type LeaseLike = {
  status: string;
  occupantType: string;
  isDeleted?: boolean | null;
  startDate?: Date | string | null;
};

export function deriveOccupancy(
  activeLease: { occupantType: string } | null | undefined,
): Occupancy {
  if (!activeLease) return "VACANT";
  return activeLease.occupantType === "OWNER" ? "OWNER_OCCUPIED" : "RENTED";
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
  return occupancy !== "VACANT";
}

/** Derived cache value for Unit.status. */
export function unitStatusCache(
  occupancy: Occupancy,
): "AVAILABLE" | "OCCUPIED" {
  return occupancy === "VACANT" ? "AVAILABLE" : "OCCUPIED";
}

/** Derived cache value for Ownership.occupancyType. */
export function ownershipOccupancyCache(
  occupancy: Occupancy,
): "RENTAL" | "OWNER_OCCUPIED" | "VACANT" {
  if (occupancy === "RENTED") return "RENTAL";
  return occupancy;
}

/**
 * Parse an occupancy filter from a query string. Accepts the domain words and
 * the legacy values clients still send (AVAILABLE, RENTAL). Anything else —
 * including the retired MAINTENANCE — is no filter.
 */
export function toOccupancy(
  value: string | null | undefined,
): OccupancyFilter | null {
  switch (String(value ?? "").trim().toUpperCase()) {
    case "RENTED":
    case "RENTAL":
      return "RENTED";
    case "OWNER_OCCUPIED":
      return "OWNER_OCCUPIED";
    case "VACANT":
    case "AVAILABLE":
      return "VACANT";
    case "OCCUPIED":
      return "OCCUPIED";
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
    case "RENTED":
      return {
        leases: { some: { ...ACTIVE_LEASE_WHERE, occupantType: "TENANT" as const } },
      };
    case "OWNER_OCCUPIED":
      return {
        leases: { some: { ...ACTIVE_LEASE_WHERE, occupantType: "OWNER" as const } },
      };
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

export function occupancyLabel(occupancy: Occupancy): string {
  switch (occupancy) {
    case "RENTED":
      return "Rented";
    case "OWNER_OCCUPIED":
      return "Owner-occupied";
    case "VACANT":
      return "Vacant";
  }
}

/**
 * Who occupies the Unit under a Lease being created or edited. The Lease
 * decides Occupancy, so this looks only at what was asked for — never at the
 * Ownership's cached occupancyType. `occupancyType: OWNER_OCCUPIED` is the
 * older way clients asked for an owner-occupier Lease.
 */
export function resolveLeaseOccupant(input: {
  occupantType?: "TENANT" | "OWNER" | null;
  occupancyType?: string | null;
  current?: "TENANT" | "OWNER" | null;
}): "TENANT" | "OWNER" {
  if (input.occupantType === "OWNER" || input.occupantType === "TENANT") {
    return input.occupantType;
  }
  if (input.occupancyType === "OWNER_OCCUPIED") return "OWNER";
  if (input.occupancyType === "RENTAL") return "TENANT";
  return input.current ?? "TENANT";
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
  occupancy: Occupancy;
  status: "AVAILABLE" | "OCCUPIED";
} {
  const occupancy = occupancyFromLeases(unit.leases);
  return { ...unit, occupancy, status: unitStatusCache(occupancy) };
}
