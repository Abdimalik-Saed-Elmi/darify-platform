import { Router } from "express";
import {
  getWaafiPaySettings,
  postWaafiPaySettingsTest,
  putWaafiPaySettings,
} from "@/controller/admin/setting/WaafiIntegrarion";

const router = Router();

router.get("/", getWaafiPaySettings);
router.put("/", putWaafiPaySettings);
router.post("/test", postWaafiPaySettingsTest);

export default router;
