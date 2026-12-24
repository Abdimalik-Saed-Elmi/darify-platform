import { Controller, Get, Inject, Patch, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { PLATFORM_INBOX_HANDLERS, type PlatformInboxHandlers } from "../application/messaging";
import { INBOX_READ_ROUTE, INBOX_REPLY_ROUTE, INBOX_ROUTE, INBOX_THREAD_ROUTE } from "./messaging.routes";

/** THE PLATFORM'S INBOX (ADR-060), in notificationRoutes.ts's order. Messaging is not enabled: it lists nothing and sends nothing. */
@Controller()
export class PlatformInboxController {
  constructor(@Inject(PLATFORM_INBOX_HANDLERS) private readonly handlers: PlatformInboxHandlers) {}

  /** GET /global/notifications/messages. */
  @Get(INBOX_ROUTE)
  getMessages(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getMessages(req as never, res as never);
  }

  /** GET /global/notifications/messages/:threadId. */
  @Get(INBOX_THREAD_ROUTE)
  getMessageThread(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getMessageThread(req as never, res as never);
  }

  /** POST /global/notifications/messages. */
  @Post(INBOX_ROUTE)
  sendMessage(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.sendMessage(req as never, res as never);
  }

  /** POST /global/notifications/messages/:threadId/reply. */
  @Post(INBOX_REPLY_ROUTE)
  replyToMessage(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.replyToMessage(req as never, res as never);
  }

  /** PATCH /global/notifications/messages/:threadId/read. */
  @Patch(INBOX_READ_ROUTE)
  markAsRead(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.markAsRead(req as never, res as never);
  }
}
