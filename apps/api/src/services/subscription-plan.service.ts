import prisma from "@/lib/prisma";
import type { SubscriptionFeatureValueType } from "@prisma/client";

export async function listPlansWithMatrix() {
  const [plans, featureDefs] = await Promise.all([
    prisma.subscriptionPlan.findMany({
      where: { isDeleted: false },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: {
        features: {
          orderBy: { featureKey: "asc" },
        },
      },
    }),
    prisma.subscriptionFeatureDefinition.findMany({
      where: { isDeleted: false },
      orderBy: [{ sortOrder: "asc" }, { featureKey: "asc" }],
    }),
  ]);

  return { plans, featureDefs };
}

export async function createPlan(input: {
  name: string;
  monthlyPrice: number;
  setupPrice: number;
  maxBuildings: number;
  maxUnits: number;
  maxStaffUsers: number;
  sortOrder?: number;
  features?: Array<{
    featureKey: string;
    valueType: SubscriptionFeatureValueType;
    value: string;
  }>;
}) {
  const existing = await prisma.subscriptionPlan.findFirst({
    where: { name: input.name, isDeleted: false },
  });
  if (existing) throw new Error("A plan with this name already exists");

  const maxSort = await prisma.subscriptionPlan.aggregate({
    where: { isDeleted: false },
    _max: { sortOrder: true },
  });

  const plan = await prisma.subscriptionPlan.create({
    data: {
      name: input.name,
      monthlyPrice: input.monthlyPrice,
      setupPrice: input.setupPrice,
      maxBuildings: input.maxBuildings,
      maxUnits: input.maxUnits,
      maxStaffUsers: input.maxStaffUsers,
      sortOrder: input.sortOrder ?? (maxSort._max.sortOrder ?? 0) + 1,
      isActive: true,
    },
  });

  if (input.features?.length) {
    await prisma.subscriptionPlanFeature.createMany({
      data: input.features.map((f) => ({
        planId: plan.id,
        featureKey: f.featureKey,
        valueType: f.valueType,
        value: f.value,
      })),
    });
  }

  return plan;
}

export async function updatePlan(
  id: string,
  input: Partial<{
    name: string;
    monthlyPrice: number;
    setupPrice: number;
    maxBuildings: number;
    maxUnits: number;
    maxStaffUsers: number;
    sortOrder: number;
    isActive: boolean;
  }>,
) {
  if (input.name) {
    const dup = await prisma.subscriptionPlan.findFirst({
      where: { name: input.name, isDeleted: false, NOT: { id } },
    });
    if (dup) throw new Error("A plan with this name already exists");
  }

  return prisma.subscriptionPlan.update({
    where: { id },
    data: input,
  });
}

export async function deactivatePlan(id: string) {
  const activeCompanies = await prisma.company.count({
    where: { currentPlanId: id, isDeleted: false },
  });
  if (activeCompanies > 0) {
    throw new Error(
      `Cannot deactivate plan: ${activeCompanies} companies still assigned`,
    );
  }

  return prisma.subscriptionPlan.update({
    where: { id },
    data: { isActive: false, isDeleted: true },
  });
}

export async function upsertFeatureDefinition(input: {
  featureKey: string;
  label: string;
  sortOrder?: number;
}) {
  return prisma.subscriptionFeatureDefinition.upsert({
    where: { featureKey: input.featureKey },
    update: {
      label: input.label,
      sortOrder: input.sortOrder,
      isDeleted: false,
    },
    create: {
      featureKey: input.featureKey,
      label: input.label,
      sortOrder: input.sortOrder ?? 0,
    },
  });
}

export async function removeFeatureDefinition(featureKey: string) {
  await prisma.subscriptionPlanFeature.deleteMany({ where: { featureKey } });
  return prisma.subscriptionFeatureDefinition.update({
    where: { featureKey },
    data: { isDeleted: true },
  });
}

export async function bulkUpdatePlanFeatures(
  planId: string,
  features: Array<{
    featureKey: string;
    valueType: SubscriptionFeatureValueType;
    value: string;
  }>,
) {
  for (const f of features) {
    await prisma.subscriptionPlanFeature.upsert({
      where: {
        planId_featureKey: { planId, featureKey: f.featureKey },
      },
      update: { valueType: f.valueType, value: f.value },
      create: {
        planId,
        featureKey: f.featureKey,
        valueType: f.valueType,
        value: f.value,
      },
    });
  }

  return prisma.subscriptionPlan.findUnique({
    where: { id: planId },
    include: { features: true },
  });
}
