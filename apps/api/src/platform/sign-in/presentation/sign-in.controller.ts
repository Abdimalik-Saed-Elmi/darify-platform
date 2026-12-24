import { Controller, Get, Inject, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { SIGN_IN_HANDLERS, type SignInHandlers } from "../application/sign-in";
import { APP_ROUTE, AUTH_CHECK_ROUTE, INVITATION_ROUTE, PROFILE_ROUTE } from "./sign-in.routes";

/** SIGN-IN ON NESTJS (ADR-060). Each handler names its own status on every path, and sets its own cookies. */
@Controller()
export class SignInController {
  constructor(@Inject(SIGN_IN_HANDLERS) private readonly handlers: SignInHandlers) {}

  /** GET /auth/profile: the signed-in login, its Company and its Buildings (getProfile). */
  @Get(PROFILE_ROUTE)
  profile(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getProfile(req as never, res as never);
  }

  /** GET /auth/check: whether the request is signed in; it refuses nobody (checkAuth). */
  @Get(AUTH_CHECK_ROUTE)
  check(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.checkAuth(req as never, res as never);
  }

  /** GET /auth/app: the login's own authenticator app (appStatus). */
  @Get(APP_ROUTE)
  app(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.appStatus(req as never, res as never);
  }

  /** GET /auth/invitation/:token: public; the link by which a new login sets its password (checkInvitation). */
  @Get(INVITATION_ROUTE)
  invitation(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.checkInvitation(req as never, res as never);
  }
}
