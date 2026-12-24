import { Module, type DynamicModule } from "@nestjs/common";
import { hormuudDlrWebhook } from "@/controller/public/HormuudWebhookController";
import { HORMUUD_WEBHOOK_HANDLER } from "./application/hormuud-webhook";
import { HormuudWebhookController } from "./presentation/hormuud-webhook.controller";

/** HORMUUD'S DELIVERY REPORTS. The module registers the routes and nothing in front of them: the middleware is the composition root's. */
@Module({})
export class HormuudWebhookModule {
  static register(): DynamicModule {
    return {
      module: HormuudWebhookModule,
      controllers: [HormuudWebhookController],
      providers: [{ provide: HORMUUD_WEBHOOK_HANDLER, useValue: hormuudDlrWebhook }],
    };
  }
}
