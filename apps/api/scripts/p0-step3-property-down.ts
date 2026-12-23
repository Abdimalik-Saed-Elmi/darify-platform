/**
 * Phase 0 step 3, down: reverses scripts/p0-step3-property-up.ts. NOT run automatically.
 *
 * Unsets Unit.propertyId and Building.propertyId (each record's updatedAt is kept) and deletes every
 * Property. Run it only after the step 3 code is reverted: that code creates a Property for each
 * new Building. Then revert the schema and run `npx prisma db push` (the core_properties collection
 * is left empty; drop it by hand if wanted). Soft-deleted rows are included and counted separately.
 *
 * Usage (from the repo root):
 *   npx ts-node -r tsconfig-paths/register scripts/p0-step3-property-down.ts --dry-run
 *   npx ts-node -r tsconfig-paths/register scripts/p0-step3-property-down.ts
 *   DRY_RUN=1 ...  (npm on Windows may not forward `--` args)
 */
import "dotenv/config";
import type { Prisma } from "@prisma/client";
import { rollbackProperties, type LiveDeleted } from "../src/business/core/property/property-backfill";

const fmt = (c: LiveDeleted) => `${c.live} live, ${c.deleted} deleted`;

export async function runStep3Down(client: Prisma.TransactionClient, opts: { dryRun: boolean; log?: (m: string) => void }): Promise<void> {
  const log = opts.log ?? console.log;
  const r = await rollbackProperties(client, { dryRun: opts.dryRun });
  const tag = opts.dryRun ? "[dry run] " : "";
  log(`${tag}step 3 down: Units unlinked ${fmt(r.unitsUnlinked)}; Buildings unlinked ${fmt(r.buildingsUnlinked)}; Properties deleted ${fmt(r.propertiesDeleted)}`);
}

/** Usable as a GM_BEFORE_EXERCISE hook too (up then down, to prove the pair leaves no trace). */
export default async function goldenMasterHook(client: unknown): Promise<void> {
  await runStep3Down(client as Prisma.TransactionClient, { dryRun: false, log: (m) => console.log(`  ${m}`) });
}

if (require.main === module) {
  const dryRun = process.argv.includes("--dry-run") || process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";
  const prisma = require("../src/lib/prisma").default;
  runStep3Down(prisma, { dryRun })
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
