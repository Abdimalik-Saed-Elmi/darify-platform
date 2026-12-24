/*
 * THE HARNESS LANE `m2-messaging-webhooks` (scripts/postgres-boot/lane-mounts.ts says what a lane is).
 *
 * #121: each lane is its own file, loaded by lane-mounts.ts ONLY when that lane is served, so a lane
 * imports exactly the routers it mounts. The block below is the lane's `if (lane === ...)` block of
 * lane-mounts.ts at c7af2230, moved VERBATIM - its mounts, their order and their comments are unchanged.
 */
import { Router, type Express } from "express";
import { UserRole } from "@prisma/client";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import { requireManagerScope } from "@/utils/manager-scope";
import { smsManagerRoutes } from "@/routes/admin/sms/SmsAdmin.Routes";

/**
 * ADR-060: served by NestJS - the reads of the three public webhooks (src/routes/nest/binders/waafipay-webhooks.ts, hormuud-webhook.ts), the
 * list of automation jobs (src/platform/automation), and the messages (src/routes/nest/binders/messaging.ts).
 * serve-aggregate.ts serves them through the production composition root and adds these claims to the route table.
 */
export const ported = [
  "GET /api/v1/webhooks/waafipay/callback",
  "GET /api/v1/webhooks/waafipay/platform",
  "GET /api/v1/webhooks/hormuud/dlr",
  "GET /api/v1/admin/automation/jobs",
  "GET /api/v1/admin/sms/messages",
  "GET /api/v1/admin/sms/batches",
  "GET /api/v1/admin/sms/analytics",
  "GET /api/v1/admin/sms/recipients",
  "GET /api/v1/admin/messages",
  "GET /api/v1/admin/messages/:id",
  "GET /api/v1/admin/communication/alerts",
  "GET /api/v1/admin/communication/monitor",
  "GET /api/v1/manager/communication",
  "GET /api/v1/global/notifications/messages",
  "GET /api/v1/global/notifications/messages/:threadId",
] as const;

export function mount(app: Express): void {
  /*
   * M2 lane `m2-messaging-webhooks` (ticket 50): the 19 read routes of admin/sms, manager/sms, admin/communication,
   * manager/communication, admin/messages, global/notifications, admin/automation and the three public webhooks. What is left
   * on Express is the manager's SMS section, THE APPLICATION'S OWN ROUTER behind the manager portal's own middleware in its
   * own order (Manager.Routes.ts); `authenticate` is the harness header middleware as in every lane. The rest are `ported`.
   */
  const manager = Router();
  manager.use(requireWritableCompany);
  manager.use(checkRole([UserRole.MANAGER]));
  manager.use(requireManagerScope);
  manager.use("/sms", smsManagerRoutes);
  app.use("/api/v1/manager", manager);
}
