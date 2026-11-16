import { z } from "zod";

const objectId = (label: string) => z.string().trim().regex(/^[a-f0-9]{24}$/i, `${label} must be a valid id`);

const quota = z.object({
  unitId: objectId("Unit"),
  /*
   * Participation Quota in basis points (10000 = 100%). The service checks the SUM.
   *
   * `.min(0)` added 17 November 2026, from his ruling "every money and quantity input gets a
   * minimum". This had `.int()` and no lower bound - the exact shape of `extra_buildings: -6`, which
   * charged 180 on a 100 plan and could ask a client's phone for 12,060. A negative quota gives a
   * unit a NEGATIVE share of the association's money, and the sum check does not catch it: -2000 and
   * 12000 sum to 10000 and pass, leaving one owner owed money by every levy and another paying for
   * them. This is other people's money, so it is the one on this list that mattered most.
   *
   * Zero is allowed: a unit may hold no share. No upper bound here, deliberately - a single quota
   * above 10000 is caught by the sum, and a second rule in two places is how they drift apart.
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
