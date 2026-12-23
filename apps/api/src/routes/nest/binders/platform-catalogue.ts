import { RequestMethod } from "@nestjs/common";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { PlatformCatalogueModule } from "@/platform/billing/catalogue/catalogue.module";
import {
  FEATURE_BY_KEY_ROUTE,
  FEATURES_ROUTE,
  MEMBERSHIP_VERSION_ROUTE,
  PLAN_BY_ID_ROUTE,
  PLAN_FEATURES_ROUTE,
  PLAN_PRICING_ROUTE,
  PLAN_RETIRE_ROUTE,
  PLAN_UNRETIRE_ROUTE,
  PLANS_FOR_SALE_ROUTE,
  PLANS_ROUTE,
  PROMO_CODE_APPLY_ROUTE,
  PROMO_CODE_BY_ID_ROUTE,
  PROMO_CODE_USAGES_ROUTE,
  PROMO_CODES_ROUTE,
} from "@/platform/billing/catalogue/presentation/catalogue.routes";
import type { BoundRoute } from "./chain";
import type { AreaBinder } from "./index";

/**
 * #204 (P3 M25): the platform catalogue - src/routes/global/plansRoutes.ts and promoCodesRoutes.ts at the pinned ref,
 * on the global mount, each pair bound EXACTLY ONCE, HEAD not of its own - as facilityRoutesOf says.
 */
export const PLATFORM_CATALOGUE_ROUTES: BoundRoute[] = [
  { path: PLANS_ROUTE, method: RequestMethod.GET },
  { path: PLANS_FOR_SALE_ROUTE, method: RequestMethod.GET },
  { path: PLANS_ROUTE, method: RequestMethod.POST },
  { path: FEATURES_ROUTE, method: RequestMethod.GET },
  { path: FEATURES_ROUTE, method: RequestMethod.POST },
  { path: FEATURE_BY_KEY_ROUTE, method: RequestMethod.PUT },
  { path: FEATURE_BY_KEY_ROUTE, method: RequestMethod.DELETE },
  { path: PLAN_BY_ID_ROUTE, method: RequestMethod.GET },
  { path: PLAN_BY_ID_ROUTE, method: RequestMethod.PUT },
  { path: PLAN_PRICING_ROUTE, method: RequestMethod.PUT },
  { path: PLAN_RETIRE_ROUTE, method: RequestMethod.POST },
  { path: PLAN_UNRETIRE_ROUTE, method: RequestMethod.POST },
  { path: PLAN_FEATURES_ROUTE, method: RequestMethod.PUT },
  { path: MEMBERSHIP_VERSION_ROUTE, method: RequestMethod.PUT },
  { path: PROMO_CODES_ROUTE, method: RequestMethod.GET },
  { path: PROMO_CODES_ROUTE, method: RequestMethod.POST },
  { path: PROMO_CODE_BY_ID_ROUTE, method: RequestMethod.PUT },
  { path: PROMO_CODE_BY_ID_ROUTE, method: RequestMethod.DELETE },
  { path: PROMO_CODE_APPLY_ROUTE, method: RequestMethod.POST },
  { path: PROMO_CODE_USAGES_ROUTE, method: RequestMethod.GET },
];

/** #204: each router's :params failed the decode after the global mount's chain, before the handler. */
export const PLATFORM_CATALOGUE_PARAM_TEMPLATES = [
  FEATURE_BY_KEY_ROUTE,
  PLAN_BY_ID_ROUTE,
  PLAN_PRICING_ROUTE,
  PLAN_RETIRE_ROUTE,
  PLAN_UNRETIRE_ROUTE,
  PLAN_FEATURES_ROUTE,
  MEMBERSHIP_VERSION_ROUTE,
  PROMO_CODE_BY_ID_ROUTE,
  PROMO_CODE_APPLY_ROUTE,
  PROMO_CODE_USAGES_ROUTE,
];

export const platformCatalogueBinder: AreaBinder = {
  area: "M25 platform billing A, catalogue",
  modules: () => [PlatformCatalogueModule.register()],
  bind: (ctx) => {
    ctx.gateway.use(undecodableParamOf(ctx.chains.global, PLATFORM_CATALOGUE_PARAM_TEMPLATES));
    ctx.consumer.apply(ctx.chains.global).forRoutes(...PLATFORM_CATALOGUE_ROUTES);
  },
};
