import { Controller, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { PLATFORM_WAAFIPAY_SETTINGS_HANDLERS, type PlatformWaafiPaySettingsHandlers } from "../application/platform-waafipay-settings";
import * as R from "./platform-waafipay-settings.routes";

/** THE PLATFORM'S WAAFIPAY SETTINGS ON NESTJS (ADR-060): their routes of integrationSettingsRoutes.ts, which is deleted. */
@Controller()
export class PlatformWaafiPaySettingsController {
  constructor(@Inject(PLATFORM_WAAFIPAY_SETTINGS_HANDLERS) private readonly handlers: PlatformWaafiPaySettingsHandlers) {}

  /** GET /global/settings/integrations/waafipay (getPlatformWaafiPaySettings). */
  @Get(R.PLATFORM_WAAFIPAY_ROUTE)
  get(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getPlatformWaafiPaySettings(req as never, res as never);
  }

  /** PUT /global/settings/integrations/waafipay (putPlatformWaafiPaySettings). */
  @Put(R.PLATFORM_WAAFIPAY_ROUTE)
  save(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.putPlatformWaafiPaySettings(req as never, res as never);
  }

  /** POST /global/settings/integrations/waafipay/test (postPlatformWaafiPayTest). */
  @Post(R.PLATFORM_WAAFIPAY_TEST_ROUTE)
  test(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.postPlatformWaafiPayTest(req as never, res as never);
  }
}
