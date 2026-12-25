import { Module, type DynamicModule } from "@nestjs/common";
import { exportSystemConfig, getSystemHealth, getSystemSettings, updateSystemSettings } from "@/controller/global/settings/SettingsController";
import { SYSTEM_SETTINGS_HANDLERS, type SystemSettingsHandlers } from "./application/system-settings";
import { SystemSettingsController } from "./presentation/system-settings.controller";

/** The handlers, bound to the port by token. */
const handlers = {
  getSystemSettings,
  updateSystemSettings,
  getSystemHealth,
  exportSystemConfig,
} as unknown as SystemSettingsHandlers;

/** THE PLATFORM'S SYSTEM SETTINGS. It registers the routes and nothing in front of them: the guard chains are the composition root's. */
@Module({})
export class SystemSettingsModule {
  static register(): DynamicModule {
    return {
      module: SystemSettingsModule,
      controllers: [SystemSettingsController],
      providers: [{ provide: SYSTEM_SETTINGS_HANDLERS, useValue: handlers }],
    };
  }
}
