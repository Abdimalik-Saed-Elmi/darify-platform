import { Router } from "express";
import {
  deleteFeatureDefinition,
  getPlanById,
  listFeatureDefinitions,
  listPlans,
  listPlansForSale,
  postFeatureDefinition,
  postPlan,
  postPlanRetire,
  postPlanUnretire,
  putMembershipPlanVersion,
  putPlan,
  putPlanFeatures,
  putPlanPricing,
  putFeatureDefinition,
} from "@/controller/global/subscription/PlansController";

/**
 * THE PLANS SCREEN'S ROUTES (the owner, PLATFORM.md section 3: "Pricing lives on a screen, not in
 * the code").
 *
 * Two things about this list are the ruling rather than a preference:
 *
 *   - **there is no DELETE.** "A plan in use cannot be deleted, only retired - new companies cannot
 *     pick it, existing companies keep it." The old DELETE /:id (which set isDeleted and refused
 *     while companies were assigned) is replaced by POST /:id/retire, which is allowed while
 *     companies are on it, because that is the situation retirement exists for.
 *   - **a price is not an edit.** PUT /:id takes the name and the order; PUT /:id/pricing appends a
 *     version with a required reason and does not move any company's bill.
 */
const router = Router();

router.get("/", listPlans);
router.get("/for-sale", listPlansForSale);
router.post("/", postPlan);
router.get("/features", listFeatureDefinitions);
router.post("/features", postFeatureDefinition);
router.put("/features/:key", putFeatureDefinition);
router.delete("/features/:key", deleteFeatureDefinition);
router.get("/:id", getPlanById);
router.put("/:id", putPlan);
router.put("/:id/pricing", putPlanPricing);
router.post("/:id/retire", postPlanRetire);
router.post("/:id/unretire", postPlanUnretire);
router.put("/:id/features", putPlanFeatures);
router.put("/memberships/:membershipId/version", putMembershipPlanVersion);

export default router;
