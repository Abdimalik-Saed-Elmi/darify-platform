/**
 * Golden-master hook for the stacked Phase 0 spike at step 7: runs the backfills of steps 5, 6 and 7
 * in order, as the cutover would. GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts
 */
import step5 from "./phase0-step5-person-up";
import step6 from "./phase0-step6-ownership-up";
import step7 from "./phase0-step7-unit-history-up";

export default async function hook(client: unknown) {
  await step5(client);
  await step6(client);
  await step7(client);
}
