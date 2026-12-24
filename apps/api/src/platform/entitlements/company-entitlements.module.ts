import { Module, type DynamicModule } from "@nestjs/common";
import { getCompanyEntitlements, putCompanyEntitlement } from "./entitlement.controller";
import { COMPANY_ENTITLEMENTS_HANDLERS, type CompanyEntitlementsHandlers } from "./application/company-entitlements";
import { CompanyEntitlementsController } from "./presentation/company-entitlements.controller";

/** The handlers, bound to the port by token. */
const handlers = {
  getCompanyEntitlements,
  putCompanyEntitlement,
} as unknown as CompanyEntitlementsHandlers;

/** A COMPANY'S MODULE SWITCHES, WHICH PLATFORM STAFF HOLD. It registers the routes and nothing in front of them: the guard chains are the composition root's. */
@Module({})
export class CompanyEntitlementsModule {
  static register(): DynamicModule {
    return {
      module: CompanyEntitlementsModule,
      controllers: [CompanyEntitlementsController],
      providers: [{ provide: COMPANY_ENTITLEMENTS_HANDLERS, useValue: handlers }],
    };
  }
}
