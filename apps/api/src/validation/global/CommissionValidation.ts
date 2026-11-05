import { z } from "zod";

export const commissionRateSchema = z.object({
  companyId: z.string().min(1, "Company ID is required"),
  companyType: z.enum(["AIRLINE", "AGENCY"]),
  rateType: z.enum(["PERCENTAGE", "FIXED"]),
  rate: z.number().positive("Rate must be positive"),
  minAmount: z.number().optional(),
  maxAmount: z.number().optional(),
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
