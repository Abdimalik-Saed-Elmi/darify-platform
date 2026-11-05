import { Router } from "express";
import {
  postSmsBulk,
  listSmsMessages,
  listSmsBatches,
  getSmsAnalytics,
  listSmsRecipients,
} from "@/controller/admin/sms/SmsAdminController";

const router = Router();

router.post("/bulk", postSmsBulk);
router.get("/messages", listSmsMessages);
router.get("/batches", listSmsBatches);
router.get("/analytics", getSmsAnalytics);
router.get("/recipients", listSmsRecipients);

export default router;
