import { z } from "zod";

const optionalTrimmed = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (v === null || v === undefined) return undefined;
    const s = String(v).trim();
    return s === "" ? undefined : s;
  });

const optionalNonNegInt = z.coerce.number().int().min(0).optional().nullable();
const optionalPositiveFloat = z.coerce.number().positive().optional().nullable();

/** Money rate: >= 0; empty string / null clears it (null). */
export const optionalNonNegRate = z.preprocess(
  (v) => (v === "" || v === null ? null : v),
  z.coerce.number().min(0, "Must be 0 or more").nullable().optional(),
);

export const unitTypeListQuerySchema = z.object({
  search: optionalTrimmed,
  isActive: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === "true")),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const unitTypeCreateSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  rooms: optionalNonNegInt,
  bathrooms: optionalNonNegInt,
  laundryRooms: optionalNonNegInt,
  kitchens: optionalNonNegInt,
  unitSizeSm: optionalPositiveFloat,
  serviceChargeRate: optionalNonNegRate,
  isActive: z.boolean().optional(),
});

export const unitTypeBulkCreateSchema = z.object({
  items: z
    .array(unitTypeCreateSchema)
    .min(1, "Add at least one unit type")
    .max(50, "You can create at most 50 unit types at once"),
});

export const unitTypeUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    rooms: optionalNonNegInt,
    bathrooms: optionalNonNegInt,
    laundryRooms: optionalNonNegInt,
    kitchens: optionalNonNegInt,
    unitSizeSm: optionalPositiveFloat,
    serviceChargeRate: optionalNonNegRate,
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required",
  });

export const bulkAssignUnitTypeSchema = z.object({
  unitIds: z
    .array(z.string().trim().min(1))
    .min(1, "Select at least one unit")
    .max(500),
  unitTypeId: z.string().trim().min(1, "Unit type is required"),
});
