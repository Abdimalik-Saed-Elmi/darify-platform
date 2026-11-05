import { Router } from "express";

import {

  getWhatsAppSettings,

  postWhatsAppSettingsSendTest,

  postWhatsAppWebConnect,

  postWhatsAppWebDisconnect,

  putWhatsAppSettings,

} from "@/controller/admin/setting/WhatsAppSettingsController";



const router = Router();



router.get("/", getWhatsAppSettings);

router.put("/", putWhatsAppSettings);

router.post("/web/connect", postWhatsAppWebConnect);

router.post("/web/disconnect", postWhatsAppWebDisconnect);

router.post("/send-test", postWhatsAppSettingsSendTest);



export default router;

