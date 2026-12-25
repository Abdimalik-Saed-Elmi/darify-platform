/**
 * The paths of sign-in and of a login's own password that NestJS serves, written ONCE (ADR-060): the controllers register them
 * and src/routes/nest/binders/sign-in.ts puts in front of exactly these what each had on Express.
 */
export const LOGIN_ROUTE = "api/v1/auth/login";
export const VERIFY_OTP_ROUTE = "api/v1/auth/verify-otp";
export const LOGOUT_ROUTE = "api/v1/auth/logout";
export const REFRESH_ROUTE = "api/v1/auth/refresh";
export const PROFILE_ROUTE = "api/v1/auth/profile";
export const AUTH_CHECK_ROUTE = "api/v1/auth/check";
export const APP_ROUTE = "api/v1/auth/app";
export const APP_START_ROUTE = "api/v1/auth/app/start";
export const APP_CONFIRM_ROUTE = "api/v1/auth/app/confirm";
export const APP_OFF_ROUTE = "api/v1/auth/app/off";
export const INVITATION_ROUTE = "api/v1/auth/invitation/:token";
export const INVITATION_ACCEPT_ROUTE = "api/v1/auth/invitation/:token/accept";

export const RESET_PASSWORD_ROUTE = "api/v1/settings/reset-password";
export const PASSWORD_REQUEST_OTP_ROUTE = "api/v1/settings/password/request-otp";
export const PASSWORD_CONFIRM_ROUTE = "api/v1/settings/password/confirm";
