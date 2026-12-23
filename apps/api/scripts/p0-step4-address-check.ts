/**
 * Phase 0 step 4: the equality check. For every Building, live and deleted, each of the seven old
 * address fields (location, address, streetAddress, city, state, postalCode, country) must equal its
 * Address (locality, line, street, city, state, postalCode, country); the Address must carry the
 * Building's deleted flag and Company; and no Address may be orphaned or shared by two Buildings.
 * Read-only. Exits 1 on any difference and prints up to 20 examples.
 *
 *   npx ts-node -r tsconfig-paths/register scripts/p0-step4-address-check.ts
 */
import "dotenv/config";
import type { Prisma } from "@prisma/client";
import { addressProblems, checkBuildingAddresses } from "../src/business/core/address/address-backfill";

export async function runStep4Check(client: Prisma.TransactionClient, opts: { log?: (m: string) => void } = {}): Promise<string[]> {
  const log = opts.log ?? console.log;
  const problems = addressProblems(await checkBuildingAddresses(client));
  log(
    problems.length
      ? `step 4 check FAILED:\n  ${problems.join("\n  ")}`
      : "step 4 check: every Building has its own Address; all 7 old address fields of every Building equal it, with its deleted flag and Company",
  );
  return problems;
}

if (require.main === module) {
  const prisma = require("../src/lib/prisma").default;
  runStep4Check(prisma)
    .then((problems) => {
      if (problems.length) process.exitCode = 1;
    })
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
