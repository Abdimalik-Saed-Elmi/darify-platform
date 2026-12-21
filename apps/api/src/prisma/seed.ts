import { MembershipStatus } from '@prisma/client';
import prisma from '../lib/prisma';
import { nullOrUnsetArms } from '../utils/mongo-filters';
import { createStartingData } from './starting-data';

/*
 * A DEVELOPER'S SEED: the starting data, and a Starter trial for every Company that has no plan. It creates no login
 * (create-platform-admin.ts does). An install runs starting-data.ts and never this file.
 */

async function assignStarterTrialToCompanies(starterPlanId: string) {
  const companiesWithoutPlan = await prisma.company.findMany({
    where: {
      isDeleted: false,
      // Null or never written; Company.currentPlanId measured (M2 ticket 59), no `isSet` on PostgreSQL.
      OR: nullOrUnsetArms("currentPlanId", "Company"),
    },
    select: { id: true, name: true },
  });

  if (companiesWithoutPlan.length === 0) {
    console.log('ℹ️  No companies without a plan — skipping trial assignment');
    return;
  }

  const startDate = new Date();
  const endDate = new Date(startDate);
  endDate.setDate(endDate.getDate() + 30);

  /*
   * PINNED TO WHAT IT WAS SOLD (the ledger review, finding 2).
   *
   * This left every seeded membership without a `planVersionId`, though the same seeder had created a
   * version row for the plan a hundred lines earlier for exactly this purpose. An unpinned company
   * falls back to the live plan row, so each one re-priced itself the moment anybody changed the
   * plan's price - the opposite of the rule the versions exist for.
   */
  const starterVersion = await prisma.subscriptionPlanVersion.findFirst({
    where: { planId: starterPlanId },
    orderBy: { version: "desc" },
    select: { id: true },
  });

  for (const company of companiesWithoutPlan) {
    const membership = await prisma.companyMembership.create({
      data: {
        companyId: company.id,
        planId: starterPlanId,
        planVersionId: starterVersion?.id ?? null,
        startDate,
        endDate,
        status: MembershipStatus.ACTIVE,
      },
    });

    await prisma.company.update({
      where: { id: company.id },
      data: {
        currentPlanId: starterPlanId,
        currentMembershipId: membership.id,
      },
    });

    console.log(`✅ Assigned Starter trial to: ${company.name}`);
  }
}

async function main() {
  console.log('🌱 Starting seed...');

  const planIds = await createStartingData();

  await assignStarterTrialToCompanies(planIds.Starter);

  console.log('\n✨ Seed completed successfully!');
  console.log('First platform administrator: `npm run db:admin`');
  // The demo Company is built separately, through the real services (ticket 16):
  console.log('\nDemo Company: `npm run db:seed:demo -- --confirm-demo` on a local test database');
  console.log('(see scripts/seed-demo-company.ts).');
}

main()
  .catch((e) => {
    console.error('❌ Error during seed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
