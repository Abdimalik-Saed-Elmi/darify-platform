/**
 * THE SERVICE PROVIDERS OF A COMPANY AND THEIR LOGINS ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions the Express router called, UNCHANGED and where they were (src/controller/admin/utility). Each reads
 * the request and writes the response itself, so every check runs in the same order with the same answers. The controller is
 * given them by token and never imports infrastructure (ADR-057's layer rule); the guard chain is the composition root's
 * (src/routes/nest/binders/utility.ts).
 */
export const SERVICE_PROVIDERS_HANDLERS = Symbol("SERVICE_PROVIDERS_HANDLERS");

export type ServiceProvidersHandler = (req: never, res: never) => Promise<unknown>;

export interface ServiceProvidersHandlers {
  listUtilityCompanies: ServiceProvidersHandler;
  listAssignableUtilityUsers: ServiceProvidersHandler;
  createUtilityCompany: ServiceProvidersHandler;
  getUtilityCompanyById: ServiceProvidersHandler;
  updateUtilityCompany: ServiceProvidersHandler;
  deleteUtilityCompany: ServiceProvidersHandler;
  listUtilityCompanyUsers: ServiceProvidersHandler;
  createUtilityCompanyUser: ServiceProvidersHandler;
  updateUtilityCompanyUser: ServiceProvidersHandler;
  deleteUtilityCompanyUser: ServiceProvidersHandler;
}
