import { z } from "zod";
// The deposit settlement amounts (move-out deductions and the refund) are money in cents: one with more than two
// decimals is refused 400 by the shared money rule, never rounded (planDepositSettlement refuses the same).
import { strictMoneyAround } from "@/validation/admin/unit-type/UnitTypeValidation";
import {
  LeaseStatus,
  PaymentFrequency,
  LeaseTenantRole,
} from "@prisma/client";
import { leaseDiscountAmountField, leaseDiscountFault, leaseDiscountTermFault, leaseDiscountTypeField } from "./lease-discount";

const optionalTrimmed = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (v === null || v === undefined) return undefined;
    const s = String(v).trim();
    return s === "" ? undefined : s;
  });

const boolFromQuery = z
  .union([z.string(), z.boolean()])
  .optional()
  .transform((v) => {
    if (v === undefined) return undefined;
    if (typeof v === "boolean") return v;
    if (v === "true") return true;
    if (v === "false") return false;
    return undefined;
  });

const leaseTenantLineSchema = z.object({
  tenantId: z.string().trim().min(1),
  role: z.nativeEnum(LeaseTenantRole).optional(),
  startDate: z.coerce.date().optional().nullable(),
  endDate: z.coerce.date().optional().nullable(),
});

export const leaseListQuerySchema = z.object({
  unitId: z.string().trim().optional(),
  tenantId: z.string().trim().optional(),
  status: z.nativeEnum(LeaseStatus).optional(),
  isHistorical: boolFromQuery,
  isArchived: boolFromQuery,
  startFrom: z.coerce.date().optional(),
  startTo: z.coerce.date().optional(),
  endFrom: z.coerce.date().optional(),
  endTo: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const leaseCreateSchema = z
  .object({
    contractNumber: optionalTrimmed,
    startDate: z.coerce.date(),
    endDate: z.coerce.date().optional().nullable(),
    /** In cents, or refused (strictMoneyAround): the rent feeds every invoice of the lease. */
    rentAmount: strictMoneyAround(z.coerce.number().min(0, "Rent amount cannot be negative")),
    paymentFrequency: z.nativeEnum(PaymentFrequency).optional(),
    billingPeriodMonths: z.coerce.number().int().min(1).max(120).optional().nullable(),
    billingDay: z.coerce.number().int().min(1).max(28).optional().nullable(),
    /** In cents, or refused: the deposit feeds the deposit invoice and the deposit settlement. */
    securityDeposit: strictMoneyAround(z.coerce.number().min(0).optional().nullable()),
    currency: optionalTrimmed,
    status: z.nativeEnum(LeaseStatus).optional(),
    isHistorical: z.boolean().optional(),
    notes: optionalTrimmed,
    termsAndConditions: optionalTrimmed,
    additionalNotes: optionalTrimmed,
    autoRenew: z.boolean().optional(),
    leasePeriodMonths: z.coerce.number().int().min(1).max(120).optional().nullable(),
    numberOfMonths: z.coerce.number().int().min(1).max(120).optional().nullable(),
    discountType: leaseDiscountTypeField,
    discountAmount: leaseDiscountAmountField,
    /** TENANT (default) or OWNER (owner-occupied). */
    occupantType: z.enum(["TENANT", "OWNER"]).optional(),
    /** When unit is unassigned: assign owner during lease create. */
    ownerId: z.string().trim().min(1).optional(),
    occupancyType: z.enum(["OWNER_OCCUPIED", "RENTAL"]).optional(),
    tenants: z.array(leaseTenantLineSchema).optional(),
  })
  .superRefine((data, ctx) => {
    const occupantType = data.occupantType ?? "TENANT";
    const isOwnerOccupied =
      occupantType === "OWNER" || data.occupancyType === "OWNER_OCCUPIED";

    if (isOwnerOccupied) {
      if (!data.ownerId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "ownerId is required when occupancy type is owner-occupied",
          path: ["ownerId"],
        });
      }
    } else if (!data.tenants || data.tenants.length < 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "At least one tenant is required",
        path: ["tenants"],
      });
    }
    if (!isOwnerOccupied && (data.rentAmount ?? 0) <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Rent amount must be positive",
        path: ["rentAmount"],
      });
    }
    // An edit is judged with the stored lease (leaseDiscountAfterEdit), so only the new lease is judged here.
    const discount = leaseDiscountFault(data) ?? leaseDiscountTermFault(data, data);
    if (discount) ctx.addIssue({ code: z.ZodIssueCode.custom, message: discount.message, path: [discount.field] });
  });

