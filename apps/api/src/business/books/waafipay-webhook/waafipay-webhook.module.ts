import { Module, type DynamicModule } from "@nestjs/common";
import { waafiPayCallbackWebhook } from "@/controller/public/WaafiPayWebhookController";
import { WAAFIPAY_WEBHOOK_HANDLER } from "./application/waafipay-webhook";
import { WaafiPayWebhookController } from "./presentation/waafipay-webhook.controller";

/** WAAFIPAY'S CALLBACK FOR A COMPANY'S PAYMENTS. The module registers the route and nothing in front of it: the middleware is the composition root's. */
@Module({})
export class WaafiPayWebhookModule {
  static register(): DynamicModule {
    return {
      module: WaafiPayWebhookModule,
      controllers: [WaafiPayWebhookController],
      providers: [{ provide: WAAFIPAY_WEBHOOK_HANDLER, useValue: waafiPayCallbackWebhook }],
    };
  }
}
