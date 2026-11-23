import { z } from "zod";

/**
 * `occupancyType` IN A REQUEST BODY, and it lives HERE because the column lives here: it is on
 * core's `Ownership`. It used to be imported from `validation/admin/owner/OwnerFinanceValidation`,
 * which is **pm** - and core may not read pm (ADR-020 runs the other way). The architecture gate
 * caught it: "New cross-area code dependency: OwnershipValidation.ts (core) imports
 * OwnerFinanceValidation.ts (pm). core may not read pm." pm imports it from here instead, which is
 * allowed and is also the right direction for a core column.
 *
 * ACCEPTED AND IGNORED, every value, OWNER_OCCUPIED included. Occupancy is derived from the Unit's
 * active Lease, so this field has never been acted on here for ANY value - long before the ruling
 * withdrew one of them. It is accepted so older clients keep working: the live web app still sends
 * it, and on the bulk path refusing it would fail an assignment batch of up to 500 Units that
 * succeeded yesterday. The by-name refusal belongs in `validation/admin/lease/LeaseValidation.ts`
 * alone, where the word used to CHOOSE A BEHAVIOUR. It comes out of these bodies with the web
 * cutover.
 */
export const occupancyTypeSchema = z.enum(["OWNER_OCCUPIED", "RENTAL", "VACANT"]);

export const ownershipCreateSchema = z.object({
  ownerId: z.string().trim().min(1, "Owner is required"),
  startDate: z.coerce.date(),
  endDate: z.coerce.date().optional().nullable(),
  isActive: z.boolean().optional(),
  /** Ignored for every value; see occupancyTypeSchema above. */
  occupancyType: occupancyTypeSchema.optional(),
});

export const ownershipUpdateSchema = z
  .object({
    startDate: z.coerce.date().optional(),
    endDate: z.coerce.date().optional().nullable(),
    isActive: z.boolean().optional(),
    /** Ignored for every value; see occupancyTypeSchema above. */
    occupancyType: occupancyTypeSchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required",
  });
