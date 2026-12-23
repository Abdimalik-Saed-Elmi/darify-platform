import { z } from "zod";
import { strictMoneyAround } from "@/validation/admin/unit-type/UnitTypeValidation";

const accountDetailsSchema = z.object({
  name: z.string().min(1),
  code: z.string().optional(),
  // Cash & Bank Account kind; legacy ASSET/LIABILITY/INCOME/EXPENSE accepted for existing rows only.
  type: z
    .enum(["CASH", "MOBILE_MONEY", "BANK", "ASSET", "LIABILITY", "INCOME", "EXPENSE"])
    .default("BANK"),
  bankName: z.string().optional(),
  accountNumber: z.string().optional(),
  description: z.string().optional(),
  isActive: z.boolean().optional(),
});

/** What a Cash & Bank Account held on its opening date. Set once. */
export const accountOpeningBalanceSchema = z.object({
  /** Money in cents (strictMoneyAround): an amount with more than two decimals is refused 400, never rounded. */
  openingBalance: strictMoneyAround(z.coerce.number().min(0, "Opening Balance cannot be negative")),
  openingDate: z.coerce.date({ message: "Opening date is required" }),
});

export const accountCreateSchema = accountDetailsSchema.merge(accountOpeningBalanceSchema);

/** Opening Balance and balance never change through an edit. */
export const accountUpdateSchema = accountDetailsSchema.partial();

export const paymentMethodCreateSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  isActive: z.boolean().optional(),
});

export const paymentMethodUpdateSchema = paymentMethodCreateSchema.partial();

const rentPeriodEnum = z.enum([
  "WEEKLY",
  "MONTHLY",
  "QUARTERLY",
  "SEMI_ANNUALLY",
  "ANNUALLY",
  "CUSTOM",
]);

/**
 * An Invoice's period dates are calendar days, stored as UTC midnight (brief 20, ledger review F3), as
 * a lease's and a reservation's are. A "YYYY-MM-DD" string, or an ISO string that begins with one
 * (with any time of day or offset), is the calendar date WRITTEN in it; any other date is the day it
 * falls on in UTC. So a date sent with an offset or at local midnight cannot move the day the
 * Property Management role is judged on, nor the day the books date the Owner by.
 */
const invoiceCalendarDay = z.preprocess((value) => {
  if (typeof value === "string") {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/.exec(value.trim());
    if (m) {
      const day = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
      return day.getUTCFullYear() === Number(m[1]) && day.getUTCMonth() === Number(m[2]) - 1 && day.getUTCDate() === Number(m[3]) ? day : new Date(Number.NaN);
    }
  }
  const at = value instanceof Date || typeof value === "string" || typeof value === "number" ? new Date(value) : new Date(Number.NaN);
  return Number.isNaN(at.getTime()) ? at : new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
}, z.date({ message: "Date is not valid" }));

export const invoiceCreateSchema = z
  .object({
    tenantId: z.string().min(1),
    unitId: z.string().min(1),
    leaseId: z.string().optional(),
    /**
     * Period rent amount. Required when includeRent is true. Legacy alias: totalAmount. In cents (strictMoneyAround):
     * more than two decimals is refused 400, never rounded.
     */
    rentAmount: strictMoneyAround(z.coerce.number().min(0).optional()),
    /** @deprecated Prefer rentAmount; still accepted for rent-only clients. In cents, as rentAmount is. */
    totalAmount: strictMoneyAround(z.coerce.number().min(0).optional()),
    includeRent: z.boolean().optional().default(true),
    includeSecurityDeposit: z.boolean().optional().default(false),
    rentPeriod: rentPeriodEnum.default("MONTHLY"),
    dueDate: z.coerce.date(),
    periodStartDate: invoiceCalendarDay,
    periodEndDate: invoiceCalendarDay,
    notes: z.string().optional(),
    allowWaafiPay: z.boolean().optional().default(true),
    /**
     * In-house Utility Charges billed on this invoice: a current Meter Reading for
     * electricity/water, nothing for waste (flat fee). Priced by the server.
     */
    utilities: z
      .array(
        z.object({
          type: z.enum(["ELECTRICITY", "WATER", "WASTE"]),
          currentReading: z.coerce.number().min(0).optional().nullable(),
          readingDate: z.coerce.date().optional().nullable(),
          meterSerial: z.string().trim().max(60).optional().nullable(),
          /**
           * Billing Period of this Utility Charge. Omitted = the invoice (rent)
           * period, as before.
           */
          periodStart: z.coerce.date().optional(),
          periodEnd: z.coerce.date().optional(),
        }),
      )
      .max(3)
      .optional()
      .default([]),
  })
  .superRefine((data, ctx) => {
    data.utilities.forEach((u, i) => {
      if ((u.periodStart == null) !== (u.periodEnd == null)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Give both the start and end of the service period",
          path: ["utilities", i, "periodStart"],
        });
      } else if (u.periodStart && u.periodEnd && u.periodEnd < u.periodStart) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Service period end must be on or after its start",
          path: ["utilities", i, "periodEnd"],
        });
      }
    });
    if (!data.includeRent && !data.includeSecurityDeposit && data.utilities.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Choose at least one charge: rent, security deposit, water, electricity or waste",
        path: ["includeRent"],
      });
    }
    const types = data.utilities.map((u) => u.type);
    if (new Set(types).size !== types.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Each service can appear only once on an invoice",
        path: ["utilities"],
      });
    }
    const rent =
      data.rentAmount ??
      (data.includeRent ? data.totalAmount : undefined) ??
      0;
    if (data.includeRent && !(rent > 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Rent amount must be greater than 0 when including rent",
        path: ["rentAmount"],
      });
    }
  });

