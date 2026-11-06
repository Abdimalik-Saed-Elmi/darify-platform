/**
 * Phase 0 step 6, DOWN: undoes scripts/phase0-step6-ownership-up.ts by unsetting Ownership.ownerShare
 * and Ownership.personId (raw, so updatedAt is not touched). Run it BEFORE reverting the step 6 schema
 * commit. Ownerships opened by the step 6 code after the backfill also lose the two fields, which is
 * correct: the code that wrote them is being reverted too.
 *
 * Usage: npx ts-node -r tsconfig-paths/register scripts/phase0-step6-ownership-down.ts [--dry-run]  (or DRY_RUN=1)
 */
import "dotenv/config";
import type { PrismaClient } from "@prisma/client";

type Db = Pick<PrismaClient, "$runCommandRaw" | "ownership">;

export async function ownershipStepDown(db: Db, opts: { dryRun: boolean; log: (m: string) => void }) {
  const withShare = await db.ownership.count({ where: { ownerShare: { not: null } } });
  const withPerson = await db.ownership.count({ where: { personId: { not: null } } });
  opts.log(`${opts.dryRun ? "[dry run] " : ""}step 6 down: unset ownerShare on ${withShare}, personId on ${withPerson} Ownerships`);
  if (opts.dryRun) return;
  await db.$runCommandRaw({
    update: "Ownership",
    updates: [{ q: { $or: [{ ownerShare: { $exists: true } }, { personId: { $exists: true } }] }, u: { $unset: { ownerShare: "", personId: "" } }, multi: true }],
  });
}

export default async function hook(client: unknown) {
  await ownershipStepDown(client as Db, { dryRun: false, log: (m) => console.log(`    ${m}`) });
}

if (require.main === module) {
  const dryRun = process.argv.includes("--dry-run") || process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";
  (async () => {
    const prisma = (await import("@/lib/prisma")).default;
    try {
      await ownershipStepDown(prisma, { dryRun, log: console.log });
    } catch (e) {
      console.error(e);
      process.exitCode = 1;
    } finally {
      await prisma.$disconnect();
    }
  })();
}
