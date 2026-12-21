import { z } from "zod";
import { DEFAULT_COMPANY_TIMEZONE, isSupportedCompanyTimeZone } from "@/utils/business-timezone";
import { colourField } from "@/areas/platform/company-colours";
import { passwordSchema } from "@/lib/password-rules";

// Brief 15 A (R10-G2, R10-R8(a), R10-R10(a)): one of the time zone list, exact case, and not west of
// UTC (ledger review F3). A change after the first posting is refused by the service guard.
const timeZoneField = z
  .string()
  .trim()
  .refine(isSupportedCompanyTimeZone, {
    message: `Choose a time zone from the list (at or east of UTC), for example ${DEFAULT_COMPANY_TIMEZONE}`,
  });

export const companySchema = z.object({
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
  // No default here: under zod 4 `.partial()` still applies a default, and the platform update parses
  // with `companySchema.partial()`, so an update that omits the zone would reset it (ledger review F1).
  // Registration's default lives on companyCreateSchema below.
  timezone: timeZoneField.optional(),
  settings: z.any().optional(), // JSON settings for company-specific configurations (maps to 'setting' in schema)
  isActive: z.boolean().default(true),
  // THE SAME DOOR AS THE COMPANY'S OWN SETTING (the owner, 19 November 2026, 06:30, section 4: "one
  // validator; a colour that enters anywhere passes the same door"). These two had their own regex,
  // which took three digits and never lower-cased, and a sentence of their own - so
  // platform staff could register a client with #fff, the dashboard could not paint it, and the
  // client's settings screen told THEM their colours were not written as a colour. Six digits, stored
  // lower-cased, and measured for contrast: see src/areas/platform/company-colours.ts.
  primaryColor: colourField("primary").optional(),
  secondaryColor: colourField("secondary").optional(),
  superAdminName: z.string().min(1, "Super admin name is required"),
  superAdminEmail: z
    .string()
    .min(1, { message: "Super admin email is required." })
    .email("Invalid email format.")
    .max(255)
    // It is a login: stored as sign-in looks it up.
    .toLowerCase(),
  password: passwordSchema,
});

/** Registration: the zone defaults to Africa/Mogadishu (R10-R8(a)). Used by createCompany only. */
export const companyCreateSchema = companySchema.extend({
  timezone: timeZoneField.default(DEFAULT_COMPANY_TIMEZONE),
});

export const companyUpdateSchema = z.object({
  id: z.string().min(1, "company ID is required"),
});
