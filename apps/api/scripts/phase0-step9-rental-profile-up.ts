/**
 * Phase 0 step 9, UP: one RentalProfile per Unit (ADR-005). NOT run automatically. Additive only.
 * Run `npx prisma db push` first, so the pm_rental_profiles collection and its indexes exist.
 *
 * Copies the five rents, the Occupancy cache (`status`) and `serviceChargeOverride` of every Unit,
 * soft-deleted Units included (ADR-030), into a RentalProfile; writes nothing on Unit. Safe to
 * re-run: Units that already have a profile are skipped. It ends by checking the step's promise
 * (every Unit has exactly one profile, no orphan profile, every profile equals its Unit's mirror
 * columns) and exits 1 if any count is not zero.
 *
 * Usage (from the API root):
 *   npx ts-node -r tsconfig-paths/register scripts/phase0-step9-rental-profile-up.ts [--dry-run]   (or DRY_RUN=1)
 * Golden-master hook (steps 3 to 7, then 9): GM_BEFORE_EXERCISE=scripts/phase0-through-step9.ts
 */
import "dotenv/config";
import {
  backfillRentalProfiles,
  checkRentalProfiles,
  rentalProfileProblems,
  type BackfillDb,
} from "../src/business/pm/rental-profile/rental-profile-backfill";

export async function rentalProfileStepUp(db: BackfillDb, opts: { dryRun: boolean; log: (m: string) => void }): Promise<string[]> {
  await backfillRentalProfiles(db, opts);
  if (opts.dryRun) return [];
  const check = await checkRentalProfiles(db);
  const problems = rentalProfileProblems(check);
  opts.log(
    problems.length
      ? `CHECK FAILED: ${problems.join("; ")}`
      : `every Unit (${check.units.live} live, ${check.units.deleted} deleted) has exactly one RentalProfile (${check.profiles}), and every profile equals its Unit's mirror columns`,
  );
  return problems;
}

/** GM_BEFORE_EXERCISE hook: throws (failing the run) if the check finds anything. */
export default async function hook(client: unknown): Promise<void> {
  const problems = await rentalProfileStepUp(client as BackfillDb, { dryRun: false, log: (m) => console.log(`    ${m}`) });
  if (problems.length) throw new Error(`step 9 check failed: ${problems.join("; ")}`);
}

if (require.main === module) {
  const dryRun = process.argv.includes("--dry-run") || process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";
  (async () => {
    // Imported here, not at the top, so the golden-master hook uses only the harness's client.
    const prisma = (await import("../src/lib/prisma")).default;
    try {
      const problems = await rentalProfileStepUp(prisma as unknown as BackfillDb, { dryRun, log: console.log });
      if (problems.length) process.exitCode = 1;
    } catch (e) {
      console.error(e);
      process.exitCode = 1;
    } finally {
      await prisma.$disconnect();
    }
  })();
}
