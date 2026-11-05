import { z } from "zod";

const optionalTrimmed = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (v === null || v === undefined) return undefined;
    const s = String(v).trim();
    return s === "" ? undefined : s;
  });

export const tenantListQuerySchema = z.object({
  search: optionalTrimmed,
  buildingId: z.string().trim().optional(),
  unitId: z.string().trim().optional(),
  leaseStatus: z.enum(["active", "ended", "no_lease"]).optional(),
  isActive: z
    .union([z.string(), z.boolean()])
    .optional()
    .transform((v) => {
      if (v === undefined) return undefined;
      if (typeof v === "boolean") return v;
      if (v === "true") return true;
      if (v === "false") return false;
      return undefined;
    }),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});

export const tenantCreateSchema = z.object({
  userId: optionalTrimmed,
  displayName: optionalTrimmed,
  title: optionalTrimmed,
  gender: optionalTrimmed,
  contactEmail: optionalTrimmed,
  contactPhone: optionalTrimmed,
  idType: optionalTrimmed,
  photoUrl: optionalTrimmed,
  emergencyContactName: optionalTrimmed,
  emergencyContactPhone: optionalTrimmed,
  reference2Name: optionalTrimmed,
  reference2Phone: optionalTrimmed,
  occupation: optionalTrimmed,
  employer: optionalTrimmed,
  nationalId: optionalTrimmed,
  passportNumber: optionalTrimmed,
  nationality: optionalTrimmed,
  dateOfBirth: z.coerce.date().optional().nullable(),
  notes: optionalTrimmed,
});

export const tenantUpdateSchema = z
  .object({
    userId: optionalTrimmed,
    displayName: optionalTrimmed,
    title: optionalTrimmed,
    gender: optionalTrimmed,
    contactEmail: optionalTrimmed,
    contactPhone: optionalTrimmed,
    idType: optionalTrimmed,
    photoUrl: optionalTrimmed,
    emergencyContactName: optionalTrimmed,
    emergencyContactPhone: optionalTrimmed,
    reference2Name: optionalTrimmed,
    reference2Phone: optionalTrimmed,
    occupation: optionalTrimmed,
    employer: optionalTrimmed,
    nationalId: optionalTrimmed,
    passportNumber: optionalTrimmed,
    nationality: optionalTrimmed,
    dateOfBirth: z.coerce.date().optional().nullable(),
    notes: optionalTrimmed,
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required",
  });

export const tenantBulkImportSchema = z.object({
  tenants: z.array(tenantCreateSchema).min(1).max(200),
});

export const tenantCreateUserSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  email: z.string().trim().email("Valid email is required"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  phone: optionalTrimmed,
});
