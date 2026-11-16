import { z } from "zod";

export const commissionRateSchema = z.object({
  companyId: z.string().min(1, "Company ID is required"),
  companyType: z.enum(["AIRLINE", "AGENCY"]),
  rateType: z.enum(["PERCENTAGE", "FIXED"]),
  rate: z.number().positive("Rate must be positive"),
  // `rate` above carries `.positive()` and these two carried nothing - the same asymmetry that hid
  // the `extra_buildings` defect, where `amount` and `percent` were bounded and `buildings` was not.
  // A commission band cannot be negative. His ruling of 17 November 2026, 01:20.
  minAmount: z.number().min(0, "A minimum amount cannot be negative").optional(),
  maxAmount: z.number().min(0, "A maximum amount cannot be negative").optional(),
  isActive: z.boolean().default(true),
  description: z.string().optional(),
});

export const commissionPayoutSchema = z.object({
  companyId: z.string().min(1, "Company ID is required"),
  amount: z.number().positive("Amount must be positive"),
  period: z.string().min(1, "Period is required"),
  description: z.string().optional(),
});

export const commissionUpdateSchema = z.object({
  id: z.string().min(1, "Commission ID is required"),
});
