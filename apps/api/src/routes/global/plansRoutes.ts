import { Router } from "express";
import {
  deleteFeatureDefinition,
  deletePlan,
  getPlanById,
  listFeatureDefinitions,
  listPlans,
  postFeatureDefinition,
  postPlan,
  putFeatureDefinition,
  putPlan,
  putPlanFeatures,
} from "@/controller/global/subscription/PlansController";

const router = Router();

router.get("/", listPlans);
router.post("/", postPlan);
router.get("/features", listFeatureDefinitions);
router.post("/features", postFeatureDefinition);
router.put("/features/:key", putFeatureDefinition);
router.delete("/features/:key", deleteFeatureDefinition);
router.get("/:id", getPlanById);
router.put("/:id", putPlan);
router.delete("/:id", deletePlan);
router.put("/:id/features", putPlanFeatures);

export default router;
