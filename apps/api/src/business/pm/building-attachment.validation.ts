import { z } from "zod";
import { buildingOwnerFields } from "@/business/core/building-owner.validation";
import { RECORD_ID_PATTERN } from "@/utils/record-id";

/**
 * Request bodies of Property Management's building attachment API (Brief 16 item 4;
 * BRIEF-16-contracts.md section 3.3), in the zod pattern of src/business/sales/sales.validation.ts.
 *
 * Every date is a calendar day, "YYYY-MM-DD" (contract section 3), read as the UTC midnight of that
 * day; the service stores it through core's `toUtcDayKey`. A timestamp is refused rather than cut.
 */

/**
 * What an id looks like, for the database this process was built for (utils/record-id.ts). On MongoDB
 * this is exactly the `/^[a-f0-9]{24}$/i` it replaces; on PostgreSQL it is the cuid() shape, so a real
 * Building's id is no longer answered "Building not found" - M2 lane m2-maintenance-suppliers (ticket 51)
 * found GET /admin/pm/buildings/:buildingId/attachments answering 200 on MongoDB and 404 on PostgreSQL
 * for every Building (the m2-tenancy-people precedent on /admin/persons/:personId).
 */
export const OBJECT_ID = RECORD_ID_PATTERN;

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

/**
 * POST /pm/buildings/:buildingId/attachment
 *
 * The owner fields are core's, typed once for all three doors (building-owner.validation.ts): either
 * the Person the form chose, or `companyOwnsIt: true`. Which of the two is required, and that both at
 * once is refused, is the RULE's (`resolveBuildingOwner`, called by the handler before it opens the
 * transaction, and `attachPmBuilding` again inside it) - so the sentence a user reads names the owner
 * rather than two field names.
 */
export const pmBuildingAttachSchema = z.object({
  effectiveFrom: day("The start date"),
  unitIds: z.array(unitId).min(1, "Choose at least one unit to bring into Property Management"),
  ...buildingOwnerFields,
});

/**
 * POST /pm/buildings/:buildingId/attachment/owner (the owner's ruling of 18 November 2026, 21:10
 * point 5): change who owns the building, from a day. The period on record closes on that day and a
 * new one opens on it, so last March still answers. Dated for Property Management only (section 10.4).
 */
export const pmBuildingOwnerSchema = z.object({
  effectiveFrom: day("The day the new owner takes it"),
  ...buildingOwnerFields,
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
