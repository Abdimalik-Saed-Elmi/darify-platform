import { Controller, Get, HttpCode, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { AUTOMATION_HANDLERS, type AutomationHandlers } from "../application/automation";
import { AUTOMATION_JOBS_ROUTE, AUTOMATION_RUN_ROUTE } from "./automation.routes";

/** A COMPANY'S AUTOMATION JOBS ON NESTJS (ADR-060): both routes of Automation.Routes.ts, which is deleted. */
@Controller()
export class AutomationController {
  constructor(@Inject(AUTOMATION_HANDLERS) private readonly handlers: AutomationHandlers) {}

  /** GET /automation/jobs (listAutomationJobs). */
  @Get(AUTOMATION_JOBS_ROUTE)
  jobs(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listAutomationJobs(req as never, res as never);
  }

  /** POST /automation/run/:jobName (runAutomationJob). */
  @Post(AUTOMATION_RUN_ROUTE)
  @HttpCode(200) // Express answered 200 where the handler names no status; Nest would answer a POST 201
  run(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.runAutomationJob(req as never, res as never);
  }
}
