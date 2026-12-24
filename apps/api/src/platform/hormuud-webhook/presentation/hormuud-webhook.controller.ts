import { Controller, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { HORMUUD_WEBHOOK_HANDLER, type HormuudWebhookHandler } from "../application/hormuud-webhook";
import { HORMUUD_DLR_ROUTE } from "./hormuud-webhook.routes";

/** HORMUUD'S DELIVERY REPORTS (ADR-060). Public: nobody is signed in. GET and POST reach the same handler, as on Express. */
@Controller()
export class HormuudWebhookController {
  constructor(@Inject(HORMUUD_WEBHOOK_HANDLER) private readonly handler: HormuudWebhookHandler) {}

  /** GET /webhooks/hormuud/dlr (hormuudDlrWebhook). */
  @Get(HORMUUD_DLR_ROUTE)
  get(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handler(req as never, res as never);
  }

  /** POST /webhooks/hormuud/dlr (hormuudDlrWebhook). */
  @Post(HORMUUD_DLR_ROUTE)
  post(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handler(req as never, res as never);
  }
}
