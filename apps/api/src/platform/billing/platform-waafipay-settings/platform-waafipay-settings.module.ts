import { Module, type DynamicModule } from "@nestjs/common";
import {
  getPlatformWaafiPaySettings,
  postPlatformWaafiPayTest,
  putPlatformWaafiPaySettings,
} from "@/controller/global/settings/PlatformWaafiPaySettingsController";
import { PLATFORM_WAAFIPAY_SETTINGS_HANDLERS, type PlatformWaafiPaySettingsHandlers } from "./application/platform-waafipay-settings";
import { PlatformWaafiPaySettingsController } from "./presentation/platform-waafipay-settings.controller";

/** The handlers, bound to the port by token. */
const handlers = {
  getPlatformWaafiPaySettings,
  putPlatformWaafiPaySettings,
  postPlatformWaafiPayTest,
} as unknown as PlatformWaafiPaySettingsHandlers;

/** THE PLATFORM'S WAAFIPAY SETTINGS. It registers the routes and nothing in front of them: the guard chain is the composition root's. */
@Module({})
export class PlatformWaafiPaySettingsModule {
  static register(): DynamicModule {
    return {
      module: PlatformWaafiPaySettingsModule,
      controllers: [PlatformWaafiPaySettingsController],
      providers: [{ provide: PLATFORM_WAAFIPAY_SETTINGS_HANDLERS, useValue: handlers }],
    };
  }
}
