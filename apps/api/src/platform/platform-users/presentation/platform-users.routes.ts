/**
 * The paths NestJS serves for platform staff's logins, written ONCE (ADR-060), on the global mount only.
 * src/routes/nest/binders/platform-users.ts puts the guards in front of exactly these paths.
 */
export const USER_SETUP_ROUTE = "api/v1/global/user/setup";
export const USERS_ROUTE = "api/v1/global/user/get";
export const USER_ROUTE = "api/v1/global/user/get-by-id/:id";
export const USER_UPDATE_ROUTE = "api/v1/global/user/update/:id";
export const USER_DELETE_ROUTE = "api/v1/global/user/delete/:id";
export const USER_UNLOCK_ROUTE = "api/v1/global/user/unlock/:id";
export const USER_RESET_APP_ROUTE = "api/v1/global/user/reset-app/:id";
export const USER_INVITE_ROUTE = "api/v1/global/user/invite/:id";