/** Partial update — paid/cancelled restrictions enforced in the controller. */
export const invoiceUpdateSchema = z
  .object({
    tenantId: z.string().min(1).optional(),
    unitId: z.string().min(1).optional(),
    leaseId: z.string().nullable().optional(),
    /**
     * Not strictMoneyAround here: the edit form sends back what the invoice holds, and an invoice saved before the
     * two-decimal rule can carry a floating-point tail. The edit compares each figure with the stored one
     * (moneyEditValue): the unchanged figure is kept, and a newly typed one with more than two decimals is refused.
     */
    rentAmount: z.coerce.number().min(0).optional(),
    totalAmount: z.coerce.number().min(0).optional(),
    securityDepositAmount: z.coerce.number().min(0).optional(),
    includeRent: z.boolean().optional(),
    includeSecurityDeposit: z.boolean().optional(),
    rentPeriod: rentPeriodEnum.optional(),
    dueDate: z.coerce.date().optional(),
    periodStartDate: invoiceCalendarDay.optional(),
    periodEndDate: invoiceCalendarDay.optional(),
    notes: z.string().nullable().optional(),
    allowWaafiPay: z.boolean().optional(),
    /** New Billing Period for Utility Charges already on this invoice, by type. */
    utilityPeriods: z
      .array(
        z.object({
          type: z.enum(["ELECTRICITY", "WATER", "WASTE"]),
          periodStart: z.coerce.date(),
          periodEnd: z.coerce.date(),
        }),
      )
      .max(3)
      .optional(),
  })
  .superRefine((data, ctx) => {
    data.utilityPeriods?.forEach((u, i) => {
      if (u.periodEnd < u.periodStart) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Service period end must be on or after its start",
          path: ["utilityPeriods", i, "periodEnd"],
        });
      }
    });
    if (
      data.includeRent === false &&
      data.includeSecurityDeposit === false
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Include rent, security deposit, or both",
        path: ["includeRent"],
      });
    }
    if (data.includeRent === true) {
      const rent = data.rentAmount ?? data.totalAmount;
      if (rent != null && !(rent > 0)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Rent amount must be greater than 0 when including rent",
          path: ["rentAmount"],
        });
      }
    }
    if (
      data.includeSecurityDeposit === true &&
      data.securityDepositAmount != null &&
      !(data.securityDepositAmount > 0)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "Security deposit amount must be greater than 0 when including deposit",
        path: ["securityDepositAmount"],
      });
    }
  });

const invoiceStatusFilter = z.enum([
  "PENDING",
  "PARTIALLY_PAID",
  "PAID",
  "OVERDUE",
  "CANCELLED",
  /** PENDING + OVERDUE (list UI filter). */
  "UNPAID",
  /** PAID + PARTIALLY_PAID (month settled filter). */
  "PAID_OR_PARTIAL",
]);

export const invoiceListQuerySchema = z.object({
  /** active = exclude cancelled (default); cancelled = cancelled only */
  tab: z.enum(["active", "cancelled"]).default("active"),
  status: invoiceStatusFilter.optional(),
  tenantId: z.string().optional(),
  unitId: z.string().optional(),
  buildingId: z.string().optional(),
  search: z.string().trim().optional(),
  /** Billing month (1–12); filters by periodStartDate month */
  month: z.coerce.number().int().min(1).max(12).optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  dueDateFrom: z.string().optional(),
  dueDateTo: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(50),
});


