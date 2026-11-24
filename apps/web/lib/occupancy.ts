/**
 * Occupancy of a Unit — rented, owner-occupied, or vacant — is always derived
 * on the server from the Unit's active Lease and never set by hand.
 * `unit.status` (AVAILABLE / OCCUPIED) is only a legacy mirror of it.
 */
export type Occupancy = "RENTED" | "OWNER_OCCUPIED" | "VACANT";

export const OCCUPANCY_LABELS: Record<Occupancy, string> = {
  RENTED: "Rented",
  OWNER_OCCUPIED: "Owner-occupied",
  VACANT: "Vacant",
};

export const OCCUPANCY_BADGE_CLASSES: Record<Occupancy, string> = {
  RENTED: "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-600/15",
  OWNER_OCCUPIED: "bg-violet-100 text-violet-800 ring-1 ring-violet-600/15",
  VACANT: "bg-slate-100 text-slate-700 ring-1 ring-slate-500/15",
};

/**
 * Occupancy of a unit row from the API. Prefers the server-derived
 * `occupancy`; falls back to the legacy `status` (OCCUPIED is shown as rented,
 * anything else — including the retired MAINTENANCE — as vacant).
 */
export function unitOccupancy(unit: {
  occupancy?: Occupancy | null;
  status?: string | null;
}): Occupancy {
  if (unit.occupancy) return unit.occupancy;
  return unit.status === "OCCUPIED" ? "RENTED" : "VACANT";
}

export function isOccupied(occupancy: Occupancy): boolean {
  return occupancy !== "VACANT";
}

/** Legacy OccupancyType values (Ownership) → Occupancy. */
export function occupancyFromOccupancyType(
  value: "OWNER_OCCUPIED" | "RENTAL" | "VACANT" | string | null | undefined,
): Occupancy {
  if (value === "OWNER_OCCUPIED") return "OWNER_OCCUPIED";
  if (value === "RENTAL") return "RENTED";
  return "VACANT";
}
