import type express from "express";
import { RequestMethod } from "@nestjs/common";
import { authenticateForAppEnrolment, optionalAuth } from "@/middlewares/auth";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { SignInModule } from "@/platform/sign-in/sign-in.module";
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
  PASSWORD_CONFIRM_ROUTE,
  PASSWORD_REQUEST_OTP_ROUTE,
  PROFILE_ROUTE,
  REFRESH_ROUTE,
  RESET_PASSWORD_ROUTE,
  VERIFY_OTP_ROUTE,
} from "@/platform/sign-in/presentation/sign-in.routes";
import { authLimiter, profileLimiter } from "@/lib/route-limiters";
import { passwordOtpLimiter } from "@/routes/settings/settings.Routes";
import type { AreaBinder } from "./index";

const { GET, POST } = RequestMethod;

/**
 * SIGN-IN, AND A LOGIN'S OWN PASSWORD (ADR-060, lane 4). Express mounted no guard on /auth: each route named its own, and so it
 * does here, in the same order. None of them reads req.params.
 *
 *   POST /auth/login, /auth/verify-otp       public: authLimiter alone
 *   POST /auth/logout                        no guard: a session that has ended can still be cleared
 *   POST /auth/refresh                       authenticate
 *   GET  /auth/profile                       authenticate, profileLimiter
 *   GET  /auth/check                         optionalAuth: it refuses nobody
 *   GET  /auth/app                           authenticateForAppEnrolment: a session, or the token that may only set up the app
 *   POST /auth/app/start, /auth/app/confirm  authenticateForAppEnrolment
 *   POST /auth/app/off                       authenticate: the token that may only set up the app is refused
 *   GET  /auth/invitation/:token             public: authLimiter alone
 *   POST /auth/invitation/:token/accept      public: authLimiter alone
 *   POST /settings/reset-password            authenticate, passwordOtpLimiter
 *   POST /settings/password/request-otp      authenticate, passwordOtpLimiter
 *   POST /settings/password/confirm          authenticate, passwordOtpLimiter
 *
 * EACH LIMITER IS THE ONE INSTANCE THERE IS (src/lib/route-limiters.ts, settings.Routes.ts), not one like it: it keeps the count, and routes share it. authLimiter counts
 * refused sign-ins, codes and invitations together; passwordOtpLimiter counts the three password routes together.
 *
 * An undecodable :token failed at the route itself, before its limiter: the app's own front and no more.
 */
export const signInBinder: AreaBinder = {
  area: "lane 4: sign-in and a login's own password",
  modules: () => [SignInModule.register()],
  bind(ctx) {
    const behind = (...guards: unknown[]) => ctx.legacyChain(guards as express.RequestHandler[]);
    ctx.gateway.use(undecodableParamOf(behind(), [INVITATION_ROUTE, INVITATION_ACCEPT_ROUTE]));

    ctx.consumer.apply(behind(ctx.authn, profileLimiter)).forRoutes({ path: PROFILE_ROUTE, method: GET });
    ctx.consumer.apply(behind(optionalAuth)).forRoutes({ path: AUTH_CHECK_ROUTE, method: GET });
    ctx.consumer.apply(behind(authenticateForAppEnrolment)).forRoutes({ path: APP_ROUTE, method: GET }, { path: APP_START_ROUTE, method: POST }, { path: APP_CONFIRM_ROUTE, method: POST });
    ctx.consumer.apply(behind(ctx.authn)).forRoutes({ path: APP_OFF_ROUTE, method: POST }, { path: REFRESH_ROUTE, method: POST });
    ctx.consumer.apply(behind()).forRoutes({ path: LOGOUT_ROUTE, method: POST });
    ctx.consumer
      .apply(behind(authLimiter))
      .forRoutes({ path: LOGIN_ROUTE, method: POST }, { path: VERIFY_OTP_ROUTE, method: POST }, { path: INVITATION_ROUTE, method: GET }, { path: INVITATION_ACCEPT_ROUTE, method: POST });
    ctx.consumer.apply(behind(ctx.authn, passwordOtpLimiter)).forRoutes({ path: RESET_PASSWORD_ROUTE, method: POST }, { path: PASSWORD_REQUEST_OTP_ROUTE, method: POST }, { path: PASSWORD_CONFIRM_ROUTE, method: POST });
  },
};
