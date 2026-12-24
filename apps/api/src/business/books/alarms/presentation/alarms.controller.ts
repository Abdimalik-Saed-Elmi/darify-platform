import { Controller, Get, HttpCode, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { ALARM_HANDLERS, type AlarmHandlers } from "../application/alarms";
import { COMPANY_ALARMS_ROUTE, COMPANY_ALARM_SEEN_ROUTE, PLATFORM_ALARMS_ROUTE, PLATFORM_ALARM_SEEN_ROUTE } from "./alarms.routes";

/** THE ALARM LISTS ON NESTJS (ADR-060): every route of Alarm.Routes.ts (admin) and alarmRoutes.ts (global), which are deleted. No route deletes an alarm. */
@Controller()
export class AlarmsController {
  constructor(@Inject(ALARM_HANDLERS) private readonly handlers: AlarmHandlers) {}

  /** GET /admin/alarms (getCompanyAlarms). */
  @Get(COMPANY_ALARMS_ROUTE)
  companyList(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getCompanyAlarms(req as never, res as never);
  }

  /** POST /admin/alarms/:id/seen (markCompanyAlarmSeen). */
  @Post(COMPANY_ALARM_SEEN_ROUTE)
  @HttpCode(200) // Express answered 200 where the handler names no status; Nest would answer a POST 201
  companySeen(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.markCompanyAlarmSeen(req as never, res as never);
  }

  /** GET /global/alarms (getPlatformAlarms). */
  @Get(PLATFORM_ALARMS_ROUTE)
  platformList(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getPlatformAlarms(req as never, res as never);
  }

  /** POST /global/alarms/:id/seen (markPlatformAlarmSeen). */
  @Post(PLATFORM_ALARM_SEEN_ROUTE)
  @HttpCode(200) // Express answered 200 where the handler names no status; Nest would answer a POST 201
  platformSeen(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.markPlatformAlarmSeen(req as never, res as never);
  }
}
