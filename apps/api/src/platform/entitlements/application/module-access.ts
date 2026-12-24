/**
 * A COMPANY'S MODULE ACCESS ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions the Express router called, UNCHANGED and where they were (src/platform/entitlements/entitlement.controller.ts).
 * Each reads the request and writes the response itself, so every check runs in the same order, with the same transactions,
 * audit rows and answers. The controller is given them by token and never imports infrastructure (ADR-057's layer rule); the
 * guard chain is the composition root's (src/routes/nest/binders/module-access.ts).
 */
export const MODULE_ACCESS_HANDLERS = Symbol("MODULE_ACCESS_HANDLERS");

export type ModuleAccessHandler = (req: never, res: never) => Promise<unknown>;

export interface ModuleAccessHandlers {
  getModuleAccess: ModuleAccessHandler;
  putUserModuleAccess: ModuleAccessHandler;
}