export const paymentCreateSchema = z.object({
  /** Every Payment is recorded against an Invoice (ADR 0001). */
  invoiceId: z.string().min(1, "Choose the invoice this payment is for"),
  tenantId: z.string().min(1),
  unitId: z.string().optional(),
  leaseId: z.string().optional(),
  /**
   * Money paid: more than zero and in cents. An amount with more than two decimals is refused 400 (strictMoneyAround,
   * the shared money rule), never rounded: 499.995 would otherwise settle a balance of 500.00.
   */
  amount: strictMoneyAround(z.coerce.number().positive()),
  /**
   * What the Invoice billed. The forms read it from the stored invoice total, which may carry a floating-point tail,
   * so it is not held to two decimals. A Payment on an Invoice records the Invoice's own total, not this figure.
   */
  billedAmount: z.coerce.number().optional(),
  /** User-selected rent portion (optional; defaults applied by recorder). In cents, as the amount is. */
  allocatedRent: strictMoneyAround(z.coerce.number().min(0).optional()),
  /** User-selected security deposit portion (optional). */
  allocatedDeposit: strictMoneyAround(z.coerce.number().min(0).optional()),
  /** User-selected Utility Charge portions (optional). */
  allocatedWater: strictMoneyAround(z.coerce.number().min(0).optional()),
  allocatedElectricity: strictMoneyAround(z.coerce.number().min(0).optional()),
  allocatedWaste: strictMoneyAround(z.coerce.number().min(0).optional()),
  paymentMethodId: z.string().min(1),
  accountId: z.string().min(1),
  discountType: z.enum(["NONE", "FIXED", "PERCENTAGE"]).default("NONE"),
  /** A FIXED discount is money and a PERCENTAGE one a percent: either way at most two decimals (strictMoneyAround). */
  discountValue: strictMoneyAround(z.coerce.number().optional()),
  paymentMonth: z.string().min(1),
  paidAt: z.coerce.date(),
  paymentPeriod: z.string().optional(),
  receiptNumber: z.string().optional(),
  notes: z.string().optional(),
});

/** Single row for bulk record — invoice is required. */
export const paymentBulkItemSchema = paymentCreateSchema.extend({
  invoiceId: z.string().min(1),
});

export const paymentBulkCreateSchema = z.object({
  payments: z.array(paymentBulkItemSchema).min(1).max(100),
});


export const paymentListQuerySchema = z.object({
  /** CANCELLED = Payments cancelled by a Reversal (kept, shown as Cancelled). */
  status: z.enum(["PAID", "PARTIAL", "REFUNDED", "CANCELLED"]).optional(),
  /** Also list cancelled Payments (marked isCancelled) alongside the rest. */
  includeCancelled: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .optional()
    .transform((v) => v === true || v === "true"),
  /** PAID + PARTIAL (temp-delete / month settled filter). */
  statusGroup: z.enum(["PAID_OR_PARTIAL"]).optional(),
  tenantId: z.string().optional(),
  unitId: z.string().optional(),
  buildingId: z.string().optional(),
  accountId: z.string().optional(),
  search: z.string().trim().optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  /** Billing month (1–12); filters by paymentMonth / invoice periodStartDate */
  month: z.coerce.number().int().min(1).max(12).optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(50),
});

export const paymentRefundWaafiSchema = z.object({
  /** In cents, as a Payment's amount is (strictMoneyAround). */
  amount: strictMoneyAround(z.coerce.number().positive().optional()),
});

export const bankDepositCreateSchema = z.object({
  /**
   * The money a Transfer moves: more than zero and in cents. More than two decimals is refused 400
   * (strictMoneyAround), never rounded: both Accounts move by exactly the typed amount.
   */
  amount: strictMoneyAround(z.coerce.number().positive()),
  depositedAt: z.coerce.date(),
  /** A Transfer moves money between two Cash & Bank Accounts (required since ticket 11). */
  fromAccountId: z.string().min(1, "Choose the Cash & Bank Account the Transfer comes from"),
  toAccountId: z.string().min(1),
  referenceNumber: z.string().optional(),
  notes: z.string().optional(),
});

export const bankDepositUpdateSchema = bankDepositCreateSchema.partial();

export const reminderChannelSchema = z.enum(["sms", "whatsapp", "email"]);

const pdfAttachmentSchema = z.object({
  base64: z.string().min(100).max(8_000_000),
  filename: z.string().trim().min(1).max(120).optional(),
});

