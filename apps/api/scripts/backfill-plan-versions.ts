import prisma from "@/lib/prisma";

/**
 * BACKFILL: give every plan a version 1, and pin every membership that has none.
 *
 * Why this exists (the ledger review of 16 November 2026, and its review of the fix):
 *
 * Plans and memberships that existed before versions did have neither. The charge path now refuses to
 * bill a company whose membership is not pinned - deliberately, because charging today's price is the
 * defect it was built to stop and guessing which version a company joined on is worse. The reviewer
 * then found what that cost: those companies were unchargeable with no way out. This is the way out.
 *
 * What it does, and the two things it is careful about:
 *   - a plan with NO version row gets version 1 recorded from the prices it already carries, with a
 *     reason saying exactly that. It does not invent a price: it writes down the one in the row.
 *   - a membership with no pin is pinned to its plan's OLDEST version - which, after the step above,
 *     is the price the plan carried when the backfill ran. That is an assumption, and it is stated in
 *     the output rather than hidden: nothing records what a company agreed to before versions existed,
 *     so the honest choice is the oldest recorded price, visibly, once.
 *
 * It changes nothing without `--write`. Run it with `--dry` (the default) first and read the lines.
 *
 *   npx ts-node -r tsconfig-paths/register --transpile-only scripts/backfill-plan-versions.ts
 *   npx ts-node -r tsconfig-paths/register --transpile-only scripts/backfill-plan-versions.ts --write
 */
const WRITE = process.argv.includes("--write");
const REASON = "Recorded by the version backfill: the price this plan already carried when versions arrived";

async function main(): Promise<void> {
  console.log(WRITE ? "WRITING" : "DRY RUN - nothing will change; pass --write to apply");

  // Deleted plans too: a membership may still be on one, and the import takes no plan without a version.
  const plans = await prisma.subscriptionPlan.findMany({
    select: {
      id: true, name: true, isDeleted: true, monthlyPrice: true, setupPrice: true, pricePerExtraBuilding: true,
      maxBuildings: true, maxStaffUsers: true, currentVersion: true, retiredAt: true,
      versions: { select: { id: true, version: true }, orderBy: { version: "asc" } },
    },
  });

  let minted = 0;
  for (const plan of plans) {
    if (plan.versions.length) {
      console.log(`  ${plan.name}: has ${plan.versions.length} version(s) already`);
      continue;
    }
    console.log(
      `  ${plan.name}: NO version -> would record v1 at ${plan.monthlyPrice}/month, ` +
        `${plan.maxBuildings} buildings, ${plan.pricePerExtraBuilding} per extra${plan.retiredAt ? " (retired)" : ""}${plan.isDeleted ? " (deleted)" : ""}`,
    );
    minted += 1;
    if (!WRITE) continue;
    const row = await prisma.subscriptionPlanVersion.create({
      data: {
        planId: plan.id,
        version: 1,
        monthlyPrice: plan.monthlyPrice,
        setupPrice: plan.setupPrice,
        pricePerExtraBuilding: plan.pricePerExtraBuilding,
        maxBuildings: plan.maxBuildings,
        maxStaffUsers: plan.maxStaffUsers,
        effectiveFrom: new Date(),
        reason: REASON,
      },
      select: { id: true },
    });
    void row;
    await prisma.subscriptionPlan.update({ where: { id: plan.id }, data: { currentVersion: 1 } });
  }

  /*
   * A FIELD NEVER WRITTEN IS MISSING, NOT NULL (the re-review; the seeder uses the same idiom at
   * seed.ts:216). Rows created before `planVersionId` existed do not carry the key at all, and
   * `{ planVersionId: null }` does not match a missing field on mongod - which would have left the
   * oldest memberships, the very ones this script exists for, untouched and still unchargeable.
   */
  const unpinned = await prisma.companyMembership.findMany({
    where: { OR: [{ planVersionId: null }, { planVersionId: { isSet: false } }] },
    select: { id: true, companyId: true, planId: true, startDate: true },
    orderBy: { startDate: "asc" },
  });

  /*
   * PINNED BY DATE, NOT BY POSITION (the re-review). Pinning everything to the oldest version put a
   * July 2026 membership on a price that had been superseded in between - it paid 100 while the plan
   * had been 200 since the spring. The version in force when the membership STARTED is the one it
   * agreed to, and `effectiveFrom` records that, so it is knowable rather than assumed.
   */
  /*
   * A DRY RUN MUST REPORT WHAT THE WRITE WOULD DO (the review's third pass): it said "pin 2" where
   * the write pinned 4, printing "left alone" for exactly the rows this script exists for - the ones
   * on plans whose version 1 had not been minted yet, because in a dry run it had not been minted.
   * So a dry run stands in the version it WOULD have minted, marked, and counts the same rows.
   */
  const versionsByPlan = new Map<string, Array<{ id: string; version: number; effectiveFrom: Date; monthlyPrice: number }>>();
  for (const plan of plans) {
    const rows = await prisma.subscriptionPlanVersion.findMany({
      where: { planId: plan.id },
      select: { id: true, version: true, effectiveFrom: true, monthlyPrice: true },
      orderBy: { effectiveFrom: "asc" },
    });
    if (!rows.length && !WRITE) {
      rows.push({ id: "(the v1 this run would mint)", version: 1, effectiveFrom: new Date(0), monthlyPrice: plan.monthlyPrice });
    }
    versionsByPlan.set(plan.id, rows);
  }

  let pinned = 0;
  for (const m of unpinned) {
    const rows = versionsByPlan.get(m.planId) ?? [];
    if (!rows.length) {
      console.log(`  membership ${m.id}: its plan ${m.planId} has no version and none was minted - left alone`);
      continue;
    }
    // The newest version that was already in force when this membership started; failing that - a
    // membership older than every recorded version - the oldest one there is.
    const inForce = rows.filter((v) => v.effectiveFrom <= m.startDate).pop() ?? rows[0];
    console.log(
      `  membership ${m.id} (company ${m.companyId}): would pin to v${inForce.version} at ${inForce.monthlyPrice}` +
        `${inForce.effectiveFrom > m.startDate ? " (older than every recorded version, so the oldest is used)" : ""}`,
    );
    pinned += 1;
    if (!WRITE) continue;
    if (inForce.id.startsWith("(")) continue; // the stood-in version of a dry run is never written
    await prisma.companyMembership.update({ where: { id: m.id }, data: { planVersionId: inForce.id } });
  }

  console.log(
    `${WRITE ? "Recorded" : "Would record"} ${minted} plan version(s) and ${WRITE ? "pinned" : "pin"} ${pinned} membership(s).`,
  );
  console.log(
    "The pin is an assumption, stated once: nothing records what a company agreed to before versions existed, so the oldest recorded price is used. Anything else should be moved deliberately, with a reason, from the Plans screen.",
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
