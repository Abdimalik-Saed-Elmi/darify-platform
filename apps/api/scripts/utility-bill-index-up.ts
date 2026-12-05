/**
 * ONE LIVE BILL PER UNIT AND PERIOD, UP. Not run automatically, and it refuses rather than forces.
 *
 * The owner, 17 November 2026, 05:30, on counting duplicates against real data:
 *
 *   "Seed it. But be clear with yourself about what that proves: it proves the index works and the
 *    planted failure bites. **It tells us nothing about a real client's data.** So the count against
 *    real data is a first-real-data gate, not a task… The index cannot be created on a database that
 *    already has duplicates, and the first time we meet one it will be somebody's live system."
 *
 * So this is first-real-data gate G8, executable. In this order, and it stops at the first step that
 * cannot be completed honestly:
 *
 *   1. COUNT the duplicate LIVE bills - a PURE READ (`countLiveBillDuplicates`), with liveness read
 *      from `status`, so it sees bills written before `isVoided` existed. Count them, print them, and
 *      REFUSE if there are any, having written nothing. `--count-only` stops here, also having written
 *      nothing: it used to run the backfill first, so "counting production" mutated production
 *      (ticket 81, F19; `scripts/m2/measure-count-only-is-read-only.ts` proves it both ways).
 *
 *   2. BACKFILL `isVoided` from `status` (`backfillIsVoided`): CANCELLED -> true, anything else ->
 *      false, INCLUDING bills that have no `isVoided` key at all - the arm F19 found missing. The field
 *      exists only so the partial unique index can read liveness (no `$ne` in a partial filter).
 *
 *   3. COUNT again through the index's OWN filter (`countIndexFilterDuplicates`): would
 *      `createIndexes` succeed? After step 2 it must agree with step 1; if it does not, refuse.
 *
 *   4. CREATE the index, and say whether it was made or was already there. If an index of this NAME
 *      with a DIFFERENT definition is there - the pre-ticket-81 one, filtering on the absent
 *      `isDeleted` - MongoDB refuses with 86 IndexKeySpecsConflict. This does not drop it for you:
 *      run `utility-bill-index-down.ts --to none` deliberately, then this again.
 *
 * It never deletes, merges or cancels a bill. Deciding which of two bills for one month is the real one
 * is a conversation with the owner of the data, not a script's judgement - and the second one may
 * already be marked paid.
 *
 *   npx ts-node -P scripts/tsconfig.scripts.json scripts/utility-bill-index-up.ts
 *   npx ts-node -P scripts/tsconfig.scripts.json scripts/utility-bill-index-up.ts --count-only
 *
 * Exit codes: 0 done (or counted clean), 4 REFUSED over duplicates, 5 an index of this name with
 * another definition is in the way, 1 an error.
 */
import { PrismaClient } from "@prisma/client";
import {
  backfillIsVoided,
  countBillsWithoutIsVoided,
  countIndexFilterDuplicates,
  countLiveBillDuplicates,
  ensureOneLiveBillPerUnitPeriodIndex,
  ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX,
  UTILITY_BILL_COLLECTION,
} from "../src/areas/utility/bill-index";

export type UtilityBillIndexUpResult = {
  /** bills with no usable `isVoided` when the run began (read before anything was written) */
  withoutIsVoided: number;
  voided: number;
  unvoided: number;
  legacy: number;
  duplicates: number;
  index: "CREATED" | "EXISTS" | "NOT CREATED" | "CONFLICT";
};

export async function utilityBillIndexUp(
  prisma: PrismaClient,
  opts: { countOnly?: boolean; log?: (s: string) => void } = {},
): Promise<UtilityBillIndexUpResult> {
  const log = opts.log ?? ((s: string) => console.log(s));
  const none = { voided: 0, unvoided: 0, legacy: 0 };

  // ---- 1. the count, a pure read, with the rows named
  const withoutIsVoided = await countBillsWithoutIsVoided(prisma);
  log(`${withoutIsVoided} bill(s) carry no isVoided (written before the field existed); judged by status.`);
  const dupes = await countLiveBillDuplicates(prisma);
  if (dupes.length) {
    log(`REFUSED: ${dupes.length} unit-and-period(s) already carry more than one live bill. Nothing was written.`);
    for (const d of dupes.slice(0, 50)) {
      log(`  unit ${d.unitId}  ${d.billingPeriodStart} .. ${d.billingPeriodEnd}  ${d.count} live bills`);
    }
    if (dupes.length > 50) log(`  … and ${dupes.length - 50} more`);
    log("");
    log("Each row is a unit billed twice for one period, so a tenant was asked for the same month twice,");
    log("and the second bill may already be marked paid. Decide with the owner of the data which bill is");
    log("the real one and cancel the rest - cancelling sets isVoided, which frees the period - then run");
    log("this again. Nothing here will choose for you, and the index is not created.");
    return { withoutIsVoided, ...none, duplicates: dupes.length, index: "NOT CREATED" };
  }
  log("No unit-and-period carries more than one live bill.");

  if (opts.countOnly) {
    log("--count-only: nothing was written, and the index was not created.");
    return { withoutIsVoided, ...none, duplicates: 0, index: "NOT CREATED" };
  }

  // ---- 2. the flag agrees with the status, legacy bills included
  const filled = await backfillIsVoided(prisma);
  log(
    `isVoided written on ${filled.legacy} bill(s) that had none; set on ${filled.voided} cancelled bill(s); ` +
      `cleared on ${filled.unvoided} that are not cancelled.`,
  );

  // ---- 3. would the index accept the collection? Its own filter, so the two cannot drift.
  const byIndex = await countIndexFilterDuplicates(prisma);
  if (byIndex.length) {
    log(`REFUSED: after the backfill the index's own filter still finds ${byIndex.length} duplicate group(s),`);
    log("which the live count did not. The two questions disagree; that is a defect to read, not to force.");
    return { withoutIsVoided, ...filled, duplicates: byIndex.length, index: "NOT CREATED" };
  }

  // ---- 4. the index
  try {
    const index = await ensureOneLiveBillPerUnitPeriodIndex(prisma);
    log(`${ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX.name} on ${UTILITY_BILL_COLLECTION}: ${index}.`);
    return { withoutIsVoided, ...filled, duplicates: 0, index };
  } catch (e) {
    if (!/IndexKeySpecsConflict|same name as the requested index/.test(String((e as Error).message))) throw e;
    log(`NOT CREATED: an index named ${ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX.name} with ANOTHER definition is in place`);
    log("(86 IndexKeySpecsConflict) - the pre-ticket-81 one, which guards nothing. Drop it deliberately with");
    log("  npx ts-node -P scripts/tsconfig.scripts.json scripts/utility-bill-index-down.ts --to none");
    log("and run this again. utility-bill-index-down.ts --to previous is the way back.");
    return { withoutIsVoided, ...filled, duplicates: 0, index: "CONFLICT" };
  }
}

if (require.main === module) {
  const prisma = new PrismaClient();
  utilityBillIndexUp(prisma, { countOnly: process.argv.includes("--count-only") })
    .then((r) => {
      // A non-zero exit when it refused, so a cutover script cannot read past it.
      process.exitCode = r.duplicates > 0 ? 4 : r.index === "CONFLICT" ? 5 : 0;
    })
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