export const leaseUpdateSchema = z
  .object({
    contractNumber: optionalTrimmed,
    startDate: z.coerce.date().optional(),
    endDate: z.coerce.date().optional().nullable(),
    /**
     * Not strictMoneyAround here: the edit form sends back what the lease holds. The edit compares the rent and the
     * deposit with the stored ones (moneyEditValue) and refuses a newly typed figure with more than two decimals.
     */
    rentAmount: z.coerce.number().min(0).optional(),
    paymentFrequency: z.nativeEnum(PaymentFrequency).optional(),
    billingPeriodMonths: z.coerce.number().int().min(1).max(120).optional().nullable(),
    billingDay: z.coerce.number().int().min(1).max(28).optional().nullable(),
    securityDeposit: z.coerce.number().min(0).optional().nullable(),
    currency: optionalTrimmed,
    status: z.nativeEnum(LeaseStatus).optional(),
    isHistorical: z.boolean().optional(),
    isArchived: z.boolean().optional(),
    notes: optionalTrimmed,
    termsAndConditions: optionalTrimmed,
    additionalNotes: optionalTrimmed,
    autoRenew: z.boolean().optional(),
    leasePeriodMonths: z.coerce.number().int().min(1).max(120).optional().nullable(),
    numberOfMonths: z.coerce.number().int().min(1).max(120).optional().nullable(),
    discountType: leaseDiscountTypeField,
    discountAmount: leaseDiscountAmountField,
    occupantType: z.enum(["TENANT", "OWNER"]).optional(),
    ownerId: z.string().trim().min(1).optional(),
    occupancyType: z.enum(["OWNER_OCCUPIED", "RENTAL"]).optional(),
    tenants: z.array(leaseTenantLineSchema).optional(),
    terminationReason: optionalTrimmed,
    moveOutDate: z.coerce.date().optional().nullable(),
    terminationNotes: optionalTrimmed,
    depositDeductionCleaning: strictMoneyAround(z.coerce.number().min(0).optional().nullable()),
    depositDeductionDamages: strictMoneyAround(z.coerce.number().min(0).optional().nullable()),
    depositDeductionUnpaidRent: strictMoneyAround(z.coerce.number().min(0).optional().nullable()),
    depositDeductionOther: strictMoneyAround(z.coerce.number().min(0).optional().nullable()),
    deductionNotes: optionalTrimmed,
    refundStatus: optionalTrimmed,
    refundDate: z.coerce.date().optional().nullable(),
    refundAmount: strictMoneyAround(z.coerce.number().min(0).optional().nullable()),
    /** Cash & Bank Account the Security Deposit refund is paid from (required once REFUNDED). */
    refundAccountId: optionalTrimmed,
    forwardingAddress: optionalTrimmed,
    forwardingPhone: optionalTrimmed,
    forwardingEmail: optionalTrimmed,
  })
  .superRefine((data, ctx) => {
    const hasOccupancyInput =
      data.occupantType !== undefined ||
      data.ownerId !== undefined ||
      data.occupancyType !== undefined ||
      data.tenants !== undefined;
    if (!hasOccupancyInput) return;

    const occupantType = data.occupantType ?? "TENANT";
    const isOwnerOccupied =
      occupantType === "OWNER" || data.occupancyType === "OWNER_OCCUPIED";

    if (isOwnerOccupied) {
      if (!data.ownerId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "ownerId is required when occupancy type is owner-occupied",
          path: ["ownerId"],
        });
      }
    } else if (!data.tenants || data.tenants.length < 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "At least one tenant is required",
        path: ["tenants"],
      });
    }
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required",
  });

export const leaseTerminateSchema = z.object({
  terminationDate: z.coerce.date(),
  moveOutDate: z.coerce.date(),
  terminationReason: z.string().trim().min(1, "Termination reason is required"),
  terminationNotes: optionalTrimmed,
  depositDeductionCleaning: strictMoneyAround(z.coerce.number().min(0).optional().nullable()),
  depositDeductionDamages: strictMoneyAround(z.coerce.number().min(0).optional().nullable()),
  depositDeductionUnpaidRent: strictMoneyAround(z.coerce.number().min(0).optional().nullable()),
  depositDeductionOther: strictMoneyAround(z.coerce.number().min(0).optional().nullable()),
  deductionNotes: optionalTrimmed,
  refundStatus: optionalTrimmed,
  refundDate: z.coerce.date().optional().nullable(),
  refundAmount: strictMoneyAround(z.coerce.number().min(0).optional().nullable()),
  /** Cash & Bank Account the Security Deposit refund is paid from (required when REFUNDED). */
  refundAccountId: optionalTrimmed,
  forwardingAddress: optionalTrimmed,
  forwardingPhone: optionalTrimmed,
  forwardingEmail: optionalTrimmed,
});

/** Move a lease onto a different vacant unit (or keep current). */
export const leaseChangeUnitSchema = z.object({
  unitId: z.string().trim().min(1, "Unit ID is required"),
});

/** Atomically swap apartments between two active leases. */
export const leaseSwapUnitsSchema = z
  .object({
    leaseIdA: z.string().trim().min(1, "leaseIdA is required"),
    leaseIdB: z.string().trim().min(1, "leaseIdB is required"),
  })
  .refine((d) => d.leaseIdA !== d.leaseIdB, {
    message: "Select two different leases",
    path: ["leaseIdB"],
  });
