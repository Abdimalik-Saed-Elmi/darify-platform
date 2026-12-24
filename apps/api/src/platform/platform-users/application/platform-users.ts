/**
 * PLATFORM STAFF'S LOGINS ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions the Express router called, UNCHANGED and where they were (src/controller/global/user/UserController.ts and UserInvitationController.ts).
 * Each reads the request and writes the response itself, so every check runs in the same order, with the same transactions,
 * audit rows and answers. The controller is given them by token and never imports infrastructure (ADR-057's layer rule); the
 * guard chain is the composition root's (src/routes/nest/binders/platform-users.ts).
 */
export const PLATFORM_USERS_HANDLERS = Symbol("PLATFORM_USERS_HANDLERS");

export type PlatformUsersHandler = (req: never, res: never) => Promise<unknown>;

export interface PlatformUsersHandlers {
  createUser: PlatformUsersHandler;
  getAllUsers: PlatformUsersHandler;
  getUserById: PlatformUsersHandler;
  updateUser: PlatformUsersHandler;
  deleteUser: PlatformUsersHandler;
  unlockUser: PlatformUsersHandler;
  resetUserApp: PlatformUsersHandler;
  inviteUserToSetPassword: PlatformUsersHandler;
}
