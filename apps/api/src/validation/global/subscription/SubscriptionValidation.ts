import { z } from "zod";

const featureValueSchema = z.object({
  featureKey: z.string().trim().min(1),
  valueType: z.enum(["BOOLEAN", "NUMBER", "TEXT", "CURRENCY", "UNLIMITED"]),
  value: z.string().trim().min(1),
});

/**
 * PLANS AS DATA (the owner, PLATFORM.md sections 2 and 3).
 *
 * `maxUnits` left this schema on 16 November 2026: "Units are free, and they are never counted for
 * money... Buildings are the only thing that is counted." `pricePerExtraBuilding` arrived with the
 * same ruling, because an allowance without a price for going over it is not a plan.
 *
 * -1 is the stored "unlimited" for an allowance. No screen prints it (section 3: "no screen ever
 * prints a negative number as a limit. Unlimited is the word Unlimited"), and nothing below -1 is
 * accepted, so a stray -5 cannot become a silent synonym.
 */
const allowance = z.coerce.number().int().min(-1);

export const createPlanSchema = z.object({
  name: z.string().trim().min(1).max(100),
  monthlyPrice: z.coerce.number().min(0),
  setupPrice: z.coerce.number().min(0),
  pricePerExtraBuilding: z.coerce.number().min(0).default(0),
  maxBuildings: allowance,
  maxStaffUsers: allowance,
  sortOrder: z.coerce.number().int().optional(),
  reason: z.string().trim().min(1).max(500).optional(),
  features: z.array(featureValueSchema).optional(),
});

/** The name and the order only: a price change is its own route, because it is a new version. */
export const updatePlanSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  sortOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

/** A price change. The reason is required, like every other decision that moves money. */
export const changePricingSchema = z.object({
  monthlyPrice: z.coerce.number().min(0),
  setupPrice: z.coerce.number().min(0),
  pricePerExtraBuilding: z.coerce.number().min(0),
  maxBuildings: allowance,
  maxStaffUsers: allowance,
  effectiveFrom: z.string().datetime().optional(),
  reason: z.string().trim().min(1).max(500),
});

/** Moving one company onto another version of its own plan. */
export const movePlanVersionSchema = z.object({
  planVersionId: z.string().trim().min(1),
  reason: z.string().trim().min(1).max(500),
});

export const createFeatureDefSchema = z.object({
  featureKey: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9_]+$/, "Use lowercase letters, numbers, underscores"),
  label: z.string().trim().min(1).max(200),
  sortOrder: z.coerce.number().int().optional(),
});

export const updateFeatureDefSchema = z.object({
  label: z.string().trim().min(1).max(200).optional(),
  sortOrder: z.coerce.number().int().optional(),
});

export const bulkPlanFeaturesSchema = z.object({
  features: z.array(featureValueSchema).min(1),
});

export const assignPlanSchema = z.object({
  planId: z.string().trim().min(1),
  startDate: z.coerce.date().optional(),
  promoCode: z.string().trim().optional(),
});

export const extendMembershipSchema = z.object({
  months: z.coerce.number().int().min(1).max(24).optional().default(1),
  planId: z.string().trim().optional(),
});

export const oneTimePaymentSchema = z.object({
  amount: z.coerce.number().positive(),
  notes: z.string().trim().optional(),
  promoCodeId: z.string().trim().optional(),
  markPaid: z.boolean().optional().default(true),
});

export const paySubscriptionWaafiSchema = z.object({
  phone: z.string().trim().min(5),
  promoCodeId: z.string().trim().optional(),
});

export const paymentsListSchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  companyId: z.string().trim().optional(),
  type: z.enum(["SUBSCRIPTION", "SETUP", "ONE_TIME", "ADD_ON"]).optional(),
  status: z.enum(["PENDING", "PAID", "FAILED", "CANCELLED"]).optional(),
  method: z.enum(["MANUAL", "WAAFIPAY", "OTHER"]).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

export const createPromoCodeSchema = z.object({
  code: z.string().trim().min(2).max(40),
  discountType: z.enum(["PERCENTAGE", "FIXED"]),
  discountValue: z.coerce.number().positive(),
  scope: z.enum(["ALL", "COMPANY_LIST"]).optional(),
  companyIds: z.array(z.string().trim()).optional(),
  maxRedemptions: z.coerce.number().int().positive().nullable().optional(),
  expiresAt: z.coerce.date().nullable().optional(),
});

export const updatePromoCodeSchema = createPromoCodeSchema.partial().extend({
  isActive: z.boolean().optional(),
});

export const applyPromoSchema = z.object({
  companyId: z.string().trim().min(1),
  amount: z.coerce.number().positive(),
});

export const billingSettingsSchema = z.object({
  autoDisableOnExpiry: z.boolean().optional(),
  expiringSoonDays: z.coerce.number().int().min(1).max(90).optional(),
});
