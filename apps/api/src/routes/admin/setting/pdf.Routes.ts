import { Router } from "express";
import {
  getPdfSettings,
  updatePdfSettings,
  getPdfContext,
} from "@/controller/admin/setting/PdfSettingsController";

const router = Router();

router.get("/", getPdfSettings);
router.put("/", updatePdfSettings);
router.get("/context", getPdfContext);

export default router;
