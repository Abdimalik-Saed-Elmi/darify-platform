import { z } from "zod";
import { strictMoneyAround } from "@/validation/admin/unit-type/UnitTypeValidation";

export const waafiPayInvoiceSchema = z.object({
  phone: z
    .string()
    .min(7, "Phone number is required")
    .max(20, "Phone number is too long"),
  /** A part payment the payer typed: in cents, or refused 400 (strictMoneyAround). Omitted = the whole balance. */
  amount: strictMoneyAround(z.coerce.number().positive().optional()),
});

/**
 * Settle with WaafiPay (round 2): what an administrator found in WaafiPay's portal. Where money moved, WaafiPay's own
 * transaction number; always a reason.
 */
export const waafiPaySettleSchema = z
  .object({
    outcome: z.enum(["TAKEN", "NOT_TAKEN", "RETURNED", "NOT_RETURNED"]),
    waafiTransactionId: z.string().trim().min(1).max(100).optional(),
    reason: z.string().trim().min(3, "Give the reason").max(500),
  })
  .refine((v) => !["TAKEN", "RETURNED"].includes(v.outcome) || !!v.waafiTransactionId, {
    message: "WaafiPay's transaction number is needed where money moved",
    path: ["waafiTransactionId"],
  });
