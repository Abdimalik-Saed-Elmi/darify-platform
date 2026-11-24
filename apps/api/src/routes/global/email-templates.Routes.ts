import { Router } from "express";
import {
  activateTemplate,
  createTemplate,
  getTemplate,
  listTemplates,
  previewTemplate,
  removeTemplate,
  restoreTemplate,
  testTemplate,
  updateTemplate,
} from "@/controller/global/settings/PlatformEmailTemplateController";

const router = Router();

router.get("/", listTemplates);
router.post("/preview", previewTemplate);
router.post("/test", testTemplate);
router.post("/", createTemplate);
router.get("/:id", getTemplate);
router.put("/:id", updateTemplate);
router.post("/:id/activate", activateTemplate);
router.post("/:id/restore-default", restoreTemplate);
router.delete("/:id", removeTemplate);

export default router;
