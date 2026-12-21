import { z } from "zod";

const optionalTrimmed = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (v === null || v === undefined) return undefined;
    const s = String(v).trim();
    return s === "" ? undefined : s;
  });

export const ownerListQuerySchema = z.object({
  search: optionalTrimmed,
  buildingId: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const ownerCreateSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  // A login's address is stored as sign-in looks it up: lower case, no outer spaces.
  email: z.string().trim().email("Valid email is required").toLowerCase(),
  password: z.string().min(8, "Password must be at least 8 characters"),
  phone: optionalTrimmed,
});

export const ownerUpdateSchema = z
  .object({
    name: z.string().trim().min(1).optional(),
    phone: optionalTrimmed,
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required",
  });

/** Create property owner on a unit and first ownership in one transaction. */
export const ownerBootstrapSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  // A login's address is stored as sign-in looks it up: lower case, no outer spaces.
  email: z.string().trim().email("Valid email is required").toLowerCase(),
  password: z.string().min(8, "Password must be at least 8 characters"),
  phone: optionalTrimmed,
  startDate: z.coerce.date(),
  endDate: z.coerce.date().optional().nullable(),
  isActive: z.boolean().optional(),
});
