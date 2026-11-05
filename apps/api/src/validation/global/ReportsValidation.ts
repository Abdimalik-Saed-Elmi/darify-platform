import { z } from "zod";

export const reportQuerySchema = z.object({
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  companyId: z.string().optional(),
  companyType: z.enum(["AIRLINE", "AGENCY"]).optional(),
  status: z.string().optional(),
  page: z.string().optional().transform(val => val ? parseInt(val) : 1),
  limit: z.string().optional().transform(val => val ? parseInt(val) : 10),
});

export const exportReportSchema = z.object({
  reportType: z.enum(["companies", "financial", "performance", "system"]),
  format: z.enum(["json", "csv"]).default("json"),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});
