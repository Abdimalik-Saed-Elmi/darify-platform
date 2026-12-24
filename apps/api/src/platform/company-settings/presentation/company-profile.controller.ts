import { Controller, Get, Inject, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { COMPANY_PROFILE_HANDLERS, type CompanyProfileHandlers } from "../application/company-profile";
import { AUTOMATION_SETTINGS_ROUTE, COMPANY_PROFILE_ROUTE, COMPANY_TIME_ZONES_ROUTE } from "./company-settings.routes";

/** A COMPANY'S PROFILE AND ITS AUTOMATION SETTINGS ON NESTJS (ADR-060): the routes left of company-profile.Routes.ts, and both of automation.Routes.ts, which are deleted. */
@Controller()
export class CompanyProfileController {
  constructor(@Inject(COMPANY_PROFILE_HANDLERS) private readonly handlers: CompanyProfileHandlers) {}

  /** GET /settings/company-profile (getCompanyProfile). */
  @Get(COMPANY_PROFILE_ROUTE)
  get(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getCompanyProfile(req as never, res as never);
  }

  /** GET /settings/company-profile/timezones (getCompanyTimeZoneOptions). */
  @Get(COMPANY_TIME_ZONES_ROUTE)
  timeZones(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getCompanyTimeZoneOptions(req as never, res as never);
  }

  /** PUT /settings/company-profile (updateCompanyProfile). */
  @Put(COMPANY_PROFILE_ROUTE)
  update(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateCompanyProfile(req as never, res as never);
  }

  /** GET /settings/automation (getAutomationSettings). */
  @Get(AUTOMATION_SETTINGS_ROUTE)
  automation(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getAutomationSettings(req as never, res as never);
  }

  /** PUT /settings/automation (updateAutomationSettings). */
  @Put(AUTOMATION_SETTINGS_ROUTE)
  updateAutomation(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateAutomationSettings(req as never, res as never);
  }
}
