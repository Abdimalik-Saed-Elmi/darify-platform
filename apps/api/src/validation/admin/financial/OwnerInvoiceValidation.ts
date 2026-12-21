import { z } from "zod";
import { reminderChannelSchema } from "./FinancialValidation";
import { recordIdPattern } from "@/utils/record-id";
import { strictMoneyAround } from "@/validation/admin/unit-type/UnitTypeValidation";

const monthKey = z
  .string()
  .trim()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Month must be YYYY-MM");

const objectId = z.string().trim().regex(recordIdPattern(/^[a-f\d]{24}$/i), "Invalid id");

/** "yyyy-MM-dd" → UTC midnight (Owner Invoice dates are calendar days). */
const calendarDay = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")
  .transform((s) => new Date(`${s}T00:00:00.000Z`));

export const ownerInvoiceListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().trim().max(100).optional(),
  status: z
    .enum(["PENDING", "PARTIALLY_PAID", "PAID", "OVERDUE", "CANCELLED", "UNPAID"])
    .optional(),
  ownerId: objectId.optional(),
  month: monthKey.optional(),
});

export const ownerInvoiceDraftQuerySchema = z.object({
  ownerId: objectId,
  month: monthKey,
});

export const ownerInvoiceMonthQuerySchema = z.object({
  month: monthKey,
});

export const ownerInvoiceCreateSchema = z.object({
  ownerId: objectId,
  month: monthKey,
  invoiceDate: calendarDay.optional(),
  dueDate: calendarDay.optional(),
  notes: z.string().trim().max(1000).optional().nullable(),
  lines: z
    .array(
      z.object({
        unitId: objectId,
        /** The line's amount for the period (ADR-056: money, not a rate): in cents (strictMoneyAround). */
        rate: strictMoneyAround(z.coerce.number().min(0).max(10_000_000)),
      }),
    )
    .min(1, "Add at least one unit")
    .max(2000),
});

export const ownerInvoiceGenerateSchema = z.object({
  month: monthKey,
  dueDate: calendarDay.optional(),
  /** Limit to these Owners (from the preview); omitted = every READY Owner. */
  ownerIds: z.array(objectId).max(5000).optional(),
});

export const ownerInvoiceCancelSchema = z.object({
  reason: z.string().trim().min(3, "Give a reason").max(500),
});

export const ownerInvoicePaymentCreateSchema = z
  .object({
    /**
     * Money paid on an Owner Invoice: more than zero and in cents. More than two decimals is refused 400
     * (strictMoneyAround, the shared money rule), never rounded: 291.675 would otherwise be recorded as 291.68.
     */
    amount: strictMoneyAround(z.coerce.number().positive("Amount must be greater than zero")),
    source: z.enum(["OWNER_BALANCE", "ACCOUNT"]),
    accountId: objectId.optional().nullable(),
    paymentMethodId: objectId.optional().nullable(),
    reference: z.string().trim().max(120).optional().nullable(),
    notes: z.string().trim().max(500).optional().nullable(),
    paidAt: z.coerce.date().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.source === "ACCOUNT") {
      if (!v.accountId) {
        ctx.addIssue({ code: "custom", path: ["accountId"], message: "Choose a Cash & Bank account" });
      }
      if (!v.paymentMethodId) {
        ctx.addIssue({ code: "custom", path: ["paymentMethodId"], message: "Choose a payment method" });
      }
    }
  });

export const ownerInvoicePaymentListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().trim().max(100).optional(),
  ownerId: objectId.optional(),
  ownerInvoiceId: objectId.optional(),
  includeCancelled: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => v === true || v === "true"),
});

const pdfAttachmentSchema = z.object({
  base64: z.string().min(100).max(8_000_000),
  filename: z.string().trim().min(1).max(120).optional(),
});

export const ownerInvoiceSendSchema = z.object({
  channels: z.array(reminderChannelSchema).min(1),
  toPhone: z.string().trim().min(5).max(30).optional(),
  toEmail: z.string().trim().email().max(254).optional(),
  attachPdf: z.boolean().optional(),
  pdf: pdfAttachmentSchema.optional(),
  messages: z
    .object({
      sms: z.string().max(500).optional(),
      whatsapp: z.string().max(2000).optional(),
      emailSubject: z.string().max(200).optional(),
      emailBody: z.string().max(200_000).optional(),
    })
    .optional(),
});
