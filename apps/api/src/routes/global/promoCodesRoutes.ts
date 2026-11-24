import { Router } from "express";
import {
  applyPromoCodePreview,
  deletePromoCode,
  getPromoCodeUsageHistory,
  getPromoCodes,
  postPromoCode,
  putPromoCode,
} from "@/controller/global/billing/PromoCodesController";

const router = Router();

router.get("/", getPromoCodes);
router.post("/", postPromoCode);
router.put("/:id", putPromoCode);
router.delete("/:id", deletePromoCode);
router.post("/:id/apply", applyPromoCodePreview);
router.get("/:id/usages", getPromoCodeUsageHistory);

export default router;
