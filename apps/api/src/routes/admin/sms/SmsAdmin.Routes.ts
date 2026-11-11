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

/**
 * The building manager's SMS section (round 10 H2, option b): read-only. Logs, batches,
 * analytics and recipients, each scoped to the manager's Buildings by the controller through
 * sms-manager-scope.ts. There is no send route here, so POST /sms/bulk stays 404 for a manager.
 */
export const smsManagerRoutes = Router();
smsManagerRoutes.get("/messages", listSmsMessages);
smsManagerRoutes.get("/batches", listSmsBatches);
smsManagerRoutes.get("/analytics", getSmsAnalytics);
smsManagerRoutes.get("/recipients", listSmsRecipients);
