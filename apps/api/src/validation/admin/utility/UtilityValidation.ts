import { z } from "zod";

export const utilityTypeSchema = z.enum(["ELECTRICITY", "WATER", "WASTE"]);

/** Rates set from the admin (selling) and, for in-house providers, the buying side. */
const utilityRateFields = {
  /** Selling rate per unit (metered): what Tenants pay. */
  ratePerUnit: z.coerce.number().min(0).optional().nullable(),
  /** WASTE selling rate: flat fee per Unit per period. */
  fixedAmount: z.coerce.number().min(0).optional().nullable(),
  /** In-house only: buying rate (per unit; per Building per period for waste). */
  buyingRate: z.coerce.number().min(0, "Buying rate cannot be negative").optional().nullable(),
  /** In-house only: the Supplier it is bought from. */
  supplierId: z.string().min(1).optional().nullable(),
};

export const utilityCompanyInitialUserSchema = z.object({
  name: z.string().min(1, "Name is required").max(255),
  email: z.string().email("Invalid email").max(255),
  password: z.string().min(8, "Password must be at least 8 characters"),
  phone: z.string().min(7).max(50).optional().or(z.literal("")),
  loginEnabled: z.boolean().optional(),
});

export const utilityCompanyCreateSchema = z
  .object({
    name: z.string().min(1, "Name is required").max(255),
    type: utilityTypeSchema,
    email: z.string().email("Invalid email").max(255).optional().or(z.literal("")),
    phone: z.string().min(7).max(50).optional().or(z.literal("")),
    address: z.string().max(500).optional(),
    contactPerson: z.string().max(255).optional(),
    assignedBuildingIds: z.array(z.string().min(1)).optional(),
    isOwnCompanyUtility: z.boolean().optional(),
    ...utilityRateFields,
    /** Create a brand-new UTILITY_ADMIN for this company. */
    initialUser: utilityCompanyInitialUserSchema.optional(),
    /**
     * Assign an existing UTILITY_ADMIN (same parent company) to this utility.
     * Enables one login managing electricity / water / waste.
     */
    assignExistingUserId: z.string().min(1).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.initialUser && data.assignExistingUserId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Provide either a new user or an existing user to assign, not both",
        path: ["assignExistingUserId"],
      });
    }
    if (!data.initialUser) return;
    if (!data.initialUser.password || data.initialUser.password.length < 8) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Password must be at least 8 characters",
        path: ["initialUser", "password"],
      });
    }
  });

export const utilityCompanyUpdateSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  type: utilityTypeSchema.optional(),
  email: z.string().email().max(255).optional().nullable(),
  phone: z.string().min(7).max(50).optional().nullable(),
  address: z.string().max(500).optional().nullable(),
  contactPerson: z.string().max(255).optional().nullable(),
  assignedBuildingIds: z.array(z.string().min(1)).optional(),
  isActive: z.boolean().optional(),
  isOwnCompanyUtility: z.boolean().optional(),
  ...utilityRateFields,
});

export const utilityCompanyListQuerySchema = z.object({
  type: utilityTypeSchema.optional(),
  search: z.string().optional(),
});

export const utilityUserCreateSchema = z
  .object({
    name: z.string().min(1, "Name is required").max(255).optional(),
    email: z.string().email("Invalid email").max(255).optional(),
    password: z.string().min(8, "Password must be at least 8 characters").optional(),
    phone: z.string().min(7).max(50).optional().or(z.literal("")),
    loginEnabled: z.boolean().optional(),
    /** Assign an existing UTILITY_ADMIN instead of creating a new account. */
    assignExistingUserId: z.string().min(1).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.assignExistingUserId) return;
    if (!data.name?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Name is required",
        path: ["name"],
      });
    }
    if (!data.email?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Email is required",
        path: ["email"],
      });
    }
    if (!data.password || data.password.length < 8) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Password must be at least 8 characters",
        path: ["password"],
      });
    }
  });

export const utilityUserUpdateSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  email: z.string().email().max(255).optional(),
  password: z.string().min(8).optional(),
  phone: z.string().max(50).optional().nullable(),
  loginEnabled: z.boolean().optional(),
  isActive: z.boolean().optional(),
});
