/**
 * GM_BEFORE_EXERCISE hook: the release's index step (BASELINE-CUTOVER-plan.md §7.1), run inside the
 * harness after the seed is restored, as production runs scripts/indexes-up.ts after `db push`.
 *
 *   GM_BEFORE_EXERCISE=scripts/golden-master/hooks/indexes-up.ts npm run golden-master:run -- --from-seed …
 *
 * The cutoff T: GM_UNIQUENESS_CUTOFF if set (ISO instant, validated as UNIQUENESS_CUTOFF is),
 * otherwise the harness's stand-in for decision D1: one millisecond after the newest seeded
 * FinancialPayment, i.e. after all history and before the scenario's first write. It goes through
 * the same applyPartialUniqueIndexes as the script, over Prisma's $runCommandRaw (the frozen clock
 * is in force, so the mongodb driver is not used here). It inserts no document.
 */
import type { PrismaClient } from "@prisma/client";
import { parseUniquenessCutoff } from "../../../src/config/uniqueness-cutoff";
import { applyPartialUniqueIndexes, type RunCommand } from "../../../src/lib/partial-unique-indexes";

export default async function indexesUp(client: PrismaClient): Promise<void> {
  let cutoff: Date;
  if (process.env.GM_UNIQUENESS_CUTOFF) {
    cutoff = parseUniquenessCutoff(process.env.GM_UNIQUENESS_CUTOFF);
  } else {
    const newest = await client.financialPayment.findFirst({ orderBy: { createdAt: "desc" }, select: { createdAt: true } });
    if (!newest) throw new Error("indexes-up hook: no FinancialPayment in the seed to place the cutoff after");
    cutoff = new Date(newest.createdAt.getTime() + 1);
  }
  const run: RunCommand = (command) => client.$runCommandRaw(command as never);
  const out = await applyPartialUniqueIndexes(run, cutoff);
  console.log(`  indexes-up hook: cutoff T = ${cutoff.toISOString()}`);
  for (const r of out.reports) console.log(`    ${r.state} ${r.collection}.${r.name}: ${r.detail}`);
  if (!out.ok) throw new Error("indexes-up hook: an index could not be built (see above)");
}
