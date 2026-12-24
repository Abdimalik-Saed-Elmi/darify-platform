/**
 * A BUILDING'S LOGINS ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions BranchUsers.Routes.ts called, UNCHANGED and where they were
 * (src/controller/admin/branch/BranchUsers.Controller.ts). Each reads the request and writes the response itself, so every
 * check runs in the same order, with the same transactions, audit rows and answers. The controller is given them by token
 * and never imports infrastructure (ADR-057's layer rule); the guard chain is the composition root's
 * (src/routes/nest/binders/branch-users.ts), as the admin mount owned it.
 */
export const BRANCH_USER_HANDLERS = Symbol("BRANCH_USER_HANDLERS");

export type BranchUserHandler = (req: never, res: never) => Promise<unknown>;

export interface BranchUserHandlers {
  getBranchUsers: BranchUserHandler;
  getBranchUserById: BranchUserHandler;
  createBranchUser: BranchUserHandler;
  updateBranchUser: BranchUserHandler;
  deleteBranchUser: BranchUserHandler;
}
