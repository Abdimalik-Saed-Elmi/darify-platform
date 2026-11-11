import { z } from "zod";
import { DEFAULT_COMPANY_TIMEZONE, isKnownTimeZone } from "@/utils/business-timezone";

export const companySchema = z.object({
  businessType: z.enum([
    "REAL_ESTATE",
    "PROPERTY_MANAGEMENT",
    "DEVELOPER",
  ]),
  name: z.string().min(1, "Company name is required"),
  code: z.string().min(2).max(20).optional(),
  email: z
    .string()
    .min(1, { message: "Email is required." })
    .email("This is not a valid email.")
    .max(255),
  phone: z.string().min(7, "Phone must be at least 7 characters").max(255),
  manager: z.string().optional(), // Optional - not stored in company model
  country: z.string().min(1, "Country is required"),
  city: z.string().min(1, "City is required"),
  address: z.string().optional(),
  logo: z.string().url("Logo must be a valid URL").optional(),
  maxBuildings: z.coerce
    .number()
    .int()
    .positive("Max buildings must be a positive integer")
    .optional(),
  domain: z.string().optional(),
  taxNumber: z.string().optional(),
  registrationNumber: z.string().optional(),
  currency: z.string().min(1, "Currency is required"),
  // Brief 15 A (R10-G2, R10-R8(a), R10-R10(a)): one of the time zone list, exact case; registration
  // defaults to Africa/Mogadishu. A change after the first posting is refused by the service guard.
  timezone: z
    .string()
    .trim()
    .default(DEFAULT_COMPANY_TIMEZONE)
    .refine(isKnownTimeZone, { message: `Choose a time zone from the list, for example ${DEFAULT_COMPANY_TIMEZONE}` }),
  settings: z.any().optional(), // JSON settings for company-specific configurations (maps to 'setting' in schema)
  isActive: z.boolean().default(true),
  primaryColor: z.string().regex(/^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/, "Invalid color hex").optional(),
  secondaryColor: z.string().regex(/^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/, "Invalid color hex").optional(),
  superAdminName: z.string().min(1, "Super admin name is required"),
  superAdminEmail: z
    .string()
    .min(1, { message: "Super admin email is required." })
    .email("Invalid email format.")
    .max(255),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

export const companyUpdateSchema = z.object({
  id: z.string().min(1, "company ID is required"),
});
