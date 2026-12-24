/**
 * The paths NestJS serves for a Company's users, written ONCE (ADR-060): the same nine routes on the admin and the manager mount.
 * src/routes/nest/binders/company-users.ts puts each mount's guards in front of exactly these paths.
 */
const onBothMounts = <P extends string>(path: P) => ({ admin: `api/v1/admin/users${path}`, manager: `api/v1/manager/users${path}` }) as const;

export const USERS_ROUTES = onBothMounts("");
export const USER_ROUTES = onBothMounts("/:userId");
export const USER_TWO_FACTOR_ROUTES = onBothMounts("/:userId/two-factor");
export const USER_STATUS_ROUTES = onBothMounts("/:userId/status");
export const USER_UNLOCK_ROUTES = onBothMounts("/:userId/unlock");
export const USER_RESET_APP_ROUTES = onBothMounts("/:userId/reset-app");
