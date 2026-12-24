import { Module, type DynamicModule } from "@nestjs/common";
import {
  getCompanyUsers,
  createCompanyUser,
  getCompanyUserById,
  updateCompanyUser,
  toggleCompanyUserTwoFactor,
  toggleCompanyUserStatus,
  unlockCompanyUser,
  resetCompanyUserApp,
  deleteCompanyUser,
} from "@/controller/admin/user/CompanyUsers.Controller";
import { COMPANY_USERS_HANDLERS, type CompanyUsersHandlers } from "./application/company-users";
import { CompanyUsersController } from "./presentation/company-users.controller";

/** The handlers, bound to the port by token. */
export const companyUsersHandlers: CompanyUsersHandlers = {
  getCompanyUsers,
  createCompanyUser,
  getCompanyUserById,
  updateCompanyUser,
  toggleCompanyUserTwoFactor,
  toggleCompanyUserStatus,
  unlockCompanyUser,
  resetCompanyUserApp,
  deleteCompanyUser,
} as unknown as CompanyUsersHandlers;

/** PLATFORM'S COMPANY USERS MODULE. It registers the routes and nothing in front of them: the guard chains are the composition root's. */
@Module({})
export class CompanyUsersModule {
  static register(): DynamicModule {
    return {
      module: CompanyUsersModule,
      controllers: [CompanyUsersController],
      providers: [{ provide: COMPANY_USERS_HANDLERS, useValue: companyUsersHandlers }],
    };
  }
}
