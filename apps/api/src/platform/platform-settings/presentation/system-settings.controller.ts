import { Controller, Get, Inject, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { SYSTEM_SETTINGS_HANDLERS, type SystemSettingsHandlers } from "../application/system-settings";
import { SYSTEM_EXPORT_ROUTE, SYSTEM_HEALTH_ROUTE, SYSTEM_SETTINGS_ROUTE } from "./system-settings.routes";

/** THE PLATFORM'S SYSTEM SETTINGS ON NESTJS (ADR-060): every route of settingsRoutes.ts, which is deleted. */
@Controller()
export class SystemSettingsController {
  constructor(@Inject(SYSTEM_SETTINGS_HANDLERS) private readonly handlers: SystemSettingsHandlers) {}

  /** GET /global/settings/system (getSystemSettings). */
  @Get(SYSTEM_SETTINGS_ROUTE)
  get(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getSystemSettings(req as never, res as never);
  }

  /** PUT /global/settings/system (updateSystemSettings). */
  @Put(SYSTEM_SETTINGS_ROUTE)
  update(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateSystemSettings(req as never, res as never);
  }

  /** GET /global/settings/health (getSystemHealth). */
  @Get(SYSTEM_HEALTH_ROUTE)
  health(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getSystemHealth(req as never, res as never);
  }

  /** GET /global/settings/export (exportSystemConfig). */
  @Get(SYSTEM_EXPORT_ROUTE)
  export(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.exportSystemConfig(req as never, res as never);
  }
}
