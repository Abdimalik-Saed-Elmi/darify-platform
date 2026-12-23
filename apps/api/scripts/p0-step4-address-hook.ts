/**
 * GM_BEFORE_EXERCISE hook for the step 4 branch (stacked on step 3). On the seed saved with the base
 * code it runs step 3 up and then step 4 up, each with its check, as the cutover would.
 *
 *   GM_BEFORE_EXERCISE=scripts/p0-step4-address-hook.ts npm run golden-master:run -- --from-seed <seed> --out <dir>
 *
 * Optional proofs, each set to 1:
 * - GM_STEP4_ROUNDTRIP: after step 4 up, run step 4 down, assert every Building document is
 *   byte-identical to its snapshot from before step 4 up and no Address is left, then step 4 up again.
 * - GM_STEP4_SCRAMBLE_OLD: after the backfill, overwrite the OLD address fields of every Building
 *   (raw, bypassing the app). Repointed readers still answer from the Address, so outputs that show
 *   a Building address stay identical. Proves those readers no longer read the old fields.
 * - GM_STEP4_SCRAMBLE_ADDRESS: overwrite the ADDRESS records instead. Outputs that show a Building
 *   address must now differ. Proves the golden master sees those fields at all.
 * The scramble runs are proofs only: the check is skipped for them and they are not the gate.
 */
import step3Up from "./p0-step3-property-up";
import { runStep4Up } from "./p0-step4-address-up";
import { runStep4Down } from "./p0-step4-address-down";
import { assertSameDocuments, rawDocuments } from "./p0-step3-property-roundtrip";
import type { BackfillClient } from "../src/business/core/property/property-backfill";

type Raw = { $runCommandRaw(cmd: Record<string, unknown>): Promise<unknown> };

const SCRAMBLED = "SCRAMBLED";

async function scramble(db: Raw, collection: string, fields: string[], log: (m: string) => void) {
  const set = Object.fromEntries(fields.map((f) => [f, SCRAMBLED]));
  await db.$runCommandRaw({ update: collection, updates: [{ q: {}, u: { $set: set }, multi: true }] });
  log(`proof: raw $set ${fields.join(", ")} = "${SCRAMBLED}" on every ${collection} document`);
}

export default async function step4Hook(client: unknown): Promise<void> {
  const db = client as BackfillClient & Raw;
  const log = (m: string) => console.log(`  ${m}`);
  await step3Up(client);
  const roundTrip = process.env.GM_STEP4_ROUNDTRIP === "1";
  const before = roundTrip ? await rawDocuments(db, "Building") : [];
  let problems = await runStep4Up(db, { dryRun: false, log });
  if (problems.length) throw new Error(`step 4 check failed: ${problems.join("; ")}`);
  if (roundTrip) {
    await runStep4Down(db, { dryRun: false, log });
    await assertSameDocuments(db, "Building", before);
    const left = await db.address.count();
    if (left) throw new Error(`round trip: ${left} Addresses left after down`);
    log(`round trip: ${before.length} Buildings identical to the snapshot after step 4 up+down; no Address left`);
    problems = await runStep4Up(db, { dryRun: false, log });
    if (problems.length) throw new Error(`step 4 check (second up) failed: ${problems.join("; ")}`);
  }
  if (process.env.GM_STEP4_SCRAMBLE_OLD === "1") {
    await scramble(db, "Building", ["location", "address", "streetAddress", "city", "state", "postalCode", "country"], log);
  }
  if (process.env.GM_STEP4_SCRAMBLE_ADDRESS === "1") {
    await scramble(db, "core_addresses", ["locality", "line", "street", "city", "state", "postalCode", "country"], log);
  }
}
