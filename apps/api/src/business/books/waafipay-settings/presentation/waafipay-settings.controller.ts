import { Controller, Get, HttpCode, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { WAAFIPAY_SETTINGS_HANDLERS, type WaafiPaySettingsHandlers } from "../application/waafipay-settings";
import { WAAFIPAY_SETTINGS_ROUTE, WAAFIPAY_SETTINGS_TEST_ROUTE } from "./waafipay-settings.routes";

/** A COMPANY'S WAAFIPAY SETTINGS ON NESTJS (ADR-060): every route of waafipay.Routes.ts, which is deleted. */
@Controller()
export class WaafiPaySettingsController {
  constructor(@Inject(WAAFIPAY_SETTINGS_HANDLERS) private readonly handlers: WaafiPaySettingsHandlers) {}

  /** GET /settings/waafipay (getWaafiPaySettings). */
  @Get(WAAFIPAY_SETTINGS_ROUTE)
  get(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getWaafiPaySettings(req as never, res as never);
  }

  /** PUT /settings/waafipay (putWaafiPaySettings). */
  @Put(WAAFIPAY_SETTINGS_ROUTE)
  update(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.putWaafiPaySettings(req as never, res as never);
  }

  /** POST /settings/waafipay/test (postWaafiPaySettingsTest). */
  @Post(WAAFIPAY_SETTINGS_TEST_ROUTE)
  @HttpCode(200) // Express answered 200 where the handler names no status; Nest would answer a POST 201
  test(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.postWaafiPaySettingsTest(req as never, res as never);
  }
}
