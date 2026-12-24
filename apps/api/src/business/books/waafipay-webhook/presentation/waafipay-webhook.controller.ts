import { Controller, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { WAAFIPAY_WEBHOOK_HANDLER, type WaafiPayWebhookHandler } from "../application/waafipay-webhook";
import { WAAFIPAY_CALLBACK_ROUTE } from "./waafipay-webhook.routes";

/**
 * WAAFIPAY'S CALLBACK FOR A COMPANY'S PAYMENTS (ADR-060). Public: nobody is signed in. GET and POST reach the same handler, as on Express.
 */
@Controller()
export class WaafiPayWebhookController {
  constructor(@Inject(WAAFIPAY_WEBHOOK_HANDLER) private readonly handler: WaafiPayWebhookHandler) {}

  /** GET /webhooks/waafipay/callback (waafiPayCallbackWebhook). */
  @Get(WAAFIPAY_CALLBACK_ROUTE)
  get(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handler(req as never, res as never);
  }

  /** POST /webhooks/waafipay/callback (waafiPayCallbackWebhook). */
  @Post(WAAFIPAY_CALLBACK_ROUTE)
  post(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handler(req as never, res as never);
  }
}
