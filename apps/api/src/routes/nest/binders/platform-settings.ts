import { RequestMethod } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import type express from "express";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { authorize } from "@/middlewares/auth";
import { CompanyEntitlementsModule } from "@/platform/entitlements/company-entitlements.module";
import { COMPANY_ENTITLEMENT_ROUTE, COMPANY_ENTITLEMENTS_ROUTE } from "@/platform/entitlements/presentation/company-entitlements.routes";
import { PlatformEmailTemplatesModule } from "@/platform/platform-settings/platform-email-templates.module";
import * as T from "@/platform/platform-settings/presentation/platform-email-templates.routes";
import { SYSTEM_EXPORT_ROUTE, SYSTEM_HEALTH_ROUTE, SYSTEM_SETTINGS_ROUTE } from "@/platform/platform-settings/presentation/system-settings.routes";
import { SystemSettingsModule } from "@/platform/platform-settings/system-settings.module";
import type { AreaBinder } from "./index";

const { DELETE, GET, POST, PUT } = RequestMethod;

/**
 * THE PLATFORM'S OWN SETTINGS (ADR-060, lane 4), on the global mount:
 *
 *   /global/entitlements              the global mount's guards
 *   /global/settings/system, /health,
 *   /export, /email-templates         the global mount's, then settingsRoutes.ts's own authenticate and authorize: that router
 *                                     stood on /settings, in front of the e-mail templates' router too
 *
 * settingsRoutes.ts signed the request in a second time. That is kept, with the same step.
 */
export const platformSettingsBinder: AreaBinder = {
  area: "lane 4: the platform's own settings",
  modules: () => [CompanyEntitlementsModule.register(), SystemSettingsModule.register(), PlatformEmailTemplatesModule.register()],
  bind(ctx) {
    const platformStaff = authorize(UserRole.GLOBAL_ADMIN);
    const settings = ctx.legacyChain([ctx.authn, platformStaff, ctx.authn, platformStaff] as express.RequestHandler[]);

    ctx.gateway.use(undecodableParamOf(ctx.chains.global, [COMPANY_ENTITLEMENTS_ROUTE, COMPANY_ENTITLEMENT_ROUTE]));
    ctx.gateway.use(undecodableParamOf(settings, [T.EMAIL_TEMPLATE_ROUTE, T.EMAIL_TEMPLATE_ACTIVATE_ROUTE, T.EMAIL_TEMPLATE_RESTORE_ROUTE]));

    ctx.consumer.apply(ctx.chains.global).forRoutes({ path: COMPANY_ENTITLEMENTS_ROUTE, method: GET }, { path: COMPANY_ENTITLEMENT_ROUTE, method: PUT });
    ctx.consumer.apply(settings).forRoutes(
      { path: SYSTEM_SETTINGS_ROUTE, method: GET },
      { path: SYSTEM_SETTINGS_ROUTE, method: PUT },
      { path: SYSTEM_HEALTH_ROUTE, method: GET },
      { path: SYSTEM_EXPORT_ROUTE, method: GET },
      { path: T.EMAIL_TEMPLATES_ROUTE, method: GET },
      { path: T.EMAIL_TEMPLATES_ROUTE, method: POST },
      { path: T.EMAIL_TEMPLATE_PREVIEW_ROUTE, method: POST },
      { path: T.EMAIL_TEMPLATE_TEST_ROUTE, method: POST },
      { path: T.EMAIL_TEMPLATE_ROUTE, method: GET },
      { path: T.EMAIL_TEMPLATE_ROUTE, method: PUT },
      { path: T.EMAIL_TEMPLATE_ROUTE, method: DELETE },
      { path: T.EMAIL_TEMPLATE_ACTIVATE_ROUTE, method: POST },
      { path: T.EMAIL_TEMPLATE_RESTORE_ROUTE, method: POST },
    );
  },
};
