import { Router } from "express";
import {
  getUtilityEmailSettings,
  putUtilityEmailSettings,
  postUtilityEmailSettingsTest,
} from "@/controller/utility/setting/UtilityEmailSettingsController";
import {
  getUtilitySmsSettings,
  putUtilitySmsSettings,
  postUtilitySmsSettingsTest,
  postUtilitySmsSettingsSendTest,
} from "@/controller/utility/setting/UtilitySmsSettingsController";
import {
  getUtilityWhatsAppSettings,
  putUtilityWhatsAppSettings,
  postUtilityWhatsAppWebConnect,
  postUtilityWhatsAppWebDisconnect,
  postUtilityWhatsAppSettingsSendTest,
} from "@/controller/utility/setting/UtilityWhatsAppSettingsController";

const router = Router();

router.get("/email", getUtilityEmailSettings);
router.put("/email", putUtilityEmailSettings);
router.post("/email/test", postUtilityEmailSettingsTest);

router.get("/sms", getUtilitySmsSettings);
router.put("/sms", putUtilitySmsSettings);
router.post("/sms/test", postUtilitySmsSettingsTest);
router.post("/sms/send-test", postUtilitySmsSettingsSendTest);

router.get("/whatsapp", getUtilityWhatsAppSettings);
router.put("/whatsapp", putUtilityWhatsAppSettings);
router.post("/whatsapp/web/connect", postUtilityWhatsAppWebConnect);
router.post("/whatsapp/web/disconnect", postUtilityWhatsAppWebDisconnect);
router.post("/whatsapp/send-test", postUtilityWhatsAppSettingsSendTest);

export default router;
