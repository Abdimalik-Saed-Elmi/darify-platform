import { Controller, Delete, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { PLATFORM_USERS_HANDLERS, type PlatformUsersHandlers } from "../application/platform-users";
import { USERS_ROUTE, USER_DELETE_ROUTE, USER_INVITE_ROUTE, USER_RESET_APP_ROUTE, USER_ROUTE, USER_SETUP_ROUTE, USER_UNLOCK_ROUTE, USER_UPDATE_ROUTE } from "./platform-users.routes";

/** PLATFORM STAFF'S LOGINS ON NESTJS (ADR-060): the /user routes of src/routes/global/index.ts, every one of them. */
@Controller()
export class PlatformUsersController {
  constructor(@Inject(PLATFORM_USERS_HANDLERS) private readonly handlers: PlatformUsersHandlers) {}

  /** POST /global/user/setup (createUser). */
  @Post(USER_SETUP_ROUTE)
  create(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createUser(req as never, res as never);
  }

  /** GET /global/user/get (getAllUsers). */
  @Get(USERS_ROUTE)
  list(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getAllUsers(req as never, res as never);
  }

  /** GET /global/user/get-by-id/:id (getUserById). */
  @Get(USER_ROUTE)
  get(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getUserById(req as never, res as never);
  }

  /** PUT /global/user/update/:id (updateUser). */
  @Put(USER_UPDATE_ROUTE)
  update(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateUser(req as never, res as never);
  }

  /** DELETE /global/user/delete/:id (deleteUser). */
  @Delete(USER_DELETE_ROUTE)
  remove(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.deleteUser(req as never, res as never);
  }

  /** POST /global/user/unlock/:id (unlockUser). */
  @Post(USER_UNLOCK_ROUTE)
  unlock(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.unlockUser(req as never, res as never);
  }

  /** POST /global/user/reset-app/:id (resetUserApp). */
  @Post(USER_RESET_APP_ROUTE)
  resetApp(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.resetUserApp(req as never, res as never);
  }

  /** POST /global/user/invite/:id (inviteUserToSetPassword). */
  @Post(USER_INVITE_ROUTE)
  invite(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.inviteUserToSetPassword(req as never, res as never);
  }
}
