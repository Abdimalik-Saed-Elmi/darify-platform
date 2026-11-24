import { Router } from "express";
import { waafiPayCallbackWebhook } from "@/controller/public/WaafiPayWebhookController";

const router = Router();

router.get("/callback", waafiPayCallbackWebhook);
router.post("/callback", waafiPayCallbackWebhook);

export default router;
