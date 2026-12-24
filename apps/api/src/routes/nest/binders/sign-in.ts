import type express from "express";
import { RequestMethod } from "@nestjs/common";
import { authenticateForAppEnrolment, optionalAuth } from "@/middlewares/auth";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { SignInModule } from "@/platform/sign-in/sign-in.module";
import {
  APP_ROUTE,
  AUTH_CHECK_ROUTE,
  INVITATION_ROUTE,
  PASSWORD_REQUEST_OTP_ROUTE,
  PROFILE_ROUTE,
  RESET_PASSWORD_ROUTE,
} from "@/platform/sign-in/presentation/sign-in.routes";
import { authLimiter, profileLimiter } from "@/routes/authRoutes";
import { passwordOtpLimiter } from "@/routes/settings/settings.Routes";
import type { AreaBinder } from "./index";

const { GET, POST } = RequestMethod;

/**
 * SIGN-IN, AND A LOGIN'S OWN PASSWORD (ADR-060, lane 4). Express mounted no guard on /auth: each route named its own, and so it
 * does here, in the same order. None of them reads req.params.
 *
 *   GET  /auth/profile                       authenticate, profileLimiter
 *   GET  /auth/check                         optionalAuth: it refuses nobody
 *   GET  /auth/app                           authenticateForAppEnrolment: a session, or the token that may only set up the app
 *   GET  /auth/invitation/:token             public: authLimiter alone
 *   POST /settings/reset-password            authenticate, passwordOtpLimiter
 *   POST /settings/password/request-otp      authenticate, passwordOtpLimiter
 *
 * EACH LIMITER IS THE ONE THE EXPRESS ROUTER HOLDS, not one like it: it keeps the count, and routes share it. authLimiter counts
 * refused sign-ins, codes and invitations together; passwordOtpLimiter counts the three password routes together.
 *
 * An undecodable :token failed at the route itself, before its limiter: the app's own front and no more.
 */
export const signInBinder: AreaBinder = {
  area: "lane 4: sign-in and a login's own password",
  modules: () => [SignInModule.register()],
  bind(ctx) {
    const behind = (...guards: unknown[]) => ctx.legacyChain(guards as express.RequestHandler[]);
    ctx.gateway.use(undecodableParamOf(behind(), [INVITATION_ROUTE]));

    ctx.consumer.apply(behind(ctx.authn, profileLimiter)).forRoutes({ path: PROFILE_ROUTE, method: GET });
    ctx.consumer.apply(behind(optionalAuth)).forRoutes({ path: AUTH_CHECK_ROUTE, method: GET });
    ctx.consumer.apply(behind(authenticateForAppEnrolment)).forRoutes({ path: APP_ROUTE, method: GET });
    ctx.consumer.apply(behind(authLimiter)).forRoutes({ path: INVITATION_ROUTE, method: GET });
    ctx.consumer.apply(behind(ctx.authn, passwordOtpLimiter)).forRoutes({ path: RESET_PASSWORD_ROUTE, method: POST }, { path: PASSWORD_REQUEST_OTP_ROUTE, method: POST });
  },
};
