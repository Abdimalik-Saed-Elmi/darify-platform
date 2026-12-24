import { Controller, Get, Inject, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { MODULE_ACCESS_HANDLERS, type ModuleAccessHandlers } from "../application/module-access";
import { MODULE_ACCESS_ROUTE, USER_MODULE_ACCESS_ROUTE } from "./module-access.routes";

/** A COMPANY'S MODULE ACCESS ON NESTJS (ADR-060): both routes of ModuleAccess.Routes.ts, which is deleted. */
@Controller()
export class ModuleAccessController {
  constructor(@Inject(MODULE_ACCESS_HANDLERS) private readonly handlers: ModuleAccessHandlers) {}

  /** GET /module-access (getModuleAccess). */
  @Get(MODULE_ACCESS_ROUTE)
  get(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getModuleAccess(req as never, res as never);
  }

  /** PUT /module-access/users/:userId/:capability (putUserModuleAccess). */
  @Put(USER_MODULE_ACCESS_ROUTE)
  setForUser(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.putUserModuleAccess(req as never, res as never);
  }
}
