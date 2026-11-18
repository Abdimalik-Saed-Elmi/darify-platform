import { z } from "zod";

const objectId = (label: string) => z.string().trim().regex(/^[a-f0-9]{24}$/i, `${label} must be a valid id`);

const quota = z.object({
  unitId: objectId("Unit"),
  /*
   * Participation Quota in basis points (10000 = 100%). The service checks the SUM.
   *
   * `.min(0)` added 17 November 2026, from his ruling "every money and quantity input gets a
   * minimum". It is DEFENCE IN DEPTH at the edge, and that is all it is.
   *
   * WHAT IS TRUE: the sum check alone would pass a negative share - -2000 and 12000 sum to exactly
   * 10000 - which is the owner's point and the reason a bound belongs here.
   *
   * WHAT I GOT WRONG, corrected 18 November 2026: I wrote that a negative quota "passed every check
   * there was". It did not. `quotaScheduleFailures` refuses `basisPoints < 1` and has since the
   * file's first commit (83201f1, 7 November), so the service already refused this pair - with two
   * failures, one per unit. Proved by running the owner's pair through the rule, not by reading it.
   *
   * ZERO IS A CONTRADICTION, NOT A DECISION: this said "zero is allowed: a unit may hold no share",
   * and the service refuses zero by the same `< 1`. The service wins, so zero is refused in practice
   * and the sentence was false. Whether a Unit in an Association may hold no share is a business
   * question about other people's money, so it is in TO-OWNER rather than settled here.
   *
   * No upper bound here, deliberately - the service's range rule carries it, and a second rule in
   * two places is how they drift apart.
   */
  basisPoints: z.number().int("Quota must be a whole number of basis points").min(0, "A quota cannot be negative"),
});

const periodApportionment = z.enum(["WHOLE_PERIOD", "PRO_RATA"]);

export const associationCreateSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(200),
  propertyId: objectId("Property").optional().nullable(),
  periodApportionment: periodApportionment.optional(),
  moneyAccountId: objectId("Money account").optional().nullable(),
  /** The day the Units join and the first quota schedule takes effect. */
  effectiveFrom: z.coerce.date(),
  quotas: z.array(quota).min(1, "At least one Unit with its quota is required"),
});

export const associationUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    propertyId: objectId("Property").optional().nullable(),
    periodApportionment: periodApportionment.optional(),
    moneyAccountId: objectId("Money account").optional().nullable(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, { message: "At least one field is required" });

export const membershipChangeSchema = z.object({
  effectiveFrom: z.coerce.date(),
  attach: z.array(objectId("Unit")).optional(),
  detach: z.array(objectId("Unit")).optional(),
  /** The complete new schedule for every Unit in the Association from effectiveFrom. */
  quotas: z.array(quota).min(1, "The new quota schedule is required"),
});

export const asOfQuerySchema = z.object({ asOf: z.coerce.date().optional() });

export const periodQuerySchema = z
  .object({ periodStart: z.coerce.date(), periodEnd: z.coerce.date() })
  .refine((q) => q.periodEnd.getTime() >= q.periodStart.getTime(), { message: "periodEnd must not be before periodStart" });
