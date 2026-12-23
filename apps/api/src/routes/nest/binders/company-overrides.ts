import { RequestMethod } from "@nestjs/common";
import { CompanyOverrideModule } from "@/platform/billing/overrides/company-override.module";
import { COMPANY_BILLING_ROUTE, COMPANY_OVERRIDE_REVOKE_ROUTE, COMPANY_OVERRIDES_ROUTE } from "@/platform/billing/overrides/presentation/company-override.routes";
import type { BoundRoute } from "./chain";

/** #153: the company overrides - CompanyOverrideModule, as the composition root registers it. */
export const companyOverrideModule = () => CompanyOverrideModule.register();

/**
 * #153: the company overrides (src/routes/global/overridesRoutes.ts at the pinned ref), on the global mount, each pair
 * bound EXACTLY ONCE, HEAD not of its own - as facilityRoutesOf says.
 */
export const COMPANY_OVERRIDE_ROUTES: BoundRoute[] = [
  { path: COMPANY_OVERRIDES_ROUTE, method: RequestMethod.GET },
  { path: COMPANY_OVERRIDES_ROUTE, method: RequestMethod.POST },
  { path: COMPANY_BILLING_ROUTE, method: RequestMethod.GET },
  { path: COMPANY_OVERRIDE_REVOKE_ROUTE, method: RequestMethod.POST },
];

/** #153: the overrides router's :companyId and :overrideId failed the decode after the global mount's chain. */
export const COMPANY_OVERRIDE_PARAM_TEMPLATES = [COMPANY_OVERRIDES_ROUTE, COMPANY_BILLING_ROUTE, COMPANY_OVERRIDE_REVOKE_ROUTE];
