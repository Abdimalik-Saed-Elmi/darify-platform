import { Module, type DynamicModule } from "@nestjs/common";
import { getCompanyTimeZoneOptions } from "@/controller/admin/setting/CompanyProfileController";
import {
  createCompany,
  deleteCompany,
  getAllCompanies,
  getAllCompaniesAnalytics,
  getCompanyAnalytics,
  getCompanyBranches,
  getCompanyById,
  getCompanyReport,
  makeUpdateCompany,
  toggleCompanyActiveStatus,
  updateCompanyBranches,
  uploadCompanyDocument,
  uploadCompanyLogo,
} from "@/controller/global/company/CompanyController";
import type { CompanyTimeZonePorts } from "@/platform/company-time-zone";
import { COMPANIES_HANDLERS, type CompaniesHandlers } from "./application/companies";
import { CompaniesController } from "./presentation/companies.controller";

/** The handlers, bound to the port by token. The Company's save asks `ports` whether it has posted, which locks its time zone. */
const handlers = (ports: CompanyTimeZonePorts): CompaniesHandlers =>
  ({
    createCompany,
    getCompanyTimeZoneOptions,
    getAllCompanies,
    getCompanyById,
    updateCompany: makeUpdateCompany(ports),
    uploadCompanyLogo,
    uploadCompanyDocument,
    deleteCompany,
    toggleCompanyActiveStatus,
    getCompanyReport,
    getCompanyAnalytics,
    getAllCompaniesAnalytics,
    getCompanyBranches,
    updateCompanyBranches,
  }) as unknown as CompaniesHandlers;

/**
 * PLATFORM STAFF'S COMPANIES (platform). It registers the routes and nothing in front of them. Platform may not read books, so the
 * composition root hands in the time zone lock's ports, as it did to the Express router.
 */
@Module({})
export class CompaniesModule {
  static register(ports: CompanyTimeZonePorts): DynamicModule {
    return {
      module: CompaniesModule,
      controllers: [CompaniesController],
      providers: [{ provide: COMPANIES_HANDLERS, useValue: handlers(ports) }],
    };
  }
}
