/**
 * The paths NestJS serves for a Building's logins, written ONCE (ADR-060): admin mount only, under the old /branches name of a
 * Building. src/routes/nest/binders/branch-users.ts puts the admin mount's guards in front of exactly these paths.
 */
export const BRANCH_USERS_ROUTE = "api/v1/admin/branches/:branchId/users";
export const BRANCH_USER_BY_ID_ROUTE = "api/v1/admin/branches/:branchId/users/:userId";
