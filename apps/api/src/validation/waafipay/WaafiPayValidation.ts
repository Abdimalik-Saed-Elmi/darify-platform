import { z } from "zod";

export const waafiPayInvoiceSchema = z.object({
  phone: z
    .string()
    .min(7, "Phone number is required")
    .max(20, "Phone number is too long"),
  amount: z.coerce.number().positive().optional(),
});
