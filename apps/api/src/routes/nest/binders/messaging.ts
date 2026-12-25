import { RequestMethod } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import type express from "express";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { ManagerCommunicationModule } from "@/business/pm/manager-communication/manager-communication.module";
import { MANAGER_COMMUNICATION_ROUTE } from "@/business/pm/manager-communication/presentation/manager-communication.routes";
import { authorize } from "@/middlewares/auth";
import { checkRole } from "@/middlewares/roles";
import { MessagingModule } from "@/platform/messaging/messaging.module";
import * as R from "@/platform/messaging/presentation/messaging.routes";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

const { GET, PATCH, POST } = RequestMethod;

const SMS_READS = [R.SMS_MESSAGES_ROUTES, R.SMS_BATCHES_ROUTES, R.SMS_ANALYTICS_ROUTES, R.SMS_RECIPIENTS_ROUTES];
const ADMIN_ROUTES: BoundRoute[] = [
  { path: R.SMS_BULK_ROUTE, method: POST },
  ...SMS_READS.map((r) => ({ path: r.admin, method: GET })),
  { path: R.OUTBOUND_MESSAGES_ROUTE, method: GET },
  { path: R.OUTBOUND_MESSAGES_ROUTE, method: POST },
  { path: R.OUTBOUND_MESSAGE_BY_ID_ROUTE, method: GET },
  { path: R.COMMUNICATION_ALERTS_ROUTE, method: GET },
  { path: R.COMMUNICATION_MONITOR_ROUTE, method: GET },
  { path: R.CHAT_QUERY_ROUTE, method: POST },
];
const MANAGER_ROUTES: BoundRoute[] = [{ path: MANAGER_COMMUNICATION_ROUTE, method: GET }, ...SMS_READS.map((r) => ({ path: r.manager, method: GET }))];
const INBOX_ROUTES: BoundRoute[] = [
  { path: R.INBOX_ROUTE, method: GET },
  { path: R.INBOX_THREAD_ROUTE, method: GET },
  { path: R.INBOX_ROUTE, method: POST },
  { path: R.INBOX_REPLY_ROUTE, method: POST },
  { path: R.INBOX_READ_ROUTE, method: PATCH },
];

/**
 * MESSAGES (ADR-060, lane 5). No module gate stood on any of them. Each pair is bound EXACTLY ONCE, HEAD not of its own.
 *
 *   /admin/sms, /messages, /communication, /chat   the admin mount's guards
 *   /manager/communication, /sms                   the manager mount's guards
 *   /global/notifications                          the global mount's, then its router's own authenticate and role
 *
 * The inbox's router signed the request in a second time. That is kept, with the same step. The general limit leaves the
 * inbox out by its path (src/platform/request-front.ts), which the chain sees whole, as Express did.
 */
export const messagingBinder: AreaBinder = {
  area: "lane 5: messages",
  modules: () => [MessagingModule.register(), ManagerCommunicationModule.register()],
  bind(ctx) {
    const inbox = ctx.legacyChain([ctx.authn, authorize(UserRole.GLOBAL_ADMIN), ctx.authn, checkRole([UserRole.GLOBAL_ADMIN])] as express.RequestHandler[]);
    ctx.gateway.use(undecodableParamOf(ctx.chains.admin, [R.OUTBOUND_MESSAGE_BY_ID_ROUTE]));
    ctx.gateway.use(undecodableParamOf(inbox, [R.INBOX_THREAD_ROUTE, R.INBOX_REPLY_ROUTE, R.INBOX_READ_ROUTE]));
    ctx.consumer.apply(ctx.chains.admin).forRoutes(...ADMIN_ROUTES);
    ctx.consumer.apply(ctx.chains.manager).forRoutes(...MANAGER_ROUTES);
    ctx.consumer.apply(inbox).forRoutes(...INBOX_ROUTES);
  },
};
