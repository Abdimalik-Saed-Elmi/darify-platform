import { Controller, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import { chatMessageSchema } from "@/validation/admin/chat/ChatValidation";
import { outboundMessageListQuerySchema, outboundMessageSendSchema } from "@/validation/admin/message/OutboundMessageValidation";
import { smsAnalyticsQuerySchema, smsBulkSchema, smsMessagesListSchema, smsRecipientsQuerySchema } from "@/validation/admin/sms/SmsBulkValidation";
import { MESSAGING_HANDLERS, type MessagingHandlers } from "../application/messaging";
import {
  CHAT_QUERY_ROUTE,
  COMMUNICATION_ALERTS_ROUTE,
  COMMUNICATION_MONITOR_ROUTE,
  OUTBOUND_MESSAGE_BY_ID_ROUTE,
  OUTBOUND_MESSAGES_ROUTE,
  SMS_ANALYTICS_ROUTES,
  SMS_BATCHES_ROUTES,
  SMS_BULK_ROUTE,
  SMS_MESSAGES_ROUTES,
  SMS_RECIPIENTS_ROUTES,
} from "./messaging.routes";

/**
 * THE ADMINISTRATOR'S MESSAGES, AND THE MANAGER'S SMS SECTION (ADR-060): the SMS section, the message log, the communication monitor and the chat query. Each handler
 * names its own status, a POST's too.
 *
 * The building manager has the SMS section too (round 10 H2, option b), read-only: its four reads, each kept to the manager's Buildings by
 * the handler through sms-manager-scope.ts. There is no send route on his mount, so POST /manager/sms/bulk stays 404.
 */
@Controller()
export class MessagingController {
  constructor(@Inject(MESSAGING_HANDLERS) private readonly handlers: MessagingHandlers) {}

  /** POST /admin/sms/bulk. It sends: each SMS costs money. */
  @Input({ body: smsBulkSchema })
  @Post(SMS_BULK_ROUTE)
  postSmsBulk(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.postSmsBulk(req as never, res as never);
  }

  /** GET /admin/sms/messages and /manager/sms/messages. */
  @Input({ query: smsMessagesListSchema })
  @Get([SMS_MESSAGES_ROUTES.admin, SMS_MESSAGES_ROUTES.manager])
  listSmsMessages(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listSmsMessages(req as never, res as never);
  }

  /** GET /admin/sms/batches and /manager/sms/batches. */
  @Get([SMS_BATCHES_ROUTES.admin, SMS_BATCHES_ROUTES.manager])
  listSmsBatches(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listSmsBatches(req as never, res as never);
  }

  /** GET /admin/sms/analytics and /manager/sms/analytics. */
  @Input({ query: smsAnalyticsQuerySchema })
  @Get([SMS_ANALYTICS_ROUTES.admin, SMS_ANALYTICS_ROUTES.manager])
  getSmsAnalytics(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getSmsAnalytics(req as never, res as never);
  }

  /** GET /admin/sms/recipients and /manager/sms/recipients. */
  @Input({ query: smsRecipientsQuerySchema })
  @Get([SMS_RECIPIENTS_ROUTES.admin, SMS_RECIPIENTS_ROUTES.manager])
  listSmsRecipients(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listSmsRecipients(req as never, res as never);
  }

  /** GET /admin/messages. */
  @Input({ query: outboundMessageListQuerySchema })
  @Get(OUTBOUND_MESSAGES_ROUTE)
  listOutboundMessages(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listOutboundMessages(req as never, res as never);
  }

  /** POST /admin/messages. It sends one message. */
  @Input({ body: outboundMessageSendSchema })
  @Post(OUTBOUND_MESSAGES_ROUTE)
  sendOutboundMessage(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.sendOutboundMessageHandler(req as never, res as never);
  }

  /** GET /admin/messages/:id. */
  @Get(OUTBOUND_MESSAGE_BY_ID_ROUTE)
  getOutboundMessage(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getOutboundMessage(req as never, res as never);
  }

  /** GET /admin/communication/alerts. */
  @Get(COMMUNICATION_ALERTS_ROUTE)
  getCommunicationAlerts(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getAdminCommunicationAlerts(req as never, res as never);
  }

  /** GET /admin/communication/monitor. */
  @Get(COMMUNICATION_MONITOR_ROUTE)
  getCommunicationMonitor(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getAdminCommunicationMonitor(req as never, res as never);
  }

  /** POST /admin/chat/query. */
  @Input({ body: chatMessageSchema })
  @Post(CHAT_QUERY_ROUTE)
  queryChat(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.queryAdminChat(req as never, res as never);
  }
}
