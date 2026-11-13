import { z } from "zod";

/**
 * Request bodies of Property Management's building attachment API (Brief 16 item 4;
 * BRIEF-16-contracts.md section 3.3), in the zod pattern of src/areas/sales/sales.validation.ts.
 *
 * Every date is a calendar day, "YYYY-MM-DD" (contract section 3), read as the UTC midnight of that
 * day; the service stores it through core's `toUtcDayKey`. A timestamp is refused rather than cut.
 */

export const OBJECT_ID = /^[a-f0-9]{24}$/i;

const unitId = z.string().trim().regex(OBJECT_ID, "Each unit must be a valid id");

const day = (label: string) =>
  z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, `${label} must be a date, as YYYY-MM-DD`)
    // A day that does not exist (2026-02-31) is refused, not rolled into March.
    .refine((s) => {
      const d = new Date(`${s}T00:00:00.000Z`);
      return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
    }, `${label} must be a real date, as YYYY-MM-DD`)
    .transform((s) => new Date(`${s}T00:00:00.000Z`));

/** POST /pm/buildings/:buildingId/attachment */
export const pmBuildingAttachSchema = z.object({
  effectiveFrom: day("The start date"),
  unitIds: z.array(unitId).min(1, "Choose at least one unit to bring into Property Management"),
});

/** POST /pm/buildings/:buildingId/attachment/units */
export const pmBuildingUnitsSchema = z
  .object({
    effectiveFrom: day("The date of the change"),
    attach: z.array(unitId).optional(),
    detach: z.array(unitId).optional(),
  })
  .refine((b) => (b.attach?.length ?? 0) + (b.detach?.length ?? 0) > 0, { message: "Name at least one unit to add or to take out", path: ["attach"] })
  .refine((b) => !(b.attach ?? []).some((id) => (b.detach ?? []).includes(id)), { message: "A unit cannot be added and taken out in the same change", path: ["detach"] });

/** POST /pm/buildings/:buildingId/attachment/end */
export const pmBuildingEndSchema = z.object({ effectiveTo: day("The end date") });

/** The longest reason kept with a start-date correction (Brief 19). */
export const PM_START_CHANGE_REASON_MAX = 500;

/**
 * POST /pm/buildings/:buildingId/attachment/start (Brief 19): the new start of the open period, and
 * why. The date is named as on the other routes of the group. The reason is trimmed and may not be
 * empty: it is kept with the correction for ever.
 */
export const pmBuildingStartSchema = z.object({
  effectiveFrom: day("The new start date"),
  reason: z
    .string({ error: "Give the reason for changing the start date" })
    .trim()
    .min(1, "Give the reason for changing the start date")
    .max(PM_START_CHANGE_REASON_MAX, `The reason must be ${PM_START_CHANGE_REASON_MAX} characters or fewer`),
});
