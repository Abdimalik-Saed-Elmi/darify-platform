/**
 * Phase 0 step 4, up: every Building's address fields are copied into one core Address record, and
 * Building.addressId points at it (ADR-029). NOT run automatically. Run `npx prisma db push` first,
 * so the core_addresses collection and the new index exist. It does not depend on step 3's data.
 *
 * Additive and safe to re-run: linked Buildings are skipped. Soft-deleted Buildings are included and
 * their counts reported separately (ADR-030). It ends with the equality check of
 * scripts/p0-step4-address-check.ts (every old address field equals its Address) and exits 1 if
 * anything differs.
 *
 * Usage (from the repo root):
 *   npx ts-node -r tsconfig-paths/register scripts/p0-step4-address-up.ts --dry-run
 *   npx ts-node -r tsconfig-paths/register scripts/p0-step4-address-up.ts
 *   DRY_RUN=1 ...  (npm on Windows may not forward `--` args)
 *
 * Golden master: the default export is a GM_BEFORE_EXERCISE hook for step 4 alone. On a seed saved
 * with the base code, use scripts/p0-step4-address-hook.ts, which runs step 3 and then step 4.
 */
import "dotenv/config";
import { backfillBuildingAddresses } from "../src/business/core/address/address-backfill";
import type { BackfillClient, LiveDeleted } from "../src/business/core/property/property-backfill";
import { runStep4Check } from "./p0-step4-address-check";

const fmt = (c: LiveDeleted) => `${c.live} live, ${c.deleted} deleted`;

export async function runStep4Up(client: BackfillClient, opts: { dryRun: boolean; log?: (m: string) => void }): Promise<string[]> {
  const log = opts.log ?? console.log;
  const r = await backfillBuildingAddresses(client, { dryRun: opts.dryRun });
  const tag = opts.dryRun ? "[dry run] " : "";
  log(
    `${tag}step 4 up: Buildings ${fmt(r.buildings)}; Addresses created ${fmt(r.addressesCreated)}; ` +
      `already linked ${fmt(r.buildingsAlreadyLinked)}; with no address value ${fmt(r.buildingsWithEmptyAddress)}`,
  );
  if (opts.dryRun) return [];
  return runStep4Check(client, { log });
}

export default async function goldenMasterHook(client: unknown): Promise<void> {
  const problems = await runStep4Up(client as BackfillClient, { dryRun: false, log: (m) => console.log(`  ${m}`) });
  if (problems.length) throw new Error(`step 4 check failed: ${problems.join("; ")}`);
}

if (require.main === module) {
  const dryRun = process.argv.includes("--dry-run") || process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";
  const prisma = require("../src/lib/prisma").default;
  runStep4Up(prisma, { dryRun })
    .then((problems) => {
      if (problems.length) process.exitCode = 1;
    })
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
