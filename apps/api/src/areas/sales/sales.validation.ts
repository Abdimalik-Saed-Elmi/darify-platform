import { z } from "zod";
import { LISTING_STATES } from "@/areas/sales/listing-rules";

/** Request bodies of the sales API (brief 8 F), in the zod pattern of src/validation/**. */

const minor = z.number().int("The asking price must be a whole number of cents").positive("The asking price must be greater than zero").max(Number.MAX_SAFE_INTEGER);

export const inventoryAttachSchema = z.object({ effectiveFrom: z.coerce.date().optional() });
export const inventoryDetachSchema = z.object({ effectiveTo: z.coerce.date().optional() });

export const listingCreateSchema = z.object({
  unitId: z.string().trim().min(1, "Unit is required"),
  askingPriceMinor: minor,
  availableFrom: z.coerce.date().optional().nullable(),
  notes: z.string().trim().max(2000).optional().nullable(),
  state: z.enum(["DRAFT", "LISTED"]).optional(),
});

export const listingUpdateSchema = z
  .object({
    askingPriceMinor: minor.optional(),
    availableFrom: z.coerce.date().optional().nullable(),
    notes: z.string().trim().max(2000).optional().nullable(),
  })
  .strict()
  .refine((d) => Object.keys(d).length > 0, { message: "At least one field is required" });

export const listingStateSchema = z.object({ to: z.enum(["LISTED", "WITHDRAWN"]) });

export const listingListQuerySchema = z.object({
  state: z.enum(LISTING_STATES).optional(),
  open: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  unitId: z.string().trim().min(1).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
