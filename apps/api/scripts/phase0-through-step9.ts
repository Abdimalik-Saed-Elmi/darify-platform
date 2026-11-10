/**
 * Golden-master hook for Phase 0 step 9 on spike/b11-s7-step9: the cumulative hook of steps 3 to 7
 * (scripts/phase0-through-step7.ts), then the step 9 RentalProfile backfill. It does NOT import
 * step 8 (the Management Mandate, section 8 of Brief 11): the orchestrator writes the combined
 * hook at integration. GM_BEFORE_EXERCISE=scripts/phase0-through-step9.ts
 */
import throughStep7 from "./phase0-through-step7";
import step9 from "./phase0-step9-rental-profile-up";

export default async function hook(client: unknown) {
  await throughStep7(client);
  await step9(client);
}
