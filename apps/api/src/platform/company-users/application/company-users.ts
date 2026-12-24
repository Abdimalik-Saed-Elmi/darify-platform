/**
 * A COMPANY'S USERS ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions the Express router called, UNCHANGED and where they were (src/controller/admin/user/CompanyUsers.Controller.ts).
 * Each reads the request and writes the response itself, so every check runs in the same order, with the same transactions,
 * audit rows and answers. The controller is given them by token and never imports infrastructure (ADR-057's layer rule); the
 * guard chain is the composition root's (src/routes/nest/binders/company-users.ts).
 */
export const COMPANY_USERS_HANDLERS = Symbol("COMPANY_USERS_HANDLERS");

export type CompanyUsersHandler = (req: never, res: never) => Promise<unknown>;

export interface CompanyUsersHandlers {
  getCompanyUsers: CompanyUsersHandler;
  createCompanyUser: CompanyUsersHandler;
  getCompanyUserById: CompanyUsersHandler;
  updateCompanyUser: CompanyUsersHandler;
  toggleCompanyUserTwoFactor: CompanyUsersHandler;
  toggleCompanyUserStatus: CompanyUsersHandler;
  unlockCompanyUser: CompanyUsersHandler;
  resetCompanyUserApp: CompanyUsersHandler;
  deleteCompanyUser: CompanyUsersHandler;
}
