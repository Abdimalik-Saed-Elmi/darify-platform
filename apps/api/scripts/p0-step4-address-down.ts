/**
 * Phase 0 step 4, down: reverses scripts/p0-step4-address-up.ts. NOT run automatically.
 *
 * Unsets Building.addressId (each Building's updatedAt is kept) and deletes every Address. The old
 * address fields were never removed, so nothing else needs restoring. Run it only after the step 4
 * code is reverted (that code reads and writes Addresses), then revert the schema and run
 * `npx prisma db push`. Soft-deleted rows are included and counted separately.
 *
 * Usage (from the repo root):
 *   npx ts-node -r tsconfig-paths/register scripts/p0-step4-address-down.ts --dry-run
 *   npx ts-node -r tsconfig-paths/register scripts/p0-step4-address-down.ts
 *   DRY_RUN=1 ...  (npm on Windows may not forward `--` args)
 */
import "dotenv/config";
import type { Prisma } from "@prisma/client";
import { rollbackBuildingAddresses } from "../src/business/core/address/address-backfill";
import type { LiveDeleted } from "../src/business/core/property/property-backfill";

const fmt = (c: LiveDeleted) => `${c.live} live, ${c.deleted} deleted`;

export async function runStep4Down(client: Prisma.TransactionClient, opts: { dryRun: boolean; log?: (m: string) => void }): Promise<void> {
  const log = opts.log ?? console.log;
  const r = await rollbackBuildingAddresses(client, { dryRun: opts.dryRun });
  const tag = opts.dryRun ? "[dry run] " : "";
  log(`${tag}step 4 down: Buildings unlinked ${fmt(r.buildingsUnlinked)}; Addresses deleted ${fmt(r.addressesDeleted)}`);
}

export default async function goldenMasterHook(client: unknown): Promise<void> {
  await runStep4Down(client as Prisma.TransactionClient, { dryRun: false, log: (m) => console.log(`  ${m}`) });
}

if (require.main === module) {
  const dryRun = process.argv.includes("--dry-run") || process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";
  const prisma = require("../src/lib/prisma").default;
  runStep4Down(prisma, { dryRun })
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
