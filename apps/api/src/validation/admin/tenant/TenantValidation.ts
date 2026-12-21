import { z } from "zod";
import { passwordSchema } from "@/lib/password-rules";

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
}).refine(
  (v) =>
    Boolean(v.userId || v.displayName || v.contactPhone || v.contactEmail || v.nationalId || v.passportNumber),
  {
    message:
      "A tenant needs something to identify it: a name, a phone, an email, an ID number, or a user to link to.",
    path: ["displayName"],
  },
);

/*
 * WHY THE REFINE ABOVE (17 November 2026, from the owner's 01:20 ruling on the masked 500s).
 *
 * Every field here is optional, so `POST /tenants` with an EMPTY BODY parsed, the handler proceeded,
 * and the system answered `201 "Tenant created successfully"` for a Tenant with no name, no contact,
 * no ID and no user - a record nobody can identify, act on or find again.
 *
 * It had been invisible because the route also crashed in the test harness, for an unrelated reason
 * (FakePrisma had no `$runCommandRaw`), so the characterisation recorded it as a 500 and the 201 was
 * never seen. Fixing the harness is what revealed it.
 *
 * The bar is deliberately the lowest one that means anything: ONE of six things. A tenant registered
 * with only a phone number still passes, which is how they are taken at a desk. Only the wholly empty
 * record is refused, and it is refused with a sentence that says what would be enough.
 */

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
  password: passwordSchema,
  phone: optionalTrimmed,
});
