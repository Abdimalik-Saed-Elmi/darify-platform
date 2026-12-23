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
 *   1. READ, and only read: bills with no boolean `isVoided`; the flags that disagree with `status`
 *      (what step 2 would correct, shown BEFORE it does); whether an index of this name is already
 *      there and is this definition; and the TOTAL of duplicate LIVE bills (`countLiveBillDuplicates`,
 *      liveness read from `status`, so bills written before `isVoided` existed are seen; never
 *      truncated - a `$facet` carries the total beside a 50-row sample). REFUSE if there are
 *      duplicates, having written nothing. If the PRE-81 index is in place, stop with CONFLICT (exit
 *      5) - also having written nothing. `--count-only` stops here, also having written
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
 *   4. CREATE the index, and say whether it was made or was already there. The pre-81 index was
 *      already caught by step 1's read; 86 IndexKeySpecsConflict is still caught here as a second
 *      line, for an index that appears between the read and the write. This never drops an index for
 *      you: run `utility-bill-index-down.ts --to none` deliberately, then this again.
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
  countFlagsDisagreeingWithStatus,
  countLiveBillDuplicates,
  ensureOneLiveBillPerUnitPeriodIndex,
  inspectOneLiveBillIndex,
  ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX,
  UTILITY_BILL_COLLECTION,
} from "../src/business/utility/bill-index";

export type UtilityBillIndexUpResult = {
  /** bills whose `isVoided` is not a boolean when the run began (read before anything was written) */
  withoutIsVoided: number;
  /** read before anything was written: what the backfill would correct (see countFlagsDisagreeingWithStatus) */
  cancelledNotVoided: number;
  liveNotUnvoided: number;
  /** read before anything was written: an index of this name, and whether it is this definition */
  existingIndex: "ABSENT" | "CURRENT" | "OTHER";
  voided: number;
  unvoided: number;
  legacy: number;
  /** the TOTAL number of duplicate unit-and-period groups - never a truncated row count */
  duplicates: number;
  index: "CREATED" | "EXISTS" | "NOT CREATED" | "CONFLICT";
};

export async function utilityBillIndexUp(
  prisma: PrismaClient,
  opts: { countOnly?: boolean; log?: (s: string) => void } = {},
): Promise<UtilityBillIndexUpResult> {
  const log = opts.log ?? ((s: string) => console.log(s));
  const none = { voided: 0, unvoided: 0, legacy: 0 };

  // ---- 1. READS ONLY, all of them before any write: the flags, the existing index, the duplicates
  const withoutIsVoided = await countBillsWithoutIsVoided(prisma);
  const { cancelledNotVoided, liveNotUnvoided } = await countFlagsDisagreeingWithStatus(prisma);
  const existingIndex = await inspectOneLiveBillIndex(prisma);
  const read = { withoutIsVoided, cancelledNotVoided, liveNotUnvoided, existingIndex };
  log(`${withoutIsVoided} bill(s) have no boolean isVoided (absent, null or another type); judged by status.`);
  log(
    `Flags that disagree with status, BEFORE any correction: ${cancelledNotVoided} CANCELLED bill(s) not marked voided; ` +
      `${liveNotUnvoided} bill(s) not CANCELLED and not marked unvoided (both include bills with no boolean flag).`,
  );
  log(`${ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX.name}: ${existingIndex}.`);

  const dupes = await countLiveBillDuplicates(prisma);
  if (dupes.total) {
    log(`REFUSED: ${dupes.total} unit-and-period(s) already carry more than one live bill. Nothing was written.`);
    for (const d of dupes.sample) {
      log(`  unit ${d.unitId}  ${d.billingPeriodStart} .. ${d.billingPeriodEnd}  ${d.count} live bills`);
    }
    if (dupes.total > dupes.sample.length) log(`  … and ${dupes.total - dupes.sample.length} more`);
    log("");
    log("Each row is a unit billed twice for one period, so a tenant was asked for the same month twice,");
    log("and the second bill may already be marked paid. Decide with the owner of the data which bill is");
    log("the real one and cancel the rest - cancelling sets isVoided, which frees the period - then run");
    log("this again. Nothing here will choose for you, and the index is not created.");
    return { ...read, ...none, duplicates: dupes.total, index: "NOT CREATED" };
  }
  log("No unit-and-period carries more than one live bill.");

  if (opts.countOnly) {
    log("--count-only: nothing was written, and the index was not created.");
    return { ...read, ...none, duplicates: 0, index: "NOT CREATED" };
  }

  // ---- the pre-81 index stops the run HERE, before the backfill writes a single bill. It used to be
  // met only at createIndexes, after the backfill - and the down script restores the index, not the
  // bills, so that first real run could not be fully undone.
  if (existingIndex === "OTHER") {
    log(`CONFLICT: an index named ${ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX.name} with ANOTHER definition is in place -`);
    log("the pre-ticket-81 one, which guards nothing; createIndexes would refuse with 86 IndexKeySpecsConflict.");
    log("Nothing was written. Drop it deliberately with");
    log("  npx ts-node -P scripts/tsconfig.scripts.json scripts/utility-bill-index-down.ts --to none");
    log("and run this again. utility-bill-index-down.ts --to previous is the way back.");
    return { ...read, ...none, duplicates: 0, index: "CONFLICT" };
  }

  // ---- 2. the flag agrees with the status, legacy bills included
  const filled = await backfillIsVoided(prisma);
  log(
    `isVoided written on ${filled.legacy} bill(s) that had no boolean flag; set on ${filled.voided} cancelled bill(s); ` +
      `cleared on ${filled.unvoided} that are not cancelled.`,
  );

  // ---- 3. would the index accept the collection? Its own filter, so the two cannot drift.
  const byIndex = await countIndexFilterDuplicates(prisma);
  if (byIndex.total) {
    log(`REFUSED: after the backfill the index's own filter still finds ${byIndex.total} duplicate group(s),`);
    log("which the live count did not. The two questions disagree; that is a defect to read, not to force.");
    return { ...read, ...filled, duplicates: byIndex.total, index: "NOT CREATED" };
  }

  // ---- 4. the index. The 86 catch stays as a second line: an index could appear between the read and here.
  try {
    const index = await ensureOneLiveBillPerUnitPeriodIndex(prisma);
    log(`${ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX.name} on ${UTILITY_BILL_COLLECTION}: ${index}.`);
    return { ...read, ...filled, duplicates: 0, index };
  } catch (e) {
    if (!/IndexKeySpecsConflict|same name as the requested index/.test(String((e as Error).message))) throw e;
    log(`CONFLICT at createIndexes (86), AFTER the backfill wrote: an index of this name appeared since the read.`);
    log("Drop it deliberately with utility-bill-index-down.ts --to none and run this again.");
    return { ...read, ...filled, duplicates: 0, index: "CONFLICT" };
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
