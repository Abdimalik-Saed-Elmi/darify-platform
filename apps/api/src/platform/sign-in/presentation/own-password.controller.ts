import { Controller, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { OWN_PASSWORD_HANDLERS, type OwnPasswordHandlers } from "../application/sign-in";
import { PASSWORD_CONFIRM_ROUTE, PASSWORD_REQUEST_OTP_ROUTE, RESET_PASSWORD_ROUTE } from "./sign-in.routes";

/** A LOGIN'S OWN PASSWORD ON NESTJS (ADR-060). Each handler names its own status on every path. */
@Controller()
export class OwnPasswordController {
  constructor(@Inject(OWN_PASSWORD_HANDLERS) private readonly handlers: OwnPasswordHandlers) {}

  /** POST /settings/reset-password: a new password, given the current one (resetPassword). */
  @Post(RESET_PASSWORD_ROUTE)
  reset(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.resetPassword(req as never, res as never);
  }

  /** POST /settings/password/request-otp: a code for a new password, sent to the login (requestPasswordResetOtp). */
  @Post(PASSWORD_REQUEST_OTP_ROUTE)
  requestOtp(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.requestPasswordResetOtp(req as never, res as never);
  }

  /** POST /settings/password/confirm: a new password, given that code (confirmPasswordResetWithOtp). */
  @Post(PASSWORD_CONFIRM_ROUTE)
  confirm(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.confirmPasswordResetWithOtp(req as never, res as never);
  }
}
