import { Controller, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import { passwordConfirmationSchema } from "@/lib/password-rules";
import { SIGN_IN_HANDLERS, type SignInHandlers } from "../application/sign-in";
import {
  APP_CONFIRM_ROUTE,
  APP_OFF_ROUTE,
  APP_ROUTE,
  APP_START_ROUTE,
  AUTH_CHECK_ROUTE,
  INVITATION_ACCEPT_ROUTE,
  INVITATION_ROUTE,
  LOGIN_ROUTE,
  LOGOUT_ROUTE,
  PROFILE_ROUTE,
  REFRESH_ROUTE,
  VERIFY_OTP_ROUTE,
} from "./sign-in.routes";

/** SIGN-IN ON NESTJS (ADR-060). Each handler names its own status on every path, and sets its own cookies. */
@Controller()
export class SignInController {
  constructor(@Inject(SIGN_IN_HANDLERS) private readonly handlers: SignInHandlers) {}

  /** POST /auth/login: the address and the password, and the code of the app where the login has one (login). */
  @Post(LOGIN_ROUTE)
  login(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.login(req as never, res as never);
  }

  /** POST /auth/verify-otp: the second step, with the code that was sent (verifyOTP). */
  @Post(VERIFY_OTP_ROUTE)
  verifyOtp(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.verifyOTP(req as never, res as never);
  }

  /** POST /auth/logout: ends the session and clears its cookie; it refuses nobody (logout). */
  @Post(LOGOUT_ROUTE)
  logout(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.logout(req as never, res as never);
  }

  /** POST /auth/refresh: a new token for the one given, which ends (refreshToken). */
  @Post(REFRESH_ROUTE)
  refresh(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.refreshToken(req as never, res as never);
  }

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

  /** POST /auth/app/start: a new key, waiting for its first code (startApp). */
  @Post(APP_START_ROUTE)
  startApp(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.startApp(req as never, res as never);
  }

  /** POST /auth/app/confirm: the first code turns the app on (confirmAppSetup). */
  @Post(APP_CONFIRM_ROUTE)
  confirmApp(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.confirmAppSetup(req as never, res as never);
  }

  /** POST /auth/app/off: off, with a code of the app or a recovery code (switchAppOff). */
  @Post(APP_OFF_ROUTE)
  switchAppOff(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.switchAppOff(req as never, res as never);
  }

  /** GET /auth/invitation/:token: public; the link by which a new login sets its password (checkInvitation). */
  @Get(INVITATION_ROUTE)
  invitation(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.checkInvitation(req as never, res as never);
  }

  /** POST /auth/invitation/:token/accept: public; the new login sets its password (acceptInvitationRequest). */
  @Input({ body: passwordConfirmationSchema })
  @Post(INVITATION_ACCEPT_ROUTE)
  acceptInvitation(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.acceptInvitationRequest(req as never, res as never);
  }
}
