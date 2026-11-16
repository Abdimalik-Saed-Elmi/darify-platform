import { z } from "zod";

/**
 * An override is "a record with a reason and a date, never an edited plan" (the owner, PLATFORM.md
 * section 2), so the reason is required here and not optional-with-a-default: a default reason is a
 * way of having none.
 */
export const grantOverrideSchema = z
  .object({
    kind: z.enum(["discount_amount", "discount_percent", "extra_buildings"]),
    amount: z.coerce.number().min(0).optional(),
    percent: z.coerce.number().min(0).max(100).optional(),
    buildings: z.coerce.number().int().optional(),
    startsOn: z.string().datetime().optional(),
    endsOn: z.string().datetime().optional(),
    reason: z.string().trim().min(1).max(500),
  })
  .refine((v) => (v.kind === "discount_amount" ? typeof v.amount === "number" : true), { message: "A money discount needs an amount", path: ["amount"] })
  .refine((v) => (v.kind === "discount_percent" ? typeof v.percent === "number" : true), { message: "A percentage discount needs a percentage", path: ["percent"] })
  .refine((v) => (v.kind === "extra_buildings" ? typeof v.buildings === "number" : true), { message: "Extra buildings needs a number of buildings", path: ["buildings"] });

export const revokeOverrideSchema = z.object({
  reason: z.string().trim().min(1).max(500),
});
