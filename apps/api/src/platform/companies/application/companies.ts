/**
 * PLATFORM STAFF'S COMPANIES ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions the Express router called, UNCHANGED and where they were
 * (src/controller/global/company/CompanyController.ts, and the time zone list of CompanyProfileController.ts). Each reads the
 * request and writes the response itself, so every check runs in the same order, with the same transactions, audit rows and
 * answers. The controller is given them by token and never imports infrastructure (ADR-057's layer rule); the guard chain is
 * the composition root's (src/routes/nest/binders/companies.ts).
 */
export const COMPANIES_HANDLERS = Symbol("COMPANIES_HANDLERS");

export type CompaniesHandler = (req: never, res: never) => Promise<unknown>;

export interface CompaniesHandlers {
  createCompany: CompaniesHandler;
  getCompanyTimeZoneOptions: CompaniesHandler;
  getAllCompanies: CompaniesHandler;
  getCompanyById: CompaniesHandler;
  updateCompany: CompaniesHandler;
  uploadCompanyLogo: CompaniesHandler;
  uploadCompanyDocument: CompaniesHandler;
  deleteCompany: CompaniesHandler;
  toggleCompanyActiveStatus: CompaniesHandler;
  getCompanyReport: CompaniesHandler;
  getCompanyAnalytics: CompaniesHandler;
  getAllCompaniesAnalytics: CompaniesHandler;
  getCompanyBranches: CompaniesHandler;
  updateCompanyBranches: CompaniesHandler;
}
