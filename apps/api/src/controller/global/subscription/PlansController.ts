import { Request, Response } from "express";
import prisma from "@/lib/prisma";
import {
  bulkUpdatePlanFeatures,
  createPlan,
  deactivatePlan,
  listPlansWithMatrix,
  removeFeatureDefinition,
  updatePlan,
  upsertFeatureDefinition,
} from "@/services/subscription-plan.service";
import {
  bulkPlanFeaturesSchema,
  createFeatureDefSchema,
  createPlanSchema,
  updateFeatureDefSchema,
  updatePlanSchema,
} from "@/validation/global/subscription/SubscriptionValidation";

export const listPlans = async (_req: Request, res: Response) => {
  try {
    const data = await listPlansWithMatrix();
    return res.status(200).json({ success: true, data });
  } catch (error) {
    console.error("listPlans", error);
    return res.status(500).json({ success: false, error: "Failed to list plans" });
  }
};

export const getPlanById = async (req: Request, res: Response) => {
  try {
    const plan = await prisma.subscriptionPlan.findFirst({
      where: { id: req.params.id, isDeleted: false },
      include: { features: true },
    });
    if (!plan) {
      return res.status(404).json({ success: false, error: "Plan not found" });
    }
    return res.status(200).json({ success: true, data: plan });
  } catch (error) {
    console.error("getPlanById", error);
    return res.status(500).json({ success: false, error: "Failed to fetch plan" });
  }
};

export const postPlan = async (req: Request, res: Response) => {
  try {
    const parsed = createPlanSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }
    const plan = await createPlan(parsed.data);
    return res.status(201).json({ success: true, data: plan });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to create plan";
    return res.status(400).json({ success: false, error: msg });
  }
};

export const putPlan = async (req: Request, res: Response) => {
  try {
    const parsed = updatePlanSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }
    const plan = await updatePlan(req.params.id, parsed.data);
    return res.status(200).json({ success: true, data: plan });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to update plan";
    return res.status(400).json({ success: false, error: msg });
  }
};

export const deletePlan = async (req: Request, res: Response) => {
  try {
    const plan = await deactivatePlan(req.params.id);
    return res.status(200).json({ success: true, data: plan });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to deactivate plan";
    return res.status(400).json({ success: false, error: msg });
  }
};

export const listFeatureDefinitions = async (_req: Request, res: Response) => {
  try {
    const features = await prisma.subscriptionFeatureDefinition.findMany({
      where: { isDeleted: false },
      orderBy: [{ sortOrder: "asc" }, { featureKey: "asc" }],
    });
    return res.status(200).json({ success: true, data: features });
  } catch (error) {
    console.error("listFeatureDefinitions", error);
    return res.status(500).json({ success: false, error: "Failed to list features" });
  }
};

export const postFeatureDefinition = async (req: Request, res: Response) => {
  try {
    const parsed = createFeatureDefSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }
    const feature = await upsertFeatureDefinition(parsed.data);
    return res.status(201).json({ success: true, data: feature });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to create feature";
    return res.status(400).json({ success: false, error: msg });
  }
};

export const putFeatureDefinition = async (req: Request, res: Response) => {
  try {
    const parsed = updateFeatureDefSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }
    const feature = await upsertFeatureDefinition({
      featureKey: req.params.key,
      label: parsed.data.label ?? req.params.key,
      sortOrder: parsed.data.sortOrder,
    });
    return res.status(200).json({ success: true, data: feature });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to update feature";
    return res.status(400).json({ success: false, error: msg });
  }
};

export const deleteFeatureDefinition = async (req: Request, res: Response) => {
  try {
    await removeFeatureDefinition(req.params.key);
    return res.status(200).json({ success: true, message: "Feature removed" });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to remove feature";
    return res.status(400).json({ success: false, error: msg });
  }
};

export const putPlanFeatures = async (req: Request, res: Response) => {
  try {
    const parsed = bulkPlanFeaturesSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }
    const plan = await bulkUpdatePlanFeatures(req.params.id, parsed.data.features);
    return res.status(200).json({ success: true, data: plan });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to update plan features";
    return res.status(400).json({ success: false, error: msg });
  }
};
