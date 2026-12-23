import { z } from "zod";
import { quotaBasisPointsField } from "@/business/core/quota.validation";
import { recordIdPattern } from "@/utils/record-id";
/*
 * THE SCHEMA OWNS ITS OWN LIST OF BASIS NAMES, and does not import it from the assoc area.
 *
 * This read `import { QUOTA_BASES } from "@/business/assoc/quota-basis"` for one afternoon, and
 * module-switch-proof.test.ts caught it: a static scan there refuses any file outside the switched
 * route files, the handover and the Unit's history from importing assoc or sales code, so that a
 * company without the module cannot reach it by another path. A three-string constant in a zod enum
 * is harmless at runtime - the guard's own "every route refused when off, no model touched" cases
 * stayed green - but widening a guard for a convenience import is how a guard stops being one.
 *
 * So the dependency is inverted and `quota-basis-names.test.ts` holds the two lists to each other,
 * which is the pattern harness/catch-up-labels.mjs already uses for the two catch-up label maps:
 * compare membership, not text, and fail when one side gains a name the other does not have.
 */
export const QUOTA_BASIS_NAMES = ["AREA", "EQUAL", "VALUE"] as const;

const objectId = (label: string) => z.string().trim().regex(recordIdPattern(/^[a-f0-9]{24}$/i), `${label} must be a valid id`);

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
   *
   * `.min(1)`, 18 November 2026 (the quota tool, stage one, item 4): THE SCHEMA NOW SAYS WHAT THE
   * SERVICE DOES. It said `.min(0)` and the service refuses `< 1`, so a zero parsed here and was
   * refused one layer down - the schema promised something the system would not do. Where the two
   * disagree the service wins, so the bound moved to the service's. This does NOT settle whether a
   * Unit may hold no share: that is still the owner's question (TO-OWNER), and if he rules that it
   * may, `quotaScheduleFailures` changes first and this bound follows it. Exported as one object so
   * the building attachment uses the same bound rather than a copy of it.
   */
  // The bound itself is written ONCE, in core, and the handover door imports the same field (the
  // review, 18 November 2026: the handover had been given its own typed-out copy of `.min(1)`).
  basisPoints: quotaBasisPointsField,
});
export const quotaLineSchema = quota;

/*
 * THE QUOTA TOOL, STAGE ONE (the owner, 18 November 2026): "Never ask a person for a percentage. Ask
 * for the thing the percentage is computed from." A schedule given by its BASIS:
 *   - AREA:  list the Units; each one's recorded size is read by the service. No number is typed.
 *   - EQUAL: list the Units. No number is typed.
 *   - VALUE: list the Units, each with the `value` a person typed (more than zero).
 * Unknown keys are refused, never ignored: a mistyped field must not look saved. The service holds
 * the same rules (a background caller does not pass through here).
 */
export const quotaBasisSchema = z
  .object({
    basis: z.enum(QUOTA_BASIS_NAMES),
    units: z
      .array(z.object({ unitId: objectId("Unit"), value: z.number().finite().positive("A value must be more than zero").optional() }).strict())
      .min(1, "List every Unit of the Association"),
  })
  .strict()
  .superRefine((b, ctx) => {
    b.units.forEach((u, i) => {
      if (b.basis === "VALUE" && u.value === undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["units", i, "value"], message: "Type a value for every Unit" });
      if (b.basis !== "VALUE" && u.value !== undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["units", i, "value"], message: "A value is typed only on the VALUE basis" });
    });
  });

/** The schedule is given one way: as figures (`quotas`) or by a basis (`quotaBasis`). */
const oneSchedule = (b: { quotas?: unknown[]; quotaBasis?: unknown }) => ((b.quotas?.length ?? 0) > 0) !== (b.quotaBasis !== undefined);
const ONE_SCHEDULE = { message: "Give the quota schedule by a basis (quotaBasis) or as figures (quotas): one of the two", path: ["quotas"] };

const periodApportionment = z.enum(["WHOLE_PERIOD", "PRO_RATA"]);

export const associationCreateSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(200),
  propertyId: objectId("Property").optional().nullable(),
  periodApportionment: periodApportionment.optional(),
  moneyAccountId: objectId("Money account").optional().nullable(),
  /** The day the Units join and the first quota schedule takes effect. */
  effectiveFrom: z.coerce.date(),
  quotas: z.array(quota).optional(),
  quotaBasis: quotaBasisSchema.optional(),
}).refine(oneSchedule, ONE_SCHEDULE);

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
  quotas: z.array(quota).optional(),
  /** ... or the same schedule by its basis; `units` names every Unit in the Association from effectiveFrom. */
  quotaBasis: quotaBasisSchema.optional(),
}).refine(oneSchedule, ONE_SCHEDULE);

/**
 * POST /associations/quota-preview: computes, saves nothing. `associationId` for an existing
 * Association (with the `attach` / `detach` the save would carry); left out for one not yet created.
 */
export const quotaPreviewSchema = z
  .object({
    associationId: objectId("Association").optional(),
    attach: z.array(objectId("Unit")).optional(),
    detach: z.array(objectId("Unit")).optional(),
    quotaBasis: quotaBasisSchema,
  })
  .strict();

export const asOfQuerySchema = z.object({ asOf: z.coerce.date().optional() });

export const periodQuerySchema = z
  .object({ periodStart: z.coerce.date(), periodEnd: z.coerce.date() })
  .refine((q) => q.periodEnd.getTime() >= q.periodStart.getTime(), { message: "periodEnd must not be before periodStart" });
