import { z } from "zod";

const objectId = (label: string) => z.string().trim().regex(/^[a-f0-9]{24}$/i, `${label} must be a valid id`);

const quota = z.object({
  unitId: objectId("Unit"),
  /** Participation Quota in basis points (10000 = 100%). The service checks the sum. */
  basisPoints: z.number().int("Quota must be a whole number of basis points"),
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
