import { RequestMethod } from "@nestjs/common";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { CompanyBillingModule } from "@/platform/billing/company-billing/company-billing.module";
import * as B from "@/platform/billing/company-billing/presentation/company-billing.routes";
import type { AreaBinder } from "./index";

const { GET, POST, PUT } = RequestMethod;

/**
 * WHAT THE PLATFORM BILLS A COMPANY (ADR-060, lane 4): /global/companies (plans, memberships, what is charged) and
 * /global/payments, behind the global mount's guards and nothing more.
 */
export const companyBillingBinder: AreaBinder = {
  area: "lane 4: what the platform bills a Company",
  modules: () => [CompanyBillingModule.register()],
  bind(ctx) {
    ctx.gateway.use(
      undecodableParamOf(ctx.chains.global, [
        B.COMPANY_ASSIGN_PLAN_ROUTE,
        B.COMPANY_EXTEND_MEMBERSHIP_ROUTE,
        B.COMPANY_MEMBERSHIPS_ROUTE,
        B.COMPANY_ONE_TIME_PAYMENT_ROUTE,
        B.COMPANY_SUBSCRIPTION_PAYMENT_ROUTE,
        B.COMPANY_PAYMENT_MARK_PAID_ROUTE,
        B.COMPANY_PAY_SUBSCRIPTION_WAAFI_ROUTE,
        B.COMPANY_WAAFI_SETTLE_ROUTE,
        B.PLATFORM_PAYMENT_ROUTE,
      ]),
    );
    ctx.consumer.apply(ctx.chains.global).forRoutes(
      { path: B.COMPANIES_BILLING_ROUTE, method: GET },
      { path: B.BILLING_SETTINGS_ROUTE, method: GET },
      { path: B.BILLING_SETTINGS_ROUTE, method: PUT },
      { path: B.COMPANY_ASSIGN_PLAN_ROUTE, method: POST },
      { path: B.COMPANY_EXTEND_MEMBERSHIP_ROUTE, method: POST },
      { path: B.COMPANY_MEMBERSHIPS_ROUTE, method: GET },
      { path: B.COMPANY_ONE_TIME_PAYMENT_ROUTE, method: POST },
      { path: B.COMPANY_SUBSCRIPTION_PAYMENT_ROUTE, method: POST },
      { path: B.COMPANY_PAYMENT_MARK_PAID_ROUTE, method: POST },
      { path: B.COMPANY_PAY_SUBSCRIPTION_WAAFI_ROUTE, method: POST },
      { path: B.COMPANY_WAAFI_SETTLE_ROUTE, method: POST },
      { path: B.PLATFORM_PAYMENTS_ROUTE, method: GET },
      { path: B.PLATFORM_PAYMENTS_EXPORT_ROUTE, method: GET },
      { path: B.PLATFORM_PAYMENT_ROUTE, method: GET },
    );
  },
};
