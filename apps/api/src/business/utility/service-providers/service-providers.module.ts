import { Module, type DynamicModule } from "@nestjs/common";
import { createUtilityCompany, deleteUtilityCompany, getUtilityCompanyById, listAssignableUtilityUsers, listUtilityCompanies, updateUtilityCompany } from "@/controller/admin/utility/UtilityCompanyController";
import { createUtilityCompanyUser, deleteUtilityCompanyUser, listUtilityCompanyUsers, updateUtilityCompanyUser } from "@/controller/admin/utility/UtilityCompanyUsersController";
import { SERVICE_PROVIDERS_HANDLERS, type ServiceProvidersHandlers } from "./application/service-providers";
import { ServiceProvidersController } from "./presentation/service-providers.controller";

/** The handlers, bound to the port by token. */
export const serviceProvidersHandlers: ServiceProvidersHandlers = {
  listUtilityCompanies,
  listAssignableUtilityUsers,
  createUtilityCompany,
  getUtilityCompanyById,
  updateUtilityCompany,
  deleteUtilityCompany,
  listUtilityCompanyUsers,
  createUtilityCompanyUser,
  updateUtilityCompanyUser,
  deleteUtilityCompanyUser,
} as unknown as ServiceProvidersHandlers;

/** THE SERVICE PROVIDERS OF A COMPANY AND THEIR LOGINS (ADR-060). It registers the routes and nothing in front of them: the guard chain is the composition root's. */
@Module({})
export class ServiceProvidersModule {
  static register(): DynamicModule {
    return {
      module: ServiceProvidersModule,
      controllers: [ServiceProvidersController],
      providers: [{ provide: SERVICE_PROVIDERS_HANDLERS, useValue: serviceProvidersHandlers }],
    };
  }
}
