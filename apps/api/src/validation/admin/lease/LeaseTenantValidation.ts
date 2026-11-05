import { z } from "zod";
import { LeaseTenantRole } from "@prisma/client";

const optionalTrimmed = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (v === null || v === undefined) return undefined;
    const s = String(v).trim();
    return s === "" ? undefined : s;
  });

export const leaseTenantCreateSchema = z.object({
  tenantId: z.string().trim().min(1, "Tenant ID is required"),
  role: z.nativeEnum(LeaseTenantRole).optional(),
  startDate: z.coerce.date().optional().nullable(),
  endDate: z.coerce.date().optional().nullable(),
});

export const leaseTenantUpdateSchema = z
  .object({
    role: z.nativeEnum(LeaseTenantRole).optional(),
    startDate: z.coerce.date().optional().nullable(),
    endDate: z.coerce.date().optional().nullable(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required",
  });
