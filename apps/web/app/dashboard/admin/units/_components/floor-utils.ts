import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import type { UnitRow } from "./types";
import { unitOccupancy, type Occupancy } from "@/lib/occupancy";

export interface FloorRow {
  id: string;
  building: UnitRow["building"];
  floorNumber: number;
  unitCount: number;
  /** Vacant units (no active Lease). */
  availableCount: number;
  /** Rented + owner-occupied units. */
  occupiedCount: number;
  ownerOccupiedCount: number;
}

function floorKey(buildingId: string, floorNumber: number): string {
  return `${buildingId}:${floorNumber}`;
}

export function groupUnitsByFloor(units: UnitRow[]): FloorRow[] {
  const map = new Map<
    string,
    {
      building: UnitRow["building"];
      floorNumber: number;
      counts: Record<Occupancy, number>;
    }
  >();

  for (const unit of units) {
    const key = floorKey(unit.building?.id ?? "", unit.floorNumber);
    let entry = map.get(key);
    if (!entry) {
      entry = {
        building: unit.building,
        floorNumber: unit.floorNumber,
        counts: { RENTED: 0, OWNER_OCCUPIED: 0, VACANT: 0 },
      };
      map.set(key, entry);
    }
    entry.counts[unitOccupancy(unit)] += 1;
  }

  return Array.from(map.values())
    .map((entry) => ({
      id: floorKey(entry.building?.id ?? "", entry.floorNumber),
      building: entry.building,
      floorNumber: entry.floorNumber,
      unitCount:
        entry.counts.RENTED +
        entry.counts.OWNER_OCCUPIED +
        entry.counts.VACANT,
      availableCount: entry.counts.VACANT,
      occupiedCount: entry.counts.RENTED + entry.counts.OWNER_OCCUPIED,
      ownerOccupiedCount: entry.counts.OWNER_OCCUPIED,
    }))
    .sort((a, b) => {
      const buildingCmp = (a.building?.name ?? "").localeCompare(b.building?.name ?? "");
      if (buildingCmp !== 0) return buildingCmp;
      return a.floorNumber - b.floorNumber;
    });
}

export function floorLabel(floorNumber: number): string {
  return `Floor ${floorNumber}`;
}

/** Searchable text for floor rows (building name, number, and display label). */
export function floorSearchText(row: FloorRow): string {
  const label = floorLabel(row.floorNumber);
  return `${row.building?.name ?? ""} ${row.floorNumber} ${label}`;
}

/** Column filter for the admin floors list search input. */
export function matchesFloorSearch(row: FloorRow, filterValue: unknown): boolean {
  const query = String(filterValue ?? "").trim().toLowerCase();
  if (!query) return true;

  if (row.building?.name.toLowerCase().includes(query)) return true;

  const floorLabelMatch = query.match(/^floor\s*(\d+)?$/);
  if (floorLabelMatch) {
    const digits = floorLabelMatch[1];
    if (digits !== undefined) {
      return row.floorNumber === parseInt(digits, 10);
    }
    return true;
  }

  if (/^\d+$/.test(query)) {
    return row.floorNumber === parseInt(query, 10);
  }

  return floorSearchText(row).toLowerCase().includes(query);
}

export function floorDetailPath(
  buildingId: string,
  floorNumber: number,
  basePath = "/dashboard/admin",
): string {
  return `${basePath}/units/floor/${buildingId}/${floorNumber}`;
}

export async function fetchAllUnits(): Promise<UnitRow[]> {
  const all: UnitRow[] = [];
  const limit = 100;
  let page = 1;

  while (true) {
    const params = new URLSearchParams({
      page: String(page),
      limit: String(limit),
    });
    const response = await apiFetch<UnitRow[]>(
      `/api/v1/admin/units?${params}`,
    );
    if (!response.success) {
      throw new Error(formatApiError(response.error) || "Failed to fetch units");
    }
    const batch = response.data ?? [];
    all.push(...batch);
    if (batch.length < limit) break;
    page += 1;
  }

  return all;
}
