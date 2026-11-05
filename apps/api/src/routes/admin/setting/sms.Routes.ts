import { Router } from "express";
import {
  getSmsSettings,
  postSmsSettingsSendTest,
  postSmsSettingsTest,
  putSmsSettings,
} from "@/controller/admin/setting/SmsSettingsController";

const router = Router();

router.get("/", getSmsSettings);
router.put("/", putSmsSettings);
router.post("/test", postSmsSettingsTest);
router.post("/send-test", postSmsSettingsSendTest);

export default router;
