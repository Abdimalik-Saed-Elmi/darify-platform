import { Module, type DynamicModule } from "@nestjs/common";
import { CATALOGUE_AUDIT_TRAIL, PLAN_CATALOGUE, PROMO_CODE_CATALOGUE } from "./application/catalogue";
import { ServicePlanCatalogue, ServicePromoCodeCatalogue, auditLogCatalogueTrail } from "./infrastructure/service.catalogue";
import { PlansController } from "./presentation/plans.controller";
import { PromoCodesController } from "./presentation/promo-codes.controller";

/**
 * THE PLATFORM CATALOGUE MODULE (billing, #204 - P3 M25), the shape of CompanyOverrideModule: the controllers get the
 * ports by token, never an infrastructure class. It registers the routes and nothing in front of them: the global
 * mount's guard chain (authenticate, authorize(GLOBAL_ADMIN)) is the composition root's, as src/routes/global/index.ts
 * owned it.
 */
@Module({})
export class PlatformCatalogueModule {
  static register(): DynamicModule {
    return {
      module: PlatformCatalogueModule,
      controllers: [PlansController, PromoCodesController],
      providers: [
        { provide: PLAN_CATALOGUE, useClass: ServicePlanCatalogue },
        { provide: PROMO_CODE_CATALOGUE, useClass: ServicePromoCodeCatalogue },
        { provide: CATALOGUE_AUDIT_TRAIL, useValue: auditLogCatalogueTrail },
      ],
    };
  }
}
