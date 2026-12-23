import { z } from "zod";

/**
 * THE ONE LOWER BOUND ON A TYPED PARTICIPATION QUOTA, for every request schema that carries one
 * (the review of the quota tool, 18 November 2026).
 *
 * Four doors take a quota in basis points: association create, the membership change, the building
 * tick, and the unit handover. Each once typed its own bound, and that is how they came apart: two
 * said `.min(0)`, one said nothing at all, and the service (`quotaScheduleFailures`,
 * src/business/assoc/quota-rules.ts) refused anything below 1 the whole time. Now all four use THIS
 * field, so the bound is written once.
 *
 * WHY IT LIVES IN CORE. The handover door (src/validation/admin/unit/UnitHandoverValidation.ts) is
 * core, and core may not read assoc: the architecture test refused the handover importing the
 * association's schema, and the rule was not widened for it. Association code may read core, so the
 * field sits here and both sides import it. Core already carries a quota line on the handover
 * (`HandoverTargetRef.quotas`, unit-handover.ts); this is that line's bound, not a new concept.
 *
 * WHAT IT IS NOT. It does not settle whether a Unit may hold no share: that is the owner's open
 * question. The service's rule is the rule; this is the same refusal at the edge, in the request's
 * own words. If he rules a zero share is allowed, `quotaScheduleFailures` changes first and this
 * follows it (quota-lower-bound.test.ts holds every door to the service's answer and fails if either
 * side moves alone). No upper bound here, deliberately: the service's range rule carries it.
 */
export const quotaBasisPointsField = z
  .number()
  .int("Quota must be a whole number of basis points")
  .min(1, "A quota cannot be negative or zero: the smallest is 1 basis point (0.01%)");
