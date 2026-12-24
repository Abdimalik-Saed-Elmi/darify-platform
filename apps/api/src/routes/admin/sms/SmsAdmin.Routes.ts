import { Router } from "express";
import {
  listSmsMessages,
  listSmsBatches,
  getSmsAnalytics,
  listSmsRecipients,
} from "@/controller/admin/sms/SmsAdminController";

// ADR-060: the admin mount's /sms is served by NestJS (src/platform/messaging), every route of it.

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
