import { Controller, Delete, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { BRANCH_USER_HANDLERS, type BranchUserHandlers } from "../application/branch-users";
import { BRANCH_USER_BY_ID_ROUTE, BRANCH_USERS_ROUTE } from "./branch-users.routes";

/** A BUILDING'S LOGINS ON NESTJS (ADR-060): every route of BranchUsers.Routes.ts, which is deleted. */
@Controller()
export class BranchUsersController {
  constructor(@Inject(BRANCH_USER_HANDLERS) private readonly handlers: BranchUserHandlers) {}

  /** GET /branches/:branchId/users (getBranchUsers). */
  @Get(BRANCH_USERS_ROUTE)
  list(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getBranchUsers(req as never, res as never);
  }

  /** GET /branches/:branchId/users/:userId (getBranchUserById). */
  @Get(BRANCH_USER_BY_ID_ROUTE)
  byId(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getBranchUserById(req as never, res as never);
  }

  /** POST /branches/:branchId/users (createBranchUser). */
  @Post(BRANCH_USERS_ROUTE)
  create(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createBranchUser(req as never, res as never);
  }

  /** PUT /branches/:branchId/users/:userId (updateBranchUser). */
  @Put(BRANCH_USER_BY_ID_ROUTE)
  update(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateBranchUser(req as never, res as never);
  }

  /** DELETE /branches/:branchId/users/:userId (deleteBranchUser). */
  @Delete(BRANCH_USER_BY_ID_ROUTE)
  remove(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.deleteBranchUser(req as never, res as never);
  }
}
