/**
 * Phase 0 step 7, DOWN: undoes scripts/phase0-step7-unit-history-up.ts by deleting every
 * core_unit_events row. Unit Events are never deleted by the application; this is the migration's
 * reversal, run BEFORE reverting the step 7 schema commit, together with the code that writes them.
 *
 * Usage: npx ts-node -r tsconfig-paths/register scripts/phase0-step7-unit-history-down.ts [--dry-run]  (or DRY_RUN=1)
 */
import "dotenv/config";
import type { PrismaClient } from "@prisma/client";

type Db = Pick<PrismaClient, "$runCommandRaw" | "unitEvent">;

export async function unitHistoryDown(db: Db, opts: { dryRun: boolean; log: (m: string) => void }) {
  const n = await db.unitEvent.count();
  opts.log(`${opts.dryRun ? "[dry run] " : ""}step 7 down: ${n} Unit Events to delete`);
  if (opts.dryRun) return;
  await db.$runCommandRaw({ delete: "core_unit_events", deletes: [{ q: {}, limit: 0 }] });
}

export default async function hook(client: unknown) {
  await unitHistoryDown(client as Db, { dryRun: false, log: (m) => console.log(`    ${m}`) });
}

if (require.main === module) {
  const dryRun = process.argv.includes("--dry-run") || process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";
  (async () => {
    const prisma = (await import("@/lib/prisma")).default;
    try {
      await unitHistoryDown(prisma, { dryRun, log: console.log });
    } catch (e) {
      console.error(e);
      process.exitCode = 1;
    } finally {
      await prisma.$disconnect();
    }
  })();
}
