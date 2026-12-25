import { RequestMethod } from "@nestjs/common";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { CompanySettingsModule } from "@/platform/company-settings/company-settings.module";
import * as R from "@/platform/company-settings/presentation/company-settings.routes";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

/** #221: the routes the four settings routers served, in their order. Each pair bound EXACTLY ONCE, HEAD not of its own. */
export const companySettingsRoutes = (): BoundRoute[] => [
  { path: R.EMAIL_SETTINGS_ROUTE, method: RequestMethod.GET },
  { path: R.EMAIL_SETTINGS_ROUTE, method: RequestMethod.PUT },
  { path: R.EMAIL_SETTINGS_TEST_ROUTE, method: RequestMethod.POST },
  { path: R.EMAIL_TEMPLATES_ROUTE, method: RequestMethod.GET },
  { path: R.EMAIL_TEMPLATE_PREVIEW_ROUTE, method: RequestMethod.POST },
  { path: R.EMAIL_TEMPLATES_ROUTE, method: RequestMethod.POST },
  { path: R.EMAIL_TEMPLATE_BY_ID_ROUTE, method: RequestMethod.GET },
  { path: R.EMAIL_TEMPLATE_BY_ID_ROUTE, method: RequestMethod.PUT },
  { path: R.EMAIL_TEMPLATE_ACTIVATE_ROUTE, method: RequestMethod.POST },
  { path: R.EMAIL_TEMPLATE_RESTORE_ROUTE, method: RequestMethod.POST },
  { path: R.EMAIL_TEMPLATE_BY_ID_ROUTE, method: RequestMethod.DELETE },
  { path: R.SMS_SETTINGS_ROUTE, method: RequestMethod.GET },
  { path: R.SMS_SETTINGS_ROUTE, method: RequestMethod.PUT },
  { path: R.SMS_SETTINGS_TEST_ROUTE, method: RequestMethod.POST },
  { path: R.SMS_SETTINGS_SEND_TEST_ROUTE, method: RequestMethod.POST },
  { path: R.WHATSAPP_SETTINGS_ROUTE, method: RequestMethod.GET },
  { path: R.WHATSAPP_SETTINGS_ROUTE, method: RequestMethod.PUT },
  { path: R.WHATSAPP_CONNECT_ROUTE, method: RequestMethod.POST },
  { path: R.WHATSAPP_DISCONNECT_ROUTE, method: RequestMethod.POST },
  { path: R.WHATSAPP_SEND_TEST_ROUTE, method: RequestMethod.POST },
];

/**
 * #221 (P2-18): COMPANY SETTINGS A. Express mounted the settings routers on the admin mount alone, behind the mount's
 * guards and nothing else (src/routes/admin/index.ts adminRoutes.use("/settings", settingsRoutes)), so each route's chain
 * is the admin mount's guards, and an undecodable template :id meets that chain alone. The other settings routers -
 * company-profile, notifications, automation, lease-terms, pdf, waafipay, job-demo - stay on Express.
 */
export const companySettingsBinder: AreaBinder = {
  area: "P2-18 company settings A",
  modules: () => [CompanySettingsModule.register()],
  bind(ctx) {
    ctx.gateway.use(undecodableParamOf(ctx.chains.admin, [R.EMAIL_TEMPLATE_BY_ID_ROUTE, R.EMAIL_TEMPLATE_ACTIVATE_ROUTE, R.EMAIL_TEMPLATE_RESTORE_ROUTE]));
    ctx.consumer.apply(ctx.chains.admin).forRoutes(...companySettingsRoutes());
    // 25 December 2026: the look of the documents a manager prints, behind the manager mount's guards.
    ctx.consumer.apply(ctx.chains.manager).forRoutes({ path: R.MANAGER_DOCUMENT_CONTEXT_ROUTE, method: RequestMethod.GET });
  },
};
