import { RequestMethod } from "@nestjs/common";
import { WAAFIPAY_SETTINGS_ROUTE, WAAFIPAY_SETTINGS_TEST_ROUTE } from "@/business/books/waafipay-settings/presentation/waafipay-settings.routes";
import { WaafiPaySettingsModule } from "@/business/books/waafipay-settings/waafipay-settings.module";
import { LeaseTermsModule } from "@/business/pm/lease-terms/lease-terms.module";
import { LEASE_TERMS_ROUTE } from "@/business/pm/lease-terms/presentation/lease-terms.routes";
import { CompanyProfileModule } from "@/platform/company-settings/company-profile.module";
import { AUTOMATION_SETTINGS_ROUTE, COMPANY_PROFILE_ROUTE, COMPANY_TIME_ZONES_ROUTE } from "@/platform/company-settings/presentation/company-settings.routes";
import { COMPANY_TIME_ZONE_PORTS } from "@/routes/company-time-zone.ports";
import type { AreaBinder } from "./index";

const { GET, POST, PUT } = RequestMethod;

/**
 * THE LAST OF /admin/settings (ADR-060, lane 4): the Company's profile, its automation settings, its lease terms and its WaafiPay
 * settings, behind the admin mount's guards and nothing more. No route here has a :param. The other settings are
 * company-settings.ts's and portal-settings.ts's.
 */
export const adminSettingsBinder: AreaBinder = {
  area: "lane 4: the last of /admin/settings",
  modules: () => [CompanyProfileModule.register(COMPANY_TIME_ZONE_PORTS), LeaseTermsModule.register(), WaafiPaySettingsModule.register()],
  bind(ctx) {
    ctx.consumer.apply(ctx.chains.admin).forRoutes(
      { path: COMPANY_PROFILE_ROUTE, method: GET },
      { path: COMPANY_TIME_ZONES_ROUTE, method: GET },
      { path: COMPANY_PROFILE_ROUTE, method: PUT },
      { path: AUTOMATION_SETTINGS_ROUTE, method: GET },
      { path: AUTOMATION_SETTINGS_ROUTE, method: PUT },
      { path: LEASE_TERMS_ROUTE, method: GET },
      { path: LEASE_TERMS_ROUTE, method: PUT },
      { path: WAAFIPAY_SETTINGS_ROUTE, method: GET },
      { path: WAAFIPAY_SETTINGS_ROUTE, method: PUT },
      { path: WAAFIPAY_SETTINGS_TEST_ROUTE, method: POST },
    );
  },
};
