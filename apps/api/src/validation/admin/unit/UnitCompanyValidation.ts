import { z } from "zod";
import { occupancyQueryParam } from "@/validation/admin/building/BuildingValidation";

const optionalTrimmed = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (v === null || v === undefined) return undefined;
    const s = String(v).trim();
    return s === "" ? undefined : s;
  });

/** Company-wide unit list (optional filter by building) */
export const companyUnitListQuerySchema = z.object({
  search: optionalTrimmed,
  buildingId: z.string().trim().optional(),
  floorNumber: z.coerce.number().int().min(1).optional(),
  /** Occupancy filter (legacy name); see occupancyQueryParam. */
  status: occupancyQueryParam,
  occupancy: occupancyQueryParam,
  unitType: optionalTrimmed,
  unitTypeId: z.string().trim().optional(),
  /** When true: only vacant units (no ACTIVE lease) — eligible for a new lease. */
  forLeaseAssignment: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  /**
   * When used with forLeaseAssignment, also include this unit
   * (e.g. the lease’s current apartment so it remains selectable).
   */
  includeUnitId: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
