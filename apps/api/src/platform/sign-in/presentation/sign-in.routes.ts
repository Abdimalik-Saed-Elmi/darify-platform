/**
 * The paths of sign-in and of a login's own password that NestJS serves, written ONCE (ADR-060): the controllers register them
 * and src/routes/nest/binders/sign-in.ts puts in front of exactly these what each had on Express.
 */
export const PROFILE_ROUTE = "api/v1/auth/profile";
export const AUTH_CHECK_ROUTE = "api/v1/auth/check";
export const APP_ROUTE = "api/v1/auth/app";
export const INVITATION_ROUTE = "api/v1/auth/invitation/:token";

export const RESET_PASSWORD_ROUTE = "api/v1/settings/reset-password";
export const PASSWORD_REQUEST_OTP_ROUTE = "api/v1/settings/password/request-otp";
