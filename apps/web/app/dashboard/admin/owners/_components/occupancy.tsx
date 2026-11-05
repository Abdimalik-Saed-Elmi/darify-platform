import { StatusPill } from "@/components/ui/data-table-cells";
import { useEffect } from "react";

/**
 * Occupancy of an owned Unit, as the API's `occupancyType` (RENTAL = rented).
 * It is always derived on the server from the Unit's active Lease — tenant
 * Lease → rented, owner-occupier Lease → owner-occupied, none → vacant — and
 * is never chosen by hand.
 */
export type OccupancyType = "OWNER_OCCUPIED" | "RENTAL" | "VACANT";

export const OCCUPANCY_LABELS: Record<OccupancyType, string> = {
  OWNER_OCCUPIED: "Owner-occupied",
  RENTAL: "Rented",
  VACANT: "Vacant",
};

export const OCCUPANCY_TONES: Record<OccupancyType, string> = {
  OWNER_OCCUPIED: "bg-teal-100 text-teal-800 ring-1 ring-teal-600/15",
  RENTAL: "bg-slate-100 text-slate-700 ring-1 ring-slate-400/20",
  VACANT: "bg-amber-100 text-amber-800 ring-1 ring-amber-600/15",
};

/** Legacy unit status mirror (AVAILABLE = vacant). */
export const UNIT_STATUS_LABELS: Record<string, string> = {
  OCCUPIED: "Occupied",
  AVAILABLE: "Vacant",
};

export const UNIT_STATUS_TONES: Record<string, string> = {
  OCCUPIED: "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-600/15",
  AVAILABLE: "bg-slate-100 text-slate-600 ring-1 ring-slate-400/15",
};

/**
 * Occupancy from the Unit's active Lease occupant — never chosen by hand.
 * When the occupant is not known here (`activeLeaseOccupantType` undefined),
 * `requested` is taken as the server-derived value, else the legacy
 * `unitStatus` mirror is used (OCCUPIED shown as rented).
 */
export function inferOccupancyType(input: {
  unitStatus?: string | null;
  activeLeaseOccupantType?: string | null;
  requested?: OccupancyType | null;
}): OccupancyType {
  if (input.activeLeaseOccupantType !== undefined) {
    const occupant = input.activeLeaseOccupantType;
    if (occupant === "OWNER") return "OWNER_OCCUPIED";
    if (occupant === "TENANT") return "RENTAL";
    return "VACANT";
  }
  if (input.requested) return input.requested;
  return input.unitStatus === "OCCUPIED" ? "RENTAL" : "VACANT";
}

export function occupancyHint(occupantType?: string | null): string {
  if (occupantType === "OWNER") {
    return "The owner lives here under an owner-occupier lease.";
  }
  if (occupantType === "TENANT") {
    return "A tenant lease is active on this unit.";
  }
  return "No active lease. Create a lease to rent the unit or for the owner to move in.";
}

export function OccupancyStatusPair({
  occupancyType,
  unitStatus,
}: {
  occupancyType?: OccupancyType | null;
  unitStatus?: string | null;
}) {
  const occupancy =
    occupancyType ??
    (unitStatus === "OCCUPIED" ? "RENTAL" : unitStatus ? "VACANT" : null);
  if (!occupancy) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <div className="flex items-center gap-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          Occupancy
        </span>
        <StatusPill
          label={OCCUPANCY_LABELS[occupancy]}
          tone={OCCUPANCY_TONES[occupancy]}
        />
      </div>
    </div>
  );
}

/**
 * Read-only Occupancy display (kept under its old name). Occupancy follows the
 * active Lease, so it is shown, not chosen; `onValueChange` is called with the
 * derived value so forms stay in sync.
 */
export function OccupancyTypeSelect({
  value,
  onValueChange,
  occupantType,
}: {
  value: OccupancyType;
  onValueChange: (v: OccupancyType) => void;
  unitStatus?: string | null;
  occupantType?: string | null;
}) {
  const derived = inferOccupancyType({
    activeLeaseOccupantType: occupantType,
    requested: value,
  });

  useEffect(() => {
    if (derived !== value) onValueChange(derived);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [derived]);

  return (
    <div className="space-y-1.5">
      <StatusPill
        label={OCCUPANCY_LABELS[derived]}
        tone={OCCUPANCY_TONES[derived]}
      />
      <p className="text-xs text-slate-500">
        {occupantType !== undefined
          ? occupancyHint(occupantType)
          : "Follows the unit's active lease."}
      </p>
    </div>
  );
}
