import { StatusPill } from "@/components/ui/data-table-cells";
import {
  OCCUPANCY_LABELS,
  OCCUPANCY_TONES,
  type OccupancyType,
} from "../../_components/occupancy";
import type { UnitOccupancy } from "./types";

/** API Occupancy (RENTED) → the owners UI's OccupancyType (RENTAL). */
export function toOccupancyType(o: UnitOccupancy): OccupancyType {
  return o === "RENTED" ? "RENTAL" : o;
}

export function OccupancyPill({ occupancy }: { occupancy: UnitOccupancy }) {
  const t = toOccupancyType(occupancy);
  return <StatusPill label={OCCUPANCY_LABELS[t]} tone={OCCUPANCY_TONES[t]} />;
}
