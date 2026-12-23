import { z } from "zod";
import { buildingOwnerFields } from "@/business/core/building-owner.validation";
import { LISTING_STATES } from "@/business/sales/listing-rules";
import { recordIdPattern } from "@/utils/record-id";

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

// ----- brief 16 SA: building-level attachment (contract 3.1) -----
// Dates in these bodies are YYYY-MM-DD, read as that UTC day (core stores the day key). Money is
// integer minor units (ADR-010).

const dayKey = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Dates are written YYYY-MM-DD")
  .refine((s) => new Date(`${s}T00:00:00.000Z`).toISOString().slice(0, 10) === s, "That is not a real date")
  .transform((s) => new Date(`${s}T00:00:00.000Z`));
const nonNegativeMinor = z.number().int("Money is a whole number of cents").min(0, "Money cannot be negative").max(Number.MAX_SAFE_INTEGER);
const words = z.string().trim().max(2000).optional().nullable();
const objectId = z.string().trim().regex(recordIdPattern(/^[0-9a-fA-F]{24}$/), "Not a valid id");

// Ledger review F3: there is NO `currency` here. The currency of a Building's sales period is the
// Company's (ADR-010: one currency per Company), read by the controller on the tick the way a
// Listing's is, and never taken from a request body. The tick's schema strips one that is sent; the
// PATCH's is strict and refuses it.
export const buildingAttachmentFields = {
  sellMode: z.enum(["UNIT_BY_UNIT", "WHOLE"]),
  capacity: z.enum(["PRINCIPAL", "AGENT"]),
  costMinor: nonNegativeMinor.optional().nullable(),
  askingPriceMinor: minor.optional().nullable(),
  offerTerms: words,
  description: words,
  viewingArrangements: words,
};

export const buildingAttachSchema = z.object({
  effectiveFrom: dayKey,
  // The SELLER, core's own field, typed once for all three doors (building-owner.validation.ts):
  // either the Person the form chose or `companyOwnsIt: true`. Which is required, and that both at
  // once is refused, is the rule's (`resolveBuildingOwner`, then the service again).
  ...buildingOwnerFields,
  ...buildingAttachmentFields,
  unitIds: z.array(objectId).min(1, "Name at least one unit, or leave unitIds out for every unit").max(1000).optional(),
});

export const buildingAttachmentUpdateSchema = z
  // The seller may be changed here. It is undated (section 10.4), so the change is an amend in place
  // and the audit row's before-image is its history.
  .object({ ...buildingAttachmentFields, ...buildingOwnerFields })
  .partial()
  .strict()
  .refine((d) => Object.values(d).some((v) => v !== undefined), { message: "At least one field is required" });

export const buildingAttachmentEndSchema = z.object({ effectiveTo: dayKey });
