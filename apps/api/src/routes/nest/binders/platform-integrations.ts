import { RequestMethod } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import type express from "express";
import { authorize } from "@/middlewares/auth";
import { PlatformWaafiPaySettingsModule } from "@/platform/billing/platform-waafipay-settings/platform-waafipay-settings.module";
import * as W from "@/platform/billing/platform-waafipay-settings/presentation/platform-waafipay-settings.routes";
import { PlatformIntegrationsModule } from "@/platform/platform-settings/platform-integrations.module";
import * as R from "@/platform/platform-settings/presentation/platform-integrations.routes";
import type { AreaBinder } from "./index";

const { GET, POST, PUT } = RequestMethod;

/**
 * THE PLATFORM'S OWN PROVIDERS (ADR-060, lane 4): /global/settings/integrations - e-mail, SMS, WhatsApp and WaafiPay - behind
 * the global mount's guards, and then the same two again: /settings signed every request in a second time
 * (./platform-settings.ts). That is kept, with the same step.
 */
export const platformIntegrationsBinder: AreaBinder = {
  area: "lane 4: the platform's own providers",
  modules: () => [PlatformIntegrationsModule.register(), PlatformWaafiPaySettingsModule.register()],
  bind(ctx) {
    const platformStaff = authorize(UserRole.GLOBAL_ADMIN);
    const settings = ctx.legacyChain([ctx.authn, platformStaff, ctx.authn, platformStaff] as express.RequestHandler[]);

    ctx.consumer.apply(settings).forRoutes(
      { path: R.PLATFORM_EMAIL_ROUTE, method: GET },
      { path: R.PLATFORM_EMAIL_ROUTE, method: PUT },
      { path: R.PLATFORM_EMAIL_TEST_ROUTE, method: POST },
      { path: R.PLATFORM_SMS_ROUTE, method: GET },
      { path: R.PLATFORM_SMS_ROUTE, method: PUT },
      { path: R.PLATFORM_SMS_TEST_ROUTE, method: POST },
      { path: R.PLATFORM_SMS_SEND_TEST_ROUTE, method: POST },
      { path: R.PLATFORM_WHATSAPP_ROUTE, method: GET },
      { path: R.PLATFORM_WHATSAPP_ROUTE, method: PUT },
      { path: R.PLATFORM_WHATSAPP_CONNECT_ROUTE, method: POST },
      { path: R.PLATFORM_WHATSAPP_DISCONNECT_ROUTE, method: POST },
      { path: R.PLATFORM_WHATSAPP_SEND_TEST_ROUTE, method: POST },
      { path: W.PLATFORM_WAAFIPAY_ROUTE, method: GET },
      { path: W.PLATFORM_WAAFIPAY_ROUTE, method: PUT },
      { path: W.PLATFORM_WAAFIPAY_TEST_ROUTE, method: POST },
    );
  },
};
