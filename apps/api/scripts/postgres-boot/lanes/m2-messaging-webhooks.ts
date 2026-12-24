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
import { authorize } from "@/middlewares/auth";
import { getManagerCommunication } from "@/controller/manager/ManagerController";
import smsAdminRoutes, { smsManagerRoutes } from "@/routes/admin/sms/SmsAdmin.Routes";
import outboundMessageRoutes from "@/routes/admin/message/OutboundMessage.Routes";
import communicationAdminRoutes from "@/routes/admin/communication/CommunicationAdmin.Routes";
import notificationRoutes from "@/routes/global/notificationRoutes";
import hormuudWebhookRoutes from "@/routes/public/hormuudWebhook.routes";

/**
 * ADR-060: the two reads of the WaafiPay webhooks are served by NestJS (src/routes/nest/binders/waafipay-webhooks.ts), and so is
 * the list of automation jobs (src/platform/automation).
 * serve-aggregate.ts serves them through the production composition root and adds these claims to the route table.
 */
export const ported = [
  "GET /api/v1/webhooks/waafipay/callback",
  "GET /api/v1/webhooks/waafipay/platform",
  "GET /api/v1/admin/automation/jobs",
] as const;

/**
 * notificationRoutes.ts declares its handlers as module-local consts and calls the REAL `authenticate`
 * (a JWT check) on its own router, so it cannot be mounted whole. This takes THE APPLICATION'S OWN
 * handler function out of that router's own route table, by path and method - nothing re-implemented,
 * and src/ unchanged. A route that is not there is a boot failure, never a silent fallback.
 */
function handlerOf(router: Router, routePath: string, method: "get"): (...args: never[]) => unknown {
  const stack = (router as unknown as { stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (...args: never[]) => unknown }> } }> }).stack;
  const layer = stack.find((l) => l.route && l.route.path === routePath && l.route.methods[method]);
  if (!layer || !layer.route) throw new Error(`m2-messaging-webhooks: the application's router has no ${method.toUpperCase()} ${routePath}`);
  const handlers = layer.route.stack;
  if (handlers.length !== 1) throw new Error(`m2-messaging-webhooks: ${method.toUpperCase()} ${routePath} has ${handlers.length} handlers; expected exactly 1`);
  return handlers[0].handle;
}

export function mount(app: Express): void {
  /*
   * M2 lane `m2-messaging-webhooks` (ticket 50): the 19 read routes of admin/sms, manager/sms,
   * admin/communication, manager/communication, admin/messages, global/notifications,
   * admin/automation and the three public webhooks. The APPLICATION'S OWN ROUTERS, imported whole
   * where they do not call the real `authenticate` themselves, behind each portal's own middleware
   * in its own order; `authenticate` is the harness header middleware as in every lane.
   */
  // admin: routes/admin/index.ts:101-104 (requireWritableCompany, authorize(ADMIN)), then :179-181, :242.
  const admin = Router();
  admin.use(requireWritableCompany);
  admin.use(authorize(UserRole.ADMIN));
  admin.use("/sms", smsAdminRoutes);
  admin.use("/messages", outboundMessageRoutes);
  admin.use("/communication", communicationAdminRoutes);
  // ADR-060: /automation is served by NestJS; see `ported`.
  app.use("/api/v1/admin", admin);

  // manager: Manager.Routes.ts:59-62 then :65 and :92.
  const manager = Router();
  manager.use(requireWritableCompany);
  manager.use(checkRole([UserRole.MANAGER]));
  manager.use(requireManagerScope);
  manager.get("/communication", getManagerCommunication);
  manager.use("/sms", smsManagerRoutes);
  app.use("/api/v1/manager", manager);

  // global: routes/global/index.ts:52 authorize(GLOBAL_ADMIN), then :87 /notifications, whose own
  // router adds (authenticate: harness) and checkRole(["GLOBAL_ADMIN"]) (notificationRoutes.ts:29-31).
  const global = Router();
  global.use(authorize(UserRole.GLOBAL_ADMIN));
  const notifications = Router();
  notifications.use(checkRole(["GLOBAL_ADMIN"]));
  notifications.get("/messages", handlerOf(notificationRoutes, "/messages", "get") as never);
  notifications.get("/messages/:threadId", handlerOf(notificationRoutes, "/messages/:threadId", "get") as never);
  global.use("/notifications", notifications);
  app.use("/api/v1/global", global);

  // public webhooks: src/index.ts:264-266, in that order, no authentication.
  app.use("/api/v1/webhooks/hormuud", hormuudWebhookRoutes);
  // ADR-060: the two WaafiPay webhooks this mounted are `ported` claims above.
  return;
}
