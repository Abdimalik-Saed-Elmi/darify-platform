import { SubscriptionFeatureValueType } from '@prisma/client';
import prisma from '../lib/prisma';

/*
 * THE STARTING DATA OF AN EMPTY DATABASE: the price list and its feature matrix. It creates no login (the first
 * platform administrator is create-platform-admin.ts) and gives no Company a plan. What exists is left as it is, so
 * running it again changes nothing.
 *
 *   node dist/prisma/starting-data.js
 */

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

export async function createStartingData() {
  console.log('📦 Seeding subscription plans & feature matrix...');

  for (const def of FEATURE_DEFINITIONS) {
    await prisma.subscriptionFeatureDefinition.upsert({
      where: { featureKey: def.featureKey },
      update: {}, // platform staff may have renamed, reordered or removed it since
      create: {
        featureKey: def.featureKey,
        label: def.label,
        sortOrder: def.sortOrder,
        isDeleted: false,
      },
    });
  }
  console.log(`✅ ${FEATURE_DEFINITIONS.length} feature definitions are present`);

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

    // Whole or not at all: a plan left without its version or features would be kept as it is by the next run.
    const plan = await prisma.$transaction(async (tx) => {
      const created = await tx.subscriptionPlan.create({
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
      await tx.subscriptionPlanVersion.create({
        data: {
          planId: created.id,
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

      for (const [featureKey, featureValue] of Object.entries(planSeed.features)) {
        await tx.subscriptionPlanFeature.create({
          data: {
            planId: created.id,
            featureKey,
            valueType: featureValue.valueType,
            value: featureValue.value,
          },
        });
      }
      return created;
    });
    planIds[planSeed.name] = plan.id;

    console.log(`✅ Created plan: ${planSeed.name}`);
  }

  return planIds;
}

if (require.main === module) {
  createStartingData()
    .catch((e) => {
      // A database error's own message can name the host, the user and the database, so only its code is shown.
      const code = e?.errorCode ?? e?.code ?? e?.name ?? 'no code';
      const opened = e?.name !== 'PrismaClientInitializationError';
      console.error(`FAILED (${code}).${opened ? '' : ' The database could not be opened: look at DATABASE_URL_POSTGRES.'} The starting data is not complete. Run it again: what is there is kept.`);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
