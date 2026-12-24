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
  SMS_ANALYTICS_ROUTE,
  SMS_BATCHES_ROUTE,
  SMS_BULK_ROUTE,
  SMS_MESSAGES_ROUTE,
  SMS_RECIPIENTS_ROUTE,
} from "./messaging.routes";

/**
 * THE ADMINISTRATOR'S MESSAGES (ADR-060): the SMS section, the message log, the communication monitor and the chat query. Each handler
 * names its own status, a POST's too.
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

  /** GET /admin/sms/messages. */
  @Input({ query: smsMessagesListSchema })
  @Get(SMS_MESSAGES_ROUTE)
  listSmsMessages(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listSmsMessages(req as never, res as never);
  }

  /** GET /admin/sms/batches. */
  @Get(SMS_BATCHES_ROUTE)
  listSmsBatches(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listSmsBatches(req as never, res as never);
  }

  /** GET /admin/sms/analytics. */
  @Input({ query: smsAnalyticsQuerySchema })
  @Get(SMS_ANALYTICS_ROUTE)
  getSmsAnalytics(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getSmsAnalytics(req as never, res as never);
  }

  /** GET /admin/sms/recipients. */
  @Input({ query: smsRecipientsQuerySchema })
  @Get(SMS_RECIPIENTS_ROUTE)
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
