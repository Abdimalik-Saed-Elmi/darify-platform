/**
 * Golden-master hook for the stacked Phase 0 spike at step 7: runs the backfills of steps 5, 6 and 7
 * in order, as the cutover would. On the rehearsal (spike/p0-boundaries-rehearsal) it runs steps 3
 * and 4 first, so the hook is cumulative from step 3. GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts
 */
import step3and4 from "./p0-step4-address-hook";
import step5 from "./phase0-step5-person-up";
import step6 from "./phase0-step6-ownership-up";
import step7 from "./phase0-step7-unit-history-up";

export default async function hook(client: unknown) {
  await step3and4(client);
  await step5(client);
  await step6(client);
  await step7(client);
}
