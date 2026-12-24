import { Controller, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { PLATFORM_WAAFIPAY_WEBHOOK_HANDLER, type PlatformWaafiPayWebhookHandler } from "../application/waafipay-webhook";
import { PLATFORM_WAAFIPAY_WEBHOOK_ROUTE } from "./waafipay-webhook.routes";

/**
 * WAAFIPAY'S CALLBACK FOR THE PLATFORM'S SUBSCRIPTIONS (ADR-060). Public: nobody is signed in. GET and POST reach the same handler, as on Express.
 */
@Controller()
export class PlatformWaafiPayWebhookController {
  constructor(@Inject(PLATFORM_WAAFIPAY_WEBHOOK_HANDLER) private readonly handler: PlatformWaafiPayWebhookHandler) {}

  /** GET /webhooks/waafipay/platform (platformWaafiPayWebhook). */
  @Get(PLATFORM_WAAFIPAY_WEBHOOK_ROUTE)
  get(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handler(req as never, res as never);
  }

  /** POST /webhooks/waafipay/platform (platformWaafiPayWebhook). */
  @Post(PLATFORM_WAAFIPAY_WEBHOOK_ROUTE)
  post(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handler(req as never, res as never);
  }
}
