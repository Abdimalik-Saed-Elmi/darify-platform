import { Module, type DynamicModule } from "@nestjs/common";
import {
  getPlatformEmailSettings,
  getPlatformSmsSettings,
  getPlatformWhatsAppSettings,
  postPlatformEmailTest,
  postPlatformSmsSendTest,
  postPlatformSmsTest,
  postPlatformWhatsAppSendTest,
  postPlatformWhatsAppWebConnect,
  postPlatformWhatsAppWebDisconnect,
  putPlatformEmailSettings,
  putPlatformSmsSettings,
  putPlatformWhatsAppSettings,
} from "@/controller/global/settings/IntegrationSettingsController";
import { PLATFORM_INTEGRATIONS_HANDLERS, type PlatformIntegrationsHandlers } from "./application/platform-integrations";
import { PlatformIntegrationsController } from "./presentation/platform-integrations.controller";

/** The handlers, bound to the port by token. */
const handlers = {
  getPlatformEmailSettings,
  putPlatformEmailSettings,
  postPlatformEmailTest,
  getPlatformSmsSettings,
  putPlatformSmsSettings,
  postPlatformSmsTest,
  postPlatformSmsSendTest,
  getPlatformWhatsAppSettings,
  putPlatformWhatsAppSettings,
  postPlatformWhatsAppWebConnect,
  postPlatformWhatsAppWebDisconnect,
  postPlatformWhatsAppSendTest,
} as unknown as PlatformIntegrationsHandlers;

/** THE PLATFORM'S E-MAIL, SMS AND WHATSAPP SETTINGS. It registers the routes and nothing in front of them: the guard chain is the composition root's. */
@Module({})
export class PlatformIntegrationsModule {
  static register(): DynamicModule {
    return {
      module: PlatformIntegrationsModule,
      controllers: [PlatformIntegrationsController],
      providers: [{ provide: PLATFORM_INTEGRATIONS_HANDLERS, useValue: handlers }],
    };
  }
}
