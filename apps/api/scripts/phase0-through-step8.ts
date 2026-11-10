/**
 * Golden-master hook for Phase 0 at step 8: steps 3 to 7 (scripts/phase0-through-step7.ts), then the step 8
 * Management Mandate backfill, in order, as a cutover would. GM_BEFORE_EXERCISE=scripts/phase0-through-step8.ts
 * Brief 11 section 8; the orchestrator writes the combined step 8 + step 9 hook at integration.
 */
import throughStep7 from "./phase0-through-step7";
import step8 from "./phase0-step8-mandate-up";

export default async function hook(client: unknown) {
  await throughStep7(client);
  await step8(client);
}
