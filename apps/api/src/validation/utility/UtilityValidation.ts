import { z } from "zod";
// A bill's typed money (a fixed-fee override, the brought-forward balance) and a payment marked against it are in
// cents: more than two decimals is refused 400 (strictMoneyAround), never rounded. Rates per unit are not money
// amounts (ADR-056: they keep their own scale) and are left as they are.
import { strictMoneyAround } from "@/validation/admin/unit-type/UnitTypeValidation";

export const utilitySettingsSchema = z.object({
  ratePerUnit: z.coerce.number().min(0).optional().nullable(),
  fixedAmount: z.coerce.number().min(0).optional().nullable(),
  unitLabel: z.string().min(1).max(20).optional(),
  paymentInstructions: z.string().max(2000).optional().nullable(),
});

/**
 * Utility customer records are created only by billing a Unit (they always
 * follow the Unit's current Tenant) — there is no manual create, and the
 * Tenant/Unit link cannot be edited by hand.
 */
export const utilityCustomerUpdateSchema = z.object({
  houseNo: z.string().min(1).max(50).optional(),
  customerName: z.string().min(1).max(200).optional(),
  area: z.string().max(200).optional().nullable(),
  isActive: z.boolean().optional(),
});

export const utilityBillLineSchema = z.object({
  unitId: z.string().min(1),
  utilityCustomerId: z.string().min(1).optional(),
  previousReading: z.coerce.number().min(0).optional(),
  currentReading: z.coerce.number().min(0).optional(),
  /** Waste / fixed-fee override; falls back to company fixedAmount when omitted. */
  fixedAmount: strictMoneyAround(z.coerce.number().min(0).optional()),
  previousBalance: strictMoneyAround(z.coerce.number().min(0).optional()),
  issueDate: z.string().optional(),
  dueDate: z.string().optional().nullable(),
  billingPeriodStart: z.string().optional().nullable(),
  billingPeriodEnd: z.string().optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
});

export const utilityBillCreateSchema = utilityBillLineSchema.extend({
  sendImmediately: z.boolean().optional(),
});

export const utilityBillBulkCreateSchema = z.object({
  sendImmediately: z.boolean().optional(),
  billingPeriodStart: z.string().optional().nullable(),
  billingPeriodEnd: z.string().optional().nullable(),
  dueDate: z.string().optional().nullable(),
  bills: z.array(utilityBillLineSchema).min(1).max(100),
});

export const utilityBillUpdateSchema = z.object({
  previousReading: z.coerce.number().min(0).optional(),
  currentReading: z.coerce.number().min(0).optional(),
  fixedAmount: strictMoneyAround(z.coerce.number().min(0).optional()),
  previousBalance: strictMoneyAround(z.coerce.number().min(0).optional()),
  issueDate: z.string().optional(),
  dueDate: z.string().optional().nullable(),
  billingPeriodStart: z.string().optional().nullable(),
  billingPeriodEnd: z.string().optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
});

export const reminderChannelSchema = z.enum(["sms", "whatsapp", "email"]);

const pdfAttachmentSchema = z.object({
  base64: z.string().min(100).max(8_000_000),
  filename: z.string().trim().min(1).max(120).optional(),
});

const utilityBillDeliveryMessagesSchema = z
  .object({
    sms: z.string().max(500).optional(),
    whatsapp: z.string().max(2000).optional(),
    emailSubject: z.string().max(200).optional(),
    emailBody: z.string().max(200_000).optional(),
  })
  .optional();

export const utilityBillSendReminderSchema = z.object({
  channels: z.array(reminderChannelSchema).min(1),
  toPhone: z.string().trim().min(5).max(30).optional(),
  toEmail: z.string().trim().email().max(254).optional(),
  attachPdf: z.boolean().optional(),
  pdf: pdfAttachmentSchema.optional(),
  messages: utilityBillDeliveryMessagesSchema,
});

/** POST /utility/bills/:billId/send — deliver bill to tenant (draft → sent). */
export const utilityBillSendSchema = z.object({
  channels: z.array(reminderChannelSchema).min(1),
  toPhone: z.string().trim().min(5).max(30).optional(),
  toEmail: z.string().trim().email().max(254).optional(),
  attachPdf: z.boolean().optional(),
  pdf: pdfAttachmentSchema.optional(),
  messages: utilityBillDeliveryMessagesSchema,
});

/** POST /utility/units/:unitId/send-pending-statement */
export const unitPendingStatementSendSchema = z.object({
  channels: z.array(reminderChannelSchema).min(1),
  toPhone: z.string().trim().min(5).max(30).optional(),
  toEmail: z.string().trim().email().max(254).optional(),
  attachPdf: z.boolean().optional(),
  pdf: pdfAttachmentSchema.optional(),
  messages: utilityBillDeliveryMessagesSchema,
});

export const setActiveUtilityCompanySchema = z.object({
  utilityCompanyId: z.string().min(1),
});

const isoDate = z
  .string()
  .min(1)
  .refine((s) => !Number.isNaN(Date.parse(s)), "Invalid date");

/** GET /utility/dashboard — period filter (same modes as admin dashboard). */
export const utilityDashboardQuerySchema = z.object({
  periodMode: z.enum(["all", "month", "year", "custom"]).optional(),
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/, "month must be YYYY-MM")
    .optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  dateFrom: isoDate.optional(),
  dateTo: isoDate.optional(),
});

export type UtilityDashboardQuery = z.infer<typeof utilityDashboardQuerySchema>;

/**
 * RECORDING WHAT WAS RECEIVED (the owner, 17 November 2026, 01:20).
 *
 *   "'Record payment' that records nothing goes into the money lane, high. Worse than the dead Delete
 *    button: that one refused honestly. This one tells a service provider that money was received and
 *    writes a status and a timestamp - no amount, no method, no account, no entry. A system that says
 *    money arrived when nothing was recorded is lying to the person who trusts it most."
 *
 * The amount is required, because an optional amount is the lie with one more step. `.min(0)` under his
 * standing rule that every money input carries a minimum - and the route refuses zero and anything over
 * the bill's total, which a schema cannot know.
 *
 * The method's three values are his own words from the glossary bullet he wrote that morning: "sida
 * lacagtu u timid: gacan, bangi ama mobile".
 */
export const utilityBillMarkPaidSchema = z.object({
  amount: strictMoneyAround(z.coerce.number().min(0, "An amount cannot be negative")),
  method: z.enum(["CASH", "BANK", "MOBILE"]),
  reference: z.string().trim().max(120).optional(),
});
