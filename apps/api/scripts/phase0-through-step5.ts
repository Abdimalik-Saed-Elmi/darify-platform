/**
 * Golden-master hook for the Phase 0 rehearsal (spike/p0-boundaries-rehearsal) at step 5: runs the
 * backfills of steps 3, 4 and 5 in order, as the cutover would.
 * GM_BEFORE_EXERCISE=scripts/phase0-through-step5.ts
 */
import step3and4 from "./p0-step4-address-hook";
import step5 from "./phase0-step5-person-up";

export default async function hook(client: unknown) {
  await step3and4(client);
  await step5(client);
}
