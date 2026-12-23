/**
 * Phase 0 step 3, up: one Property per Building (1:1) and Unit.propertyId (ADR-006, ADR-028).
 * NOT run automatically. Run `npx prisma db push` first, so the core_properties collection and the
 * new indexes exist.
 *
 * Additive and safe to re-run: Buildings and Units already linked are skipped. Soft-deleted rows are
 * included and their counts reported separately (ADR-030). It ends by checking the step's promise
 * (every Building has a Property, every Unit has its Building's Property, no Unit has a null
 * Building) and exits 1 if any count is not zero.
 *
 * Usage (from the repo root):
 *   npx ts-node -r tsconfig-paths/register scripts/p0-step3-property-up.ts --dry-run
 *   npx ts-node -r tsconfig-paths/register scripts/p0-step3-property-up.ts
 *   DRY_RUN=1 ...  (npm on Windows may not forward `--` args)
 *
 * Golden master (docs/plans/PHASE-0-harness-proof.md R2.1): the default export is the
 * GM_BEFORE_EXERCISE hook, `async (client) => void`, run on the seed saved with the base code.
 *   GM_BEFORE_EXERCISE=scripts/p0-step3-property-up.ts npm run golden-master:run -- --from-seed <seed> --out <dir>
 */
import "dotenv/config";
import {
  backfillProperties,
  checkPropertyLinks,
  propertyLinkProblems,
  type BackfillClient,
  type LiveDeleted,
} from "../src/business/core/property/property-backfill";

const fmt = (c: LiveDeleted) => `${c.live} live, ${c.deleted} deleted`;

export async function runStep3Up(client: BackfillClient, opts: { dryRun: boolean; log?: (m: string) => void }): Promise<string[]> {
  const log = opts.log ?? console.log;
  const report = await backfillProperties(client, { dryRun: opts.dryRun });
  const tag = opts.dryRun ? "[dry run] " : "";
  log(`${tag}step 3 up: Buildings ${fmt(report.buildings)}; Properties created ${fmt(report.propertiesCreated)}; already linked ${fmt(report.buildingsAlreadyLinked)}`);
  log(`${tag}step 3 up: Units ${fmt(report.units)}; linked ${fmt(report.unitsLinked)}; already linked ${fmt(report.unitsAlreadyLinked)}`);
  if (opts.dryRun) return [];
  const problems = propertyLinkProblems(await checkPropertyLinks(client));
  log(problems.length ? `step 3 check FAILED:\n  ${problems.join("\n  ")}` : "step 3 check: every Building has its Property, every Unit has its Building's Property, no Unit has a null Building");
  return problems;
}

/** GM_BEFORE_EXERCISE hook: throws (failing the run) if the check finds anything. */
export default async function goldenMasterHook(client: unknown): Promise<void> {
  const problems = await runStep3Up(client as BackfillClient, { dryRun: false, log: (m) => console.log(`  ${m}`) });
  if (problems.length) throw new Error(`step 3 backfill check failed: ${problems.join("; ")}`);
}

if (require.main === module) {
  const dryRun = process.argv.includes("--dry-run") || process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";
  // Imported here, not at the top, so the golden-master hook uses only the harness's client.
  const prisma = require("../src/lib/prisma").default;
  runStep3Up(prisma, { dryRun })
    .then((problems) => {
      if (problems.length) process.exitCode = 1;
    })
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
