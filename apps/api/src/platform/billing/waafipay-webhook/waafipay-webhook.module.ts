import { Module, type DynamicModule } from "@nestjs/common";
import { platformWaafiPayWebhook } from "@/controller/public/PlatformWaafiPayWebhookController";
import { PLATFORM_WAAFIPAY_WEBHOOK_HANDLER } from "./application/waafipay-webhook";
import { PlatformWaafiPayWebhookController } from "./presentation/waafipay-webhook.controller";

/** WAAFIPAY'S CALLBACK FOR THE PLATFORM'S SUBSCRIPTIONS. The module registers the route and nothing in front of it: the middleware is the composition root's. */
@Module({})
export class PlatformWaafiPayWebhookModule {
  static register(): DynamicModule {
    return {
      module: PlatformWaafiPayWebhookModule,
      controllers: [PlatformWaafiPayWebhookController],
      providers: [{ provide: PLATFORM_WAAFIPAY_WEBHOOK_HANDLER, useValue: platformWaafiPayWebhook }],
    };
  }
}
