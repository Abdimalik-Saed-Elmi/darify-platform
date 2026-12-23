import { RequestMethod } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import type express from "express";
import * as A from "@/platform/company-settings/presentation/company-settings.routes";
import { PortalSettingsModule } from "@/business/utility/portal-settings/portal-settings.module";
import * as R from "@/business/utility/portal-settings/presentation/portal-settings.routes";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

/** #233: the routes the notifications, pdf and job-demo settings routers served on the admin mount, in their order. */
export const companySettingsBRoutes = (): BoundRoute[] => [
  { path: A.ALERT_SETTINGS_ROUTE, method: RequestMethod.GET },
  { path: A.ALERT_SETTINGS_ROUTE, method: RequestMethod.PUT },
  { path: A.DOCUMENT_SETTINGS_ROUTE, method: RequestMethod.GET },
  { path: A.DOCUMENT_SETTINGS_ROUTE, method: RequestMethod.PUT },
  { path: A.DOCUMENT_CONTEXT_ROUTE, method: RequestMethod.GET },
  { path: A.JOB_DEMO_ROUTE, method: RequestMethod.GET },
  { path: A.JOB_DEMO_ROUTE, method: RequestMethod.POST },
];

/** The one upload: company-profile's logo, behind multer and the file-content check. */
export const companyLogoRoutes = (): BoundRoute[] => [{ path: A.COMPANY_LOGO_ROUTE, method: RequestMethod.POST }];

/** #233: the settings routes of the utility mount, in the routers' order. Each pair bound EXACTLY ONCE, HEAD not of its own. */
export const portalSettingsRoutes = (): BoundRoute[] => [
  { path: R.MY_PROVIDERS_ROUTE, method: RequestMethod.GET },
  { path: R.ACTIVE_PROVIDER_ROUTE, method: RequestMethod.PUT },
  { path: R.PORTAL_SETTINGS_ROUTE, method: RequestMethod.GET },
  { path: R.PORTAL_SETTINGS_ROUTE, method: RequestMethod.PUT },
  { path: R.PORTAL_EMAIL_ROUTE, method: RequestMethod.GET },
  { path: R.PORTAL_EMAIL_ROUTE, method: RequestMethod.PUT },
  { path: R.PORTAL_EMAIL_TEST_ROUTE, method: RequestMethod.POST },
  { path: R.PORTAL_SMS_ROUTE, method: RequestMethod.GET },
  { path: R.PORTAL_SMS_ROUTE, method: RequestMethod.PUT },
  { path: R.PORTAL_SMS_TEST_ROUTE, method: RequestMethod.POST },
  { path: R.PORTAL_SMS_SEND_TEST_ROUTE, method: RequestMethod.POST },
  { path: R.PORTAL_WHATSAPP_ROUTE, method: RequestMethod.GET },
  { path: R.PORTAL_WHATSAPP_ROUTE, method: RequestMethod.PUT },
  { path: R.PORTAL_WHATSAPP_CONNECT_ROUTE, method: RequestMethod.POST },
  { path: R.PORTAL_WHATSAPP_DISCONNECT_ROUTE, method: RequestMethod.POST },
  { path: R.PORTAL_WHATSAPP_SEND_TEST_ROUTE, method: RequestMethod.POST },
  { path: R.PORTAL_DOCUMENTS_ROUTE, method: RequestMethod.GET },
  { path: R.PORTAL_DOCUMENTS_ROUTE, method: RequestMethod.PUT },
  { path: R.PORTAL_DOCUMENT_CONTEXT_ROUTE, method: RequestMethod.GET },
];

/**
 * #233 (P2-19): COMPANY SETTINGS B AND THE UTILITY PORTAL'S SETTINGS. The admin routes sit behind the admin mount's guards
 * (the logo with the upload steps its router had; their controllers are registered by #221's CompanySettingsModule). THE
 * UTILITY MOUNT'S FIRST PORT: its chain is src/routes/utility/index.ts's three `router.use` steps - sign-in, a Company that
 * may still write, the UTILITY_ADMIN role - which keeps guarding the bills, Units and dashboard that stay on Express. No
 * route here has a :param.
 */
export const portalSettingsBinder: AreaBinder = {
  area: "P2-19 company settings B and the utility portal's settings",
  modules: () => [PortalSettingsModule.register()],
  bind(ctx) {
    const portal = ctx.legacyChain([ctx.authn, requireWritableCompany, checkRole([UserRole.UTILITY_ADMIN])] as express.RequestHandler[]);
    ctx.consumer.apply(ctx.chains.admin).forRoutes(...companySettingsBRoutes());
    ctx.consumer.apply(ctx.chains.adminUpload).forRoutes(...companyLogoRoutes());
    ctx.consumer.apply(portal).forRoutes(...portalSettingsRoutes());
  },
};
