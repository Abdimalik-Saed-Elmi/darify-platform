import { Router } from "express";
import { platformWaafiPayWebhook } from "@/controller/public/PlatformWaafiPayWebhookController";

const router = Router();

router.get("/", platformWaafiPayWebhook);
router.post("/", platformWaafiPayWebhook);

export default router;
