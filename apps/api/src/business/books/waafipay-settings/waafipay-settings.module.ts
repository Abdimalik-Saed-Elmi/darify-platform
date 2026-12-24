import { Module, type DynamicModule } from "@nestjs/common";
import { getWaafiPaySettings, postWaafiPaySettingsTest, putWaafiPaySettings } from "@/controller/admin/setting/WaafiIntegrarion";
import { WAAFIPAY_SETTINGS_HANDLERS, type WaafiPaySettingsHandlers } from "./application/waafipay-settings";
import { WaafiPaySettingsController } from "./presentation/waafipay-settings.controller";

/** The handlers, bound to the port by token. */
export const waafiPaySettingsHandlers: WaafiPaySettingsHandlers = {
  getWaafiPaySettings,
  putWaafiPaySettings,
  postWaafiPaySettingsTest,
} as unknown as WaafiPaySettingsHandlers;

/** A COMPANY'S WAAFIPAY SETTINGS (books, as WaafiPay's own service is). It registers the routes and nothing in front of them: the guard chains are the composition root's. */
@Module({})
export class WaafiPaySettingsModule {
  static register(): DynamicModule {
    return {
      module: WaafiPaySettingsModule,
      controllers: [WaafiPaySettingsController],
      providers: [{ provide: WAAFIPAY_SETTINGS_HANDLERS, useValue: waafiPaySettingsHandlers }],
    };
  }
}
