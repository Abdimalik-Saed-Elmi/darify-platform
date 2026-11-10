/**
 * Golden-master hook for Phase 0 through step 9 WITH step 8, the combined hook the Brief 11 contract
 * leaves to integration (amendment 1, "Golden-master hooks"): steps 3 to 7 (scripts/phase0-through-step7.ts),
 * then the step 8 Management Mandate backfill, then the step 9 RentalProfile backfill, in order, as a
 * cutover would. GM_BEFORE_EXERCISE=scripts/phase0-through-step9-with-8.ts
 *
 * The two single-step hooks stay as they are (phase0-through-step8.ts, phase0-through-step9.ts): each
 * section's own evidence was taken with its own hook, and this one is their sum.
 */
import throughStep7 from "./phase0-through-step7";
import step8 from "./phase0-step8-mandate-up";
import step9 from "./phase0-step9-rental-profile-up";

export default async function hook(client: unknown) {
  await throughStep7(client);
  await step8(client);
  await step9(client);
}
