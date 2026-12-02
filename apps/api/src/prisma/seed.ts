import bcrypt from 'bcryptjs';
import {
  MembershipStatus,
  SubscriptionFeatureValueType,
} from '@prisma/client';
import prisma from '../lib/prisma';
import { nullOrUnsetArms } from '../utils/mongo-filters';

type PlanSeed = {
  name: string;
  monthlyPrice: number;
  setupPrice: number;
  maxBuildings: number;
  maxUnits: number;
  /** What one building over the allowance costs per month; buildings are the only thing counted. */
  pricePerExtraBuilding?: number;
  maxStaffUsers: number;
  sortOrder: number;
  features: Record<string, { valueType: SubscriptionFeatureValueType; value: string }>;
};

const FEATURE_DEFINITIONS: { featureKey: string; label: string; sortOrder: number }[] = [
  { featureKey: 'properties_buildings', label: 'Properties / buildings', sortOrder: 1 },
  { featureKey: 'units', label: 'Units', sortOrder: 2 },
  { featureKey: 'staff_users', label: 'Staff users', sortOrder: 3 },
  { featureKey: 'owner_portal', label: 'Owner portal', sortOrder: 4 },
  { featureKey: 'tenant_portal', label: 'Tenant portal', sortOrder: 5 },
  { featureKey: 'rent_invoices_receipts', label: 'Rent, invoices & receipts', sortOrder: 6 },
  { featureKey: 'expenses_financial_reports', label: 'Expenses & financial reports', sortOrder: 7 },
  { featureKey: 'maintenance_management', label: 'Maintenance management', sortOrder: 8 },
  { featureKey: 'payment_integration', label: 'Payment integration', sortOrder: 9 },
  { featureKey: 'hrm_payroll', label: 'HRM & payroll', sortOrder: 10 },
  { featureKey: 'automated_sms_whatsapp', label: 'Automated SMS/WhatsApp alerts', sortOrder: 11 },
  { featureKey: 'training', label: 'Training', sortOrder: 12 },
  { featureKey: 'custom_branding', label: 'Custom branding', sortOrder: 13 },
  { featureKey: 'support', label: 'Support', sortOrder: 14 },
  { featureKey: 'system_updates', label: 'System updates', sortOrder: 15 },
];

const PLAN_SEEDS: PlanSeed[] = [
  {
    name: 'Starter',
    monthlyPrice: 99,
    setupPrice: 650,
    maxBuildings: 1,
    maxUnits: 20,
    maxStaffUsers: 2,
    sortOrder: 1,
    features: {
      properties_buildings: { valueType: 'NUMBER', value: '1' },
      units: { valueType: 'NUMBER', value: '20' },
      staff_users: { valueType: 'NUMBER', value: '2' },
      owner_portal: { valueType: 'TEXT', value: '—' },
      tenant_portal: { valueType: 'TEXT', value: '—' },
      rent_invoices_receipts: { valueType: 'TEXT', value: 'Included' },
      expenses_financial_reports: { valueType: 'TEXT', value: 'Basic' },
      maintenance_management: { valueType: 'TEXT', value: 'Basic' },
      payment_integration: { valueType: 'TEXT', value: '—' },
      hrm_payroll: { valueType: 'TEXT', value: '—' },
      automated_sms_whatsapp: { valueType: 'TEXT', value: '—' },
      training: { valueType: 'TEXT', value: 'Free' },
      custom_branding: { valueType: 'TEXT', value: '—' },
      support: { valueType: 'TEXT', value: 'Business hours' },
      system_updates: { valueType: 'TEXT', value: 'Included' },
    },
  },
  {
    name: 'Professional',
    monthlyPrice: 199,
    setupPrice: 800,
    maxBuildings: 2,
    maxUnits: 120,
    maxStaffUsers: 15,
    sortOrder: 2,
    features: {
      properties_buildings: { valueType: 'NUMBER', value: '2' },
      units: { valueType: 'NUMBER', value: '120' },
      staff_users: { valueType: 'NUMBER', value: '15' },
      owner_portal: { valueType: 'TEXT', value: 'Included' },
      tenant_portal: { valueType: 'TEXT', value: 'Included' },
      rent_invoices_receipts: { valueType: 'TEXT', value: 'Included' },
      expenses_financial_reports: { valueType: 'TEXT', value: 'Advanced' },
      maintenance_management: { valueType: 'TEXT', value: 'Full' },
      payment_integration: { valueType: 'TEXT', value: 'Included' },
      hrm_payroll: { valueType: 'TEXT', value: 'Included' },
      automated_sms_whatsapp: { valueType: 'TEXT', value: 'Included' },
      training: { valueType: 'TEXT', value: 'Free' },
      custom_branding: { valueType: 'TEXT', value: 'Logo & colors' },
      support: { valueType: 'TEXT', value: 'Priority' },
      system_updates: { valueType: 'TEXT', value: 'Included' },
    },
  },
  {
    name: 'Enterprise',
    monthlyPrice: 399,
    setupPrice: 1500,
    maxBuildings: 5,
    maxUnits: -1,
    maxStaffUsers: -1,
    sortOrder: 3,
    features: {
      properties_buildings: { valueType: 'NUMBER', value: '5' },
      units: { valueType: 'UNLIMITED', value: 'Unlimited' },
      staff_users: { valueType: 'UNLIMITED', value: 'Unlimited' },
      owner_portal: { valueType: 'TEXT', value: 'Included' },
      tenant_portal: { valueType: 'TEXT', value: 'Included' },
      rent_invoices_receipts: { valueType: 'TEXT', value: 'Included' },
      expenses_financial_reports: { valueType: 'TEXT', value: 'Advanced' },
      maintenance_management: { valueType: 'TEXT', value: 'Full + workflow' },
      payment_integration: { valueType: 'TEXT', value: 'Included' },
      hrm_payroll: { valueType: 'TEXT', value: 'Included' },
      automated_sms_whatsapp: { valueType: 'TEXT', value: 'Included' },
      training: { valueType: 'TEXT', value: 'Free' },
      custom_branding: { valueType: 'TEXT', value: 'Full white-label' },
      support: { valueType: 'TEXT', value: 'Dedicated' },
      system_updates: { valueType: 'TEXT', value: 'Included' },
    },
  },
];

