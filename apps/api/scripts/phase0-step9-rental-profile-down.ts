/**
 * Phase 0 step 9, DOWN: remove every RentalProfile (ADR-005). NOT run automatically.
 *
 * Before deleting, every Unit whose ADR-018 mirror columns differ from its profile gets the
 * profile's values written back (a raw update, so `updatedAt` is untouched). On a database where
 * the mirror was always written this repairs nothing, and the round trip is byte-identical.
 *
 * Usage (from the API root):
 *   npx ts-node -r tsconfig-paths/register scripts/phase0-step9-rental-profile-down.ts [--dry-run]   (or DRY_RUN=1)
 */
import "dotenv/config";
import { rentalProfilesDown, type BackfillDb } from "../src/business/pm/rental-profile/rental-profile-backfill";

export default async function hook(client: unknown): Promise<void> {
  await rentalProfilesDown(client as BackfillDb, { dryRun: false, log: (m) => console.log(`    ${m}`) });
}

if (require.main === module) {
  const dryRun = process.argv.includes("--dry-run") || process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";
  (async () => {
    const prisma = (await import("../src/lib/prisma")).default;
    try {
      const report = await rentalProfilesDown(prisma as unknown as BackfillDb, { dryRun, log: console.log });
      if (!dryRun) console.log(`deleted ${report.deleted} RentalProfiles`);
    } catch (e) {
      console.error(e);
      process.exitCode = 1;
    } finally {
      await prisma.$disconnect();
    }
  })();
}
