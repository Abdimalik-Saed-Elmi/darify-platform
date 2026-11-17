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
 * So this is first-real-data gate G8, executable. Three steps, in this order, and it stops at the first
 * that cannot be completed honestly:
 *
 *   1. BACKFILL `isVoided`. The field exists only so the partial unique index can read liveness -
 *      MongoDB's `partialFilterExpression` accepts no `$ne`, so "status is not CANCELLED" cannot be
 *      expressed. On a database that predates the field every row defaults to `false`, cancelled ones
 *      included, and a cancelled bill would then go on blocking its own period for ever. This sets
 *      `isVoided: true` wherever the status is CANCELLED, and `false` wherever it is not, so the two
 *      agree before anything depends on them.
 *
 *   2. COUNT the duplicates. Not "check there are none" - count them, print them, and REFUSE if there
 *      are any. `createIndexes` would refuse anyway; this refuses with the list in hand, which is the
 *      difference between a gate and an error message.
 *
 *   3. CREATE the index, and say whether it was made or was already there.
 *
 * It never deletes, merges or cancels a bill. Deciding which of two bills for one month is the real one
 * is a conversation with the owner of the data, not a script's judgement - and the second one may
 * already be marked paid.
 *
 *   npx ts-node -P scripts/tsconfig.scripts.json scripts/utility-bill-index-up.ts
 *   npx ts-node -P scripts/tsconfig.scripts.json scripts/utility-bill-index-up.ts --count-only
 */
import { PrismaClient } from "@prisma/client";
import {
  countLiveBillDuplicates,
  ensureOneLiveBillPerUnitPeriodIndex,
  ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX,
  UTILITY_BILL_COLLECTION,
} from "../src/areas/utility/bill-index";

export async function utilityBillIndexUp(
  prisma: PrismaClient,
  opts: { countOnly?: boolean; log?: (s: string) => void } = {},
): Promise<{ voided: number; unvoided: number; duplicates: number; index: "CREATED" | "EXISTS" | "NOT CREATED" }> {
  const log = opts.log ?? ((s: string) => console.log(s));

  // ---- 1. the flag agrees with the status, before anything reads it
  const voided = await prisma.utilityBill.updateMany({
    where: { status: "CANCELLED", isVoided: false },
    data: { isVoided: true },
  });
  const unvoided = await prisma.utilityBill.updateMany({
    where: { status: { not: "CANCELLED" }, isVoided: true },
    data: { isVoided: false },
  });
  log(`isVoided set on ${voided.count} cancelled bill(s); cleared on ${unvoided.count} that are not cancelled.`);

  // ---- 2. the count, with the rows named
  const dupes = await countLiveBillDuplicates(prisma);
  if (dupes.length) {
    log(`REFUSED: ${dupes.length} unit-and-period(s) already carry more than one live bill.`);
    for (const d of dupes.slice(0, 50)) {
      log(`  unit ${d.unitId}  ${d.billingPeriodStart} .. ${d.billingPeriodEnd}  ${d.count} live bills`);
    }
    if (dupes.length > 50) log(`  … and ${dupes.length - 50} more`);
    log("");
    log("Each row is a unit billed twice for one period, so a tenant was asked for the same month twice,");
    log("and the second bill may already be marked paid. Decide with the owner of the data which bill is");
    log("the real one and cancel the rest - cancelling sets isVoided, which frees the period - then run");
    log("this again. Nothing here will choose for you, and the index is not created.");
    return { voided: voided.count, unvoided: unvoided.count, duplicates: dupes.length, index: "NOT CREATED" };
  }
  log("No unit-and-period carries more than one live bill.");

  if (opts.countOnly) {
    log("--count-only: the index was not created.");
    return { voided: voided.count, unvoided: unvoided.count, duplicates: 0, index: "NOT CREATED" };
  }

  // ---- 3. the index
  const index = await ensureOneLiveBillPerUnitPeriodIndex(prisma);
  log(`${ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX.name} on ${UTILITY_BILL_COLLECTION}: ${index}.`);
  return { voided: voided.count, unvoided: unvoided.count, duplicates: 0, index };
}

if (require.main === module) {
  const prisma = new PrismaClient();
  utilityBillIndexUp(prisma, { countOnly: process.argv.includes("--count-only") })
    .then((r) => {
      // A non-zero exit when it refused, so a cutover script cannot read past it.
      process.exitCode = r.duplicates > 0 ? 4 : 0;
    })
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
