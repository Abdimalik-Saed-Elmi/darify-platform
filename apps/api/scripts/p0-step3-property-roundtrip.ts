/**
 * Phase 0 step 3: proves the up/down pair on a real mongod, as a GM_BEFORE_EXERCISE hook.
 *
 * It snapshots every Building and Unit document (raw, every field), runs up, runs down, and asserts
 * the documents are byte-for-byte what they were and that no Property is left. Then it runs up again
 * and checks it, so the scenario that follows runs on stepped data, exactly as with the up hook alone.
 *
 *   GM_BEFORE_EXERCISE=scripts/p0-step3-property-roundtrip.ts npm run golden-master:run -- --from-seed <seed> --out <dir>
 */
import { runStep3Up } from "./p0-step3-property-up";
import { runStep3Down } from "./p0-step3-property-down";
import type { BackfillClient } from "../src/business/core/property/property-backfill";

type Raw = { $runCommandRaw(cmd: Record<string, unknown>): Promise<unknown> };

/** Every document of a collection, as stored, in _id order, serialised as Extended JSON-ish text. */
export async function rawDocuments(client: Raw, collection: string): Promise<string[]> {
  const out: string[] = [];
  let res = (await client.$runCommandRaw({ find: collection, filter: {}, sort: { _id: 1 }, batchSize: 1000 })) as {
    cursor: { id: unknown; firstBatch?: unknown[]; nextBatch?: unknown[] };
  };
  out.push(...(res.cursor.firstBatch ?? []).map((d) => JSON.stringify(d)));
  while (res.cursor.id && JSON.stringify(res.cursor.id) !== "0" && JSON.stringify(res.cursor.id) !== '{"$numberLong":"0"}') {
    res = (await client.$runCommandRaw({ getMore: res.cursor.id, collection, batchSize: 1000 })) as typeof res;
    out.push(...(res.cursor.nextBatch ?? []).map((d) => JSON.stringify(d)));
  }
  return out;
}

export async function assertSameDocuments(client: Raw, collection: string, before: string[]): Promise<void> {
  const after = await rawDocuments(client, collection);
  if (after.length !== before.length) throw new Error(`${collection}: ${before.length} documents before, ${after.length} after the round trip`);
  const diff = before.findIndex((d, i) => d !== after[i]);
  if (diff >= 0) throw new Error(`${collection}: document ${diff} differs after the round trip:\n  before ${before[diff]}\n  after  ${after[diff]}`);
}

export default async function roundTripHook(client: unknown): Promise<void> {
  const db = client as BackfillClient & Raw;
  const log = (m: string) => console.log(`  ${m}`);
  const buildings = await rawDocuments(db, "Building");
  const units = await rawDocuments(db, "Unit");
  log(`round trip: snapshot ${buildings.length} Buildings, ${units.length} Units`);
  let problems = await runStep3Up(db, { dryRun: false, log });
  if (problems.length) throw new Error(`step 3 up check failed: ${problems.join("; ")}`);
  await runStep3Down(db, { dryRun: false, log });
  await assertSameDocuments(db, "Building", buildings);
  await assertSameDocuments(db, "Unit", units);
  const left = await db.property.count();
  if (left) throw new Error(`round trip: ${left} Properties left after down`);
  log("round trip: Buildings and Units identical to the snapshot after up+down; no Property left");
  problems = await runStep3Up(db, { dryRun: false, log });
  if (problems.length) throw new Error(`step 3 up (second) check failed: ${problems.join("; ")}`);
}