async function seedSubscriptionPlans() {
  console.log('📦 Seeding subscription plans & feature matrix...');

  for (const def of FEATURE_DEFINITIONS) {
    await prisma.subscriptionFeatureDefinition.upsert({
      where: { featureKey: def.featureKey },
      update: {
        label: def.label,
        sortOrder: def.sortOrder,
        isDeleted: false,
      },
      create: {
        featureKey: def.featureKey,
        label: def.label,
        sortOrder: def.sortOrder,
        isDeleted: false,
      },
    });
  }
  console.log(`✅ Upserted ${FEATURE_DEFINITIONS.length} feature definitions`);

  const planIds: Record<string, string> = {};

  // Create-only (round 10 E3). A plan that already exists is left exactly as platform staff have
  // it, numbers and feature matrix included: a later seed run must never reset limits a customer
  // was sold. Changing a live plan's numbers is a data change made by platform staff, not a seed.
  for (const planSeed of PLAN_SEEDS) {
    const existing = await prisma.subscriptionPlan.findUnique({
      where: { name: planSeed.name },
      select: { id: true },
    });
    if (existing) {
      planIds[planSeed.name] = existing.id;
      console.log(`↩️  Kept plan: ${planSeed.name} (exists; the seed does not overwrite plans)`);
      continue;
    }

    const plan = await prisma.subscriptionPlan.create({
      data: {
        name: planSeed.name,
        monthlyPrice: planSeed.monthlyPrice,
        setupPrice: planSeed.setupPrice,
        pricePerExtraBuilding: planSeed.pricePerExtraBuilding ?? 0,
        maxBuildings: planSeed.maxBuildings,
        maxUnits: planSeed.maxUnits,
        maxStaffUsers: planSeed.maxStaffUsers,
        currentVersion: 1,
        sortOrder: planSeed.sortOrder,
        isActive: true,
        isDeleted: false,
      },
    });

    /*
     * A PRICED PLAN ALWAYS HAS A VERSION BEHIND IT (item 2, 16 November 2026). What a company pays
     * is read from the version its membership is pinned to, so a seeded plan without one would
     * leave a seeded company with nothing to be pinned to - and the first price change would look
     * like the company's first version.
     */
    await prisma.subscriptionPlanVersion.create({
      data: {
        planId: plan.id,
        version: 1,
        monthlyPrice: planSeed.monthlyPrice,
        setupPrice: planSeed.setupPrice,
        pricePerExtraBuilding: planSeed.pricePerExtraBuilding ?? 0,
        maxBuildings: planSeed.maxBuildings,
        maxStaffUsers: planSeed.maxStaffUsers,
        effectiveFrom: new Date(),
        reason: "The seeded price list",
      },
    });

    planIds[planSeed.name] = plan.id;

    for (const [featureKey, featureValue] of Object.entries(planSeed.features)) {
      await prisma.subscriptionPlanFeature.create({
        data: {
          planId: plan.id,
          featureKey,
          valueType: featureValue.valueType,
          value: featureValue.value,
        },
      });
    }

    console.log(`✅ Created plan: ${planSeed.name}`);
  }

  return planIds;
}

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

  const hashedPassword = await bcrypt.hash('12345678', 10);

  const planIds = await seedSubscriptionPlans();

  // Create GLOBAL admin user
  const globalUser = await prisma.user.upsert({
    where: { email: 'global@gmail.com' },
    update: { isActive: true, isDeleted: false },
    create: {
      email: 'global@gmail.com',
      password: hashedPassword,
      name: 'Global Admin',
      role: 'GLOBAL_ADMIN',
      isActive: true,
      isDeleted: false,
    },
  });
  console.log('✅ Created/updated GLOBAL user:', globalUser.email);

  await assignStarterTrialToCompanies(planIds.Starter);

  console.log('\n✨ Seed completed successfully!');
  console.log('\n🔐 Login Credentials:');
  console.log('GLOBAL -> Email: global@gmail.com  Password: 12345678  Role: GLOBAL_ADMIN');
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
