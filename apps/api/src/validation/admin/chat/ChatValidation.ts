import { z } from "zod";

const TIME_RANGE_VALUES = [
  "today",
  "yesterday",
  "this_week",
  "last_week",
  "this_month",
  "last_month",
  "custom",
] as const;

const INTENT_VALUES = [
  "sales_summary",
  "top_products",
  "top_property_owners",
  "inventory_alerts",
  "recent_transactions",
  "revenue_breakdown",
] as const;

export const chatMessageSchema = z.object({
  message: z.string().trim().min(2).max(1500),
  context: z
    .object({
      timezone: z.string().trim().min(2).max(80).optional(),
      buildingId: z.string().trim().min(1).max(64).optional(),
      branchId: z.string().trim().min(1).max(64).optional(),
    })
    .optional(),
});

const filtersSchema = z
  .object({
    buildingId: z.string().trim().min(1).max(64).optional(),
    branchId: z.string().trim().min(1).max(64).optional(),
    paymentMethod: z.string().trim().min(1).max(30).optional(),
    status: z.string().trim().min(1).max(30).optional(),
    locationKind: z.enum(["RETAIL", "WAREHOUSE"]).optional(),
    warehouseId: z.string().trim().min(1).max(64).optional(),
  })
  .default({});

export const aiQueryPlanSchema = z
  .object({
    intent: z.enum(INTENT_VALUES),
    timeRange: z
      .object({
        type: z.enum(TIME_RANGE_VALUES),
        from: z.string().datetime().optional(),
        to: z.string().datetime().optional(),
      })
      .superRefine((value, ctx) => {
        if (value.type === "custom" && (!value.from || !value.to)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Custom time range requires both from and to",
          });
        }
      }),
    filters: filtersSchema,
    limit: z.number().int().min(1).max(100).default(5),
    groupBy: z.enum(["day", "week", "month"]).optional(),
  })
  .strict();

export type ChatMessageInput = z.infer<typeof chatMessageSchema>;
export type AIQueryPlan = z.infer<typeof aiQueryPlanSchema>;
