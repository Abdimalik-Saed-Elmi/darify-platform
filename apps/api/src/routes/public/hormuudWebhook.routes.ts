import { Router } from "express";
import { hormuudDlrWebhook } from "@/controller/public/HormuudWebhookController";

const router = Router();

router.get("/dlr", hormuudDlrWebhook);
router.post("/dlr", hormuudDlrWebhook);

export default router;
