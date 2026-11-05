import { Router } from "express";
import {
  getPlatformEmailSettings,
  getPlatformSmsSettings,
  getPlatformWhatsAppSettings,
  postPlatformEmailTest,
  postPlatformSmsSendTest,
  postPlatformSmsTest,
  postPlatformWhatsAppSendTest,
  postPlatformWhatsAppWebConnect,
  postPlatformWhatsAppWebDisconnect,
  putPlatformEmailSettings,
  putPlatformSmsSettings,
  putPlatformWhatsAppSettings,
} from "@/controller/global/settings/IntegrationSettingsController";
import {
  getPlatformWaafiPaySettings,
  postPlatformWaafiPayTest,
  putPlatformWaafiPaySettings,
} from "@/controller/global/settings/PlatformWaafiPaySettingsController";

const router = Router();

router.get("/email", getPlatformEmailSettings);
router.put("/email", putPlatformEmailSettings);
router.post("/email/test", postPlatformEmailTest);

router.get("/sms", getPlatformSmsSettings);
router.put("/sms", putPlatformSmsSettings);
router.post("/sms/test", postPlatformSmsTest);
router.post("/sms/send-test", postPlatformSmsSendTest);

router.get("/whatsapp", getPlatformWhatsAppSettings);
router.put("/whatsapp", putPlatformWhatsAppSettings);
router.post("/whatsapp/web/connect", postPlatformWhatsAppWebConnect);
router.post("/whatsapp/web/disconnect", postPlatformWhatsAppWebDisconnect);
router.post("/whatsapp/send-test", postPlatformWhatsAppSendTest);

router.get("/waafipay", getPlatformWaafiPaySettings);
router.put("/waafipay", putPlatformWaafiPaySettings);
router.post("/waafipay/test", postPlatformWaafiPayTest);

export default router;