export const invoiceSendReminderSchema = z.object({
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

export const paymentSendReceiptSchema = z.object({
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

/** Which Billing Period generated Utility Charges cover, relative to the rent period. */
export const utilitiesPeriodModeSchema = z
  .enum(["PREVIOUS_MONTH", "SAME_AS_RENT"])
  .default("PREVIOUS_MONTH");

/**
 * Explicit Billing Period of the utilities on generated invoices: a month
 * ("yyyy-MM") or start/end dates. Wins over `utilitiesPeriod` (legacy mode,
 * still used by the nightly auto-invoice job).
 */
const explicitUtilitiesPeriodFields = {
  utilitiesMonth: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "utilitiesMonth must be yyyy-MM")
    .optional(),
  utilitiesPeriodStart: z.coerce.date().optional(),
  utilitiesPeriodEnd: z.coerce.date().optional(),
};

function utilitiesDatesPaired(v: { utilitiesPeriodStart?: Date; utilitiesPeriodEnd?: Date }) {
  if (!v.utilitiesPeriodStart !== !v.utilitiesPeriodEnd) return false;
  return !v.utilitiesPeriodStart || v.utilitiesPeriodStart <= v.utilitiesPeriodEnd!;
}
const utilitiesDatesMessage = {
  message: "utilitiesPeriodStart and utilitiesPeriodEnd go together (start on or before end)",
  path: ["utilitiesPeriodEnd"],
};

export const bulkInvoicePreviewQuerySchema = z
  .object({
    periodStart: z.coerce.date(),
    periodEnd: z.coerce.date(),
    utilitiesPeriod: utilitiesPeriodModeSchema,
    ...explicitUtilitiesPeriodFields,
  })
  .refine(utilitiesDatesPaired, utilitiesDatesMessage);

export const autoGenerateInvoicesSchema = z.object({
  utilitiesPeriod: utilitiesPeriodModeSchema,
});

export const bulkInvoiceGenerateSchema = z.object({
  periodStart: z.coerce.date(),
  periodEnd: z.coerce.date(),
  utilitiesPeriod: utilitiesPeriodModeSchema,
  ...explicitUtilitiesPeriodFields,
  /**
   * Due date of every generated invoice (back rent rides on the same invoice).
   * Omitted = the Company's Invoice Due Day of the invoice month.
   */
  dueDate: z.coerce.date().optional(),
  selections: z
    .array(
      z.object({
        leaseId: z.string().min(1),
        /** Bill the current period rent (default true). */
        includeRent: z.boolean().default(true),
        includeSecurityDeposit: z.boolean().default(false),
        includeBackRent: z.boolean().default(false),
        /** Utility Charges for the current period (readings for electricity/water). */
        utilities: z
          .array(
            z.object({
              type: z.enum(["ELECTRICITY", "WATER", "WASTE"]),
              currentReading: z.coerce.number().min(0).optional().nullable(),
              readingDate: z.coerce.date().optional().nullable(),
              meterSerial: z.string().trim().max(60).optional().nullable(),
            }),
          )
          .max(3)
          .optional()
          .default([]),
      }),
    )
    .min(1),
}).refine(utilitiesDatesPaired, utilitiesDatesMessage);

// In-house Utility Charges (business/pm/utility-charges)
const utilityChargeTypeSchema = z.enum(["WATER", "ELECTRICITY", "WASTE"]);

export const utilityChargeCreateSchema = z.object({
  unitId: z.string().min(1),
  type: utilityChargeTypeSchema,
  periodStart: z.coerce.date(),
  periodEnd: z.coerce.date(),
  currentReading: z.coerce.number().min(0).optional().nullable(),
  readingDate: z.coerce.date().optional().nullable(),
  meterSerial: z.string().trim().max(60).optional().nullable(),
  notes: z.string().optional(),
});

export const utilityChargeBulkCreateSchema = z.object({
  periodStart: z.coerce.date(),
  periodEnd: z.coerce.date(),
  charges: z
    .array(
      z.object({
        unitId: z.string().min(1),
        type: utilityChargeTypeSchema,
        currentReading: z.coerce.number().min(0).optional().nullable(),
        readingDate: z.coerce.date().optional().nullable(),
        meterSerial: z.string().trim().max(60).optional().nullable(),
      }),
    )
    .min(1)
    .max(500),
});

export const utilityChargeInvoicePendingSchema = z.object({ leaseId: z.string().min(1) });

export const utilityChargeListQuerySchema = z.object({
  buildingId: z.string().optional(),
  unitId: z.string().optional(),
  status: z.enum(["pending", "invoiced"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const meterReportQuerySchema = z.object({
  type: z.enum(["ELECTRICITY", "WATER"]),
  /** Billing month, YYYY-MM. */
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  buildingId: z.string().optional(),
});
