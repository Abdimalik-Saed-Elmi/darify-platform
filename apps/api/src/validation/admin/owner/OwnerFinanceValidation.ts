import { z } from "zod";
import { optionalNonNegRate } from "@/validation/admin/unit-type/UnitTypeValidation";

/*
 * ONE OCCUPANCY PATH (the owner, 23 November 2026, 17:00 section 1). OWNER_OCCUPIED is withdrawn, and
 * the two places it could arrive are treated differently, on purpose:
 *
 * - In an ASSIGNMENT or OWNERSHIP body it is STILL ACCEPTED AND STILL IGNORED, every value,
 *   including OWNER_OCCUPIED.
 *
 *   REVERSED 23 November 2026 after an independent review, and the distinction is the point. I had
 *   made this refuse the withdrawn word by name, reasoning that "accepting an answer and dropping it
 *   tells them it was saved" - which is exactly right **on the Lease**, where the word CHOSE A
 *   BEHAVIOUR, and wrong here, where it has been accepted and ignored for every value since long
 *   before the ruling. Refusing it here fixes an older, unrelated grievance inside a money-lane
 *   change, and it costs: the live web app still sends it from the owner edit screen, and on the bulk
 *   path one withdrawn word would fail an assignment batch of **up to 500 Units** that succeeded
 *   yesterday. ADR-018's rule is the same accepted input, not only the same answer.
 *
 *   So the by-name refusal lives in LeaseValidation.ts alone, where the word used to decide
 *   something. It comes out of these bodies when the web app stops sending it, in one cutover.
 *
 * - In a list FILTER it is read (occupancyFilterSchema), as OCCUPIED: utils/occupancy.ts
 *   toOccupancy maps it, because a saved link asking for it has no narrower answer left and a 400 on
 *   a link somebody already holds buys nothing.
 */
/*
 * DEFINED IN CORE, imported here. The column is on core's `Ownership`, and core may not read pm -
 * the architecture gate refused the other direction by name. pm reading core is allowed (ADR-020).
 */
import { occupancyTypeSchema } from "@/validation/admin/unit/OwnershipValidation";

// Re-exported so the call sites that already name it here keep working.
export { occupancyTypeSchema };

/** Query filter only: the legacy words are mapped by toOccupancy, never refused. */
export const occupancyFilterSchema = z.enum([
  "OCCUPIED",
  "OWNER_OCCUPIED",
  "RENTAL",
  "VACANT",
]);

export const unitAssignmentUpsertSchema = z.object({
  ownerId: z.string().trim().min(1, "Owner is required"),
  /**
   * Ignored: Occupancy is derived from the Unit's active Lease. Accepted so older clients keep
   * working - including OWNER_OCCUPIED, which is withdrawn as a CONCEPT but was never acted on
   * here. The live web app still sends it; see the header.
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
  occupancyType: occupancyFilterSchema.optional(),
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
});

/** Owner money moves through a Cash & Bank Account: a Top-up lands in it, a Payout leaves it. */
const ownerMoneySchema = z.object({
  amount: z.coerce.number().positive("Amount must be positive"),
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
