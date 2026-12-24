import { Controller, Delete, Get, Inject, Patch, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { COMPANY_USERS_HANDLERS, type CompanyUsersHandlers } from "../application/company-users";
import { USERS_ROUTES, USER_RESET_APP_ROUTES, USER_ROUTES, USER_STATUS_ROUTES, USER_TWO_FACTOR_ROUTES, USER_UNLOCK_ROUTES } from "./company-users.routes";

/** A COMPANY'S USERS ON NESTJS (ADR-060): every route of CompanyUsers.Routes.ts, which is deleted, on the admin and the manager mount. */
@Controller()
export class CompanyUsersController {
  constructor(@Inject(COMPANY_USERS_HANDLERS) private readonly handlers: CompanyUsersHandlers) {}

  /** GET /users (getCompanyUsers). */
  @Get([USERS_ROUTES.admin, USERS_ROUTES.manager])
  list(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getCompanyUsers(req as never, res as never);
  }

  /** POST /users (createCompanyUser). */
  @Post([USERS_ROUTES.admin, USERS_ROUTES.manager])
  create(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createCompanyUser(req as never, res as never);
  }

  /** GET /users/:userId (getCompanyUserById). */
  @Get([USER_ROUTES.admin, USER_ROUTES.manager])
  get(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getCompanyUserById(req as never, res as never);
  }

  /** PUT /users/:userId (updateCompanyUser). */
  @Put([USER_ROUTES.admin, USER_ROUTES.manager])
  update(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateCompanyUser(req as never, res as never);
  }

  /** PATCH /users/:userId/two-factor (toggleCompanyUserTwoFactor). */
  @Patch([USER_TWO_FACTOR_ROUTES.admin, USER_TWO_FACTOR_ROUTES.manager])
  twoFactor(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.toggleCompanyUserTwoFactor(req as never, res as never);
  }

  /** PATCH /users/:userId/status (toggleCompanyUserStatus). */
  @Patch([USER_STATUS_ROUTES.admin, USER_STATUS_ROUTES.manager])
  status(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.toggleCompanyUserStatus(req as never, res as never);
  }

  /** PATCH /users/:userId/unlock (unlockCompanyUser). */
  @Patch([USER_UNLOCK_ROUTES.admin, USER_UNLOCK_ROUTES.manager])
  unlock(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.unlockCompanyUser(req as never, res as never);
  }

  /** PATCH /users/:userId/reset-app (resetCompanyUserApp). */
  @Patch([USER_RESET_APP_ROUTES.admin, USER_RESET_APP_ROUTES.manager])
  resetApp(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.resetCompanyUserApp(req as never, res as never);
  }

  /** DELETE /users/:userId (deleteCompanyUser). */
  @Delete([USER_ROUTES.admin, USER_ROUTES.manager])
  remove(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.deleteCompanyUser(req as never, res as never);
  }
}
