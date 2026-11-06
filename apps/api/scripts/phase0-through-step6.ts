/**
 * Golden-master hook for the stacked Phase 0 spike at step 6: runs the backfills of steps 5 and 6 in
 * order, as the cutover would. GM_BEFORE_EXERCISE=scripts/phase0-through-step6.ts
 */
import step5 from "./phase0-step5-person-up";
import step6 from "./phase0-step6-ownership-up";

export default async function hook(client: unknown) {
  await step5(client);
  await step6(client);
}
