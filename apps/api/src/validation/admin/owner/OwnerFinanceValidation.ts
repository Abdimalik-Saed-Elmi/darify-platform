import { z } from "zod";
import { optionalNonNegRate, strictMoneyAround } from "@/validation/admin/unit-type/UnitTypeValidation";

export const occupancyTypeSchema = z.enum([
  "OWNER_OCCUPIED",
  "RENTAL",
  "VACANT",
]);

export const unitAssignmentUpsertSchema = z.object({
  ownerId: z.string().trim().min(1, "Owner is required"),
  /**
   * Ignored: Occupancy is derived from the Unit's active Lease. Accepted so
   * older clients keep working.
   */
  occupancyType: occupancyTypeSchema.optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional().nullable(),
  clear: z.boolean().optional(),
});

/** POST /owners/:ownerId/ownerships/bulk — assign many Units to one Owner. */
export const ownerBulkAssignSchema = z.object({
  unitIds: z
    .array(z.string().trim().min(1))
    .min(1, "Select at least one unit")
    .max(500, "At most 500 units per batch")
    .transform((ids) => Array.from(new Set(ids))),
  /**
   * Ignored: Occupancy is derived from each Unit's active Lease (see
   * CONTEXT.md). Accepted so the batch UI can send its choice.
   */
  occupancyType: occupancyTypeSchema.optional(),
  startDate: z.coerce.date().optional(),
  /** Must be true to take Units away from their current Owner. */
  confirmReassign: z.boolean().optional().default(false),
});

export const unitAssignmentClearSchema = z.object({
  clear: z.literal(true),
});

const boolQuery = z
  .union([z.string(), z.boolean()])
  .optional()
  .transform((v) => {
    if (v === undefined) return undefined;
    if (typeof v === "boolean") return v;
    return v === "true";
  });

export const unitAssignmentListQuerySchema = z.object({
  search: z.string().trim().optional(),
  buildingId: z.string().trim().optional(),
  /** Filter by the owned Unit's derived Occupancy. */
  occupancyType: occupancyTypeSchema.optional(),
  unassignedOnly: boolQuery,
  /** When true, only units with an active ownership (recent assignments list). */
  assignedOnly: boolQuery,
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

const additionalFeeSchema = z.object({
  name: z.string().trim().min(1).max(120),
  type: z.enum(["PERCENTAGE", "FIXED"]),
  value: z.coerce.number().min(0),
});

/** Service fee fields are optional — custom named fees live in additionalFees. */
export const unitFeeSettingsUpsertSchema = z.object({
  serviceFeeType: z
    .enum(["PERCENTAGE", "FIXED"])
    .optional()
    .default("PERCENTAGE"),
  serviceFeeValue: z.coerce.number().min(0).optional().default(0),
  additionalFees: z
    .array(additionalFeeSchema)
    .max(50)
    .superRefine((fees, ctx) => {
      const seen = new Set<string>();
      fees.forEach((fee, i) => {
        if (seen.has(fee.name)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: `"${fee.name}" is listed more than once. Give each fee its own name, or add the amounts into one fee.`, path: [i, "name"] });
        }
        seen.add(fee.name);
      });
    })
    .optional()
    .default([]),
}).superRefine((v, ctx) => {
  // Owner ruling 6 (batch 2, 17 December 2026): a percentage Service Fee above 100 answers 400 here, before anything is
  // written - the rule PostgreSQL's CHECK unit_fee_settings_service_fee_value_agrees_with_service_fee_typ holds (a
  // percentage 0..100, a fixed fee >= 0). MongoDB stored 150; PostgreSQL answered 500 at the pin.
  if (v.serviceFeeType === "PERCENTAGE" && v.serviceFeeValue > 100) {
    ctx.addIssue({ code: "custom", message: "A percentage Service Fee cannot be more than 100.", path: ["serviceFeeValue"] });
  }
});

/** Owner money moves through a Cash & Bank Account: a Top-up lands in it, a Payout leaves it. */
const ownerMoneySchema = z.object({
  /**
   * In cents: more than two decimals is refused 400 (strictMoneyAround, the shared money rule), never rounded, so
   * the Owner Ledger, the Cash & Bank Account and the Journal Entry all carry the amount as typed.
   */
  amount: strictMoneyAround(z.coerce.number().positive("Amount must be positive")),
  accountId: z.string().trim().min(1, "Choose the Cash & Bank Account"),
  note: z.string().trim().max(500).optional().nullable(),
});

export const ownerTopUpSchema = ownerMoneySchema;

export const ownerPayoutSchema = ownerMoneySchema;

export const ownerLedgerQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  /** Set false to skip the Ownerships list (profile Ledger tab only needs rows). */
  includeOwnerships: boolQuery.default(true),
});

/** GET /owners/:ownerId/units — Units tab of the Owner profile. */
export const ownerProfileUnitsQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  buildingId: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

/** PUT /owners/:ownerId/units/:unitId/service-charge — null/"" clears the override. */
export const ownerUnitServiceChargeSchema = z.object({
  serviceChargeOverride: optionalNonNegRate,
});

export const ownerPaymentsListQuerySchema = z.object({
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
