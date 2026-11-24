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
    // `.min(0)` added 17 November 2026, after the sixth ledger verdict on the charge path FAILED on
    // its absence. `amount` and `percent` above both had it; this did not, and the asymmetry was the
    // whole defect: `buildings: -6` was accepted with a 201 and a company holding 3 buildings was
    // charged for 4 over its allowance - 180 a month against a 100 plan, 12,060 for `-600`. Zero is
    // still allowed through here on purpose, so that `grantOverride`'s own clearer message ("Zero
    // extra buildings is not an override") is the one a person reads.
    buildings: z.coerce.number().int().min(0).optional(),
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
