import { Router } from "express";
import {
  getUtilityPdfContext,
  getUtilityPdfSettings,
  putUtilityPdfSettings,
} from "@/controller/utility/setting/UtilityPdfSettingsController";

const router = Router();

router.get("/", getUtilityPdfSettings);
router.put("/", putUtilityPdfSettings);
router.get("/context", getUtilityPdfContext);

export default router;
