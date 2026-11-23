import { z } from "zod";
import {
  LeaseStatus,
  PaymentFrequency,
  LeaseTenantRole,
} from "@prisma/client";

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
    rentAmount: z.coerce.number().min(0, "Rent amount cannot be negative"),
    paymentFrequency: z.nativeEnum(PaymentFrequency).optional(),
    billingPeriodMonths: z.coerce.number().int().min(1).max(120).optional().nullable(),
    billingDay: z.coerce.number().int().min(1).max(28).optional().nullable(),
    securityDeposit: z.coerce.number().min(0).optional().nullable(),
    currency: optionalTrimmed,
    status: z.nativeEnum(LeaseStatus).optional(),
    isHistorical: z.boolean().optional(),
    notes: optionalTrimmed,
    termsAndConditions: optionalTrimmed,
    additionalNotes: optionalTrimmed,
    autoRenew: z.boolean().optional(),
    leasePeriodMonths: z.coerce.number().int().min(1).max(120).optional().nullable(),
    numberOfMonths: z.coerce.number().int().min(1).max(120).optional().nullable(),
    discountType: optionalTrimmed,
    discountAmount: z.coerce.number().min(0).optional().nullable(),
    /*
     * ONE OCCUPANCY PATH (the owner, 23 November 2026, 17:00 section 1). These two words named the
     * withdrawn distinction, and they are REFUSED BY NAME rather than quietly coerced to TENANT.
     * Coercing would accept an answer and then drop it, which is the fault this project keeps
     * finding; refusing tells the caller the one thing they need to know - that the owner occupying
     * his own unit is now simply the tenant on that unit's lease, so his Person goes in `tenants`.
     */
    occupantType: z
      .literal("TENANT", {
        error: () =>
            "Occupancy has one path: every lease has a tenant. An owner living in his own unit is " +
          "the tenant of that unit - put his Person in tenants and omit occupantType.",
      })
      .optional(),
    /** When unit is unassigned: assign owner during lease create. */
    ownerId: z.string().trim().min(1).optional(),
    occupancyType: z
      .literal("RENTAL", {
        error: () =>
            "occupancyType is withdrawn: a unit is occupied by a running lease or it is vacant. " +
          "Omit it.",
      })
      .optional(),
    tenants: z.array(leaseTenantLineSchema).optional(),
  })
  .superRefine((data, ctx) => {
    /*
     * EVERY LEASE HAS A TENANT, with no exception for the owner. The branch this replaces gave an
     * owner-occupied lease TWO exemptions nothing else had: no tenant was required, and the rent was
     * excused from the positivity check below. That pair is what the owner meant by "two modes is two
     * sets of money rules, and the second one is always the under-tested one".
     */
    if (!data.tenants || data.tenants.length < 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "At least one tenant is required. An owner living in his own unit is the tenant of that " +
          "unit: name his Person here.",
        path: ["tenants"],
      });
    }
    /*
     * RENT AT ZERO IS NOW A LEASE, AND THE GUARD THAT USED TO CATCH A TYPO IS GONE WITH IT. The
     * ruling is explicit: "A lease at market rent, a lease at a reduced rent, a lease at zero - all
     * three are the same record with a different number on it", and "a lease at zero earns zero"
     * fee. The old rule refused rent <= 0 for every lease that was not owner-occupied, so keeping it
     * would have made the owner-at-zero case - the exact case this ruling exists to serve -
     * impossible to record.
     *
     * The cost, stated rather than buried: a mistyped 0 on an ordinary tenant lease is no longer
     * refused here. It cannot be: zero is now a legitimate figure and nothing in the request
     * distinguishes a deliberate zero from a slip. `rentAmount` is still refused below zero by the
     * field rule, and the fee computing from the lease means a zero earns zero rather than
     * misbilling. If the company wants a confirmation step for a zero-rent lease, that is a screen
     * decision and belongs to the owner, not to this validator.
     */
  });

export const leaseUpdateSchema = z
  .object({
    contractNumber: optionalTrimmed,
    startDate: z.coerce.date().optional(),
    endDate: z.coerce.date().optional().nullable(),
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
    discountType: optionalTrimmed,
    discountAmount: z.coerce.number().min(0).optional().nullable(),
    /*
     * ONE OCCUPANCY PATH (the owner, 23 November 2026, 17:00 section 1). These two words named the
     * withdrawn distinction, and they are REFUSED BY NAME rather than quietly coerced to TENANT.
     * Coercing would accept an answer and then drop it, which is the fault this project keeps
     * finding; refusing tells the caller the one thing they need to know - that the owner occupying
     * his own unit is now simply the tenant on that unit's lease, so his Person goes in `tenants`.
     */
    occupantType: z
      .literal("TENANT", {
        error: () =>
            "Occupancy has one path: every lease has a tenant. An owner living in his own unit is " +
          "the tenant of that unit - put his Person in tenants and omit occupantType.",
      })
      .optional(),
    ownerId: z.string().trim().min(1).optional(),
    occupancyType: z
      .literal("RENTAL", {
        error: () =>
            "occupancyType is withdrawn: a unit is occupied by a running lease or it is vacant. " +
          "Omit it.",
      })
      .optional(),
    tenants: z.array(leaseTenantLineSchema).optional(),
    terminationReason: optionalTrimmed,
    moveOutDate: z.coerce.date().optional().nullable(),
    terminationNotes: optionalTrimmed,
    depositDeductionCleaning: z.coerce.number().min(0).optional().nullable(),
    depositDeductionDamages: z.coerce.number().min(0).optional().nullable(),
    depositDeductionUnpaidRent: z.coerce.number().min(0).optional().nullable(),
    depositDeductionOther: z.coerce.number().min(0).optional().nullable(),
    deductionNotes: optionalTrimmed,
    refundStatus: optionalTrimmed,
    refundDate: z.coerce.date().optional().nullable(),
    refundAmount: z.coerce.number().min(0).optional().nullable(),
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

    /*
     * One path on update too. This refinement only runs when the request touches occupancy at all
     * (`hasOccupancyInput` above), so a lease edited for its rent or its dates is unaffected - but a
     * request that DOES touch occupancy must name a tenant, owner or not.
     */
    if (!data.tenants || data.tenants.length < 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "At least one tenant is required. An owner living in his own unit is the tenant of that " +
          "unit: name his Person here.",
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
  depositDeductionCleaning: z.coerce.number().min(0).optional().nullable(),
  depositDeductionDamages: z.coerce.number().min(0).optional().nullable(),
  depositDeductionUnpaidRent: z.coerce.number().min(0).optional().nullable(),
  depositDeductionOther: z.coerce.number().min(0).optional().nullable(),
  deductionNotes: optionalTrimmed,
  refundStatus: optionalTrimmed,
  refundDate: z.coerce.date().optional().nullable(),
  refundAmount: z.coerce.number().min(0).optional().nullable(),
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
