import { RequestMethod } from "@nestjs/common";
import { WaafiPayWebhookModule } from "@/business/books/waafipay-webhook/waafipay-webhook.module";
import { WAAFIPAY_CALLBACK_ROUTE } from "@/business/books/waafipay-webhook/presentation/waafipay-webhook.routes";
import { PlatformWaafiPayWebhookModule } from "@/platform/billing/waafipay-webhook/waafipay-webhook.module";
import { PLATFORM_WAAFIPAY_WEBHOOK_ROUTE } from "@/platform/billing/waafipay-webhook/presentation/waafipay-webhook.routes";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

/** Both webhooks, GET and POST. Each pair bound EXACTLY ONCE, HEAD not of its own. */
export const waafiPayWebhookRoutes = (): BoundRoute[] =>
  [WAAFIPAY_CALLBACK_ROUTE, PLATFORM_WAAFIPAY_WEBHOOK_ROUTE].flatMap((path) => [
    { path, method: RequestMethod.GET },
    { path, method: RequestMethod.POST },
  ]);

/**
 * THE WAAFIPAY WEBHOOKS (ADR-060, lane 1). legacy-express-app.ts mounted both with no guard, straight after the app's own
 * middleware: the chain is that middleware and nothing more. Among it, the same instances as Express ran:
 *
 *   the limiter        which leaves /api/v1/webhooks/ out (lib/request-limit.ts notCounted, by the original address);
 *   express.json       whose `verify` keeps the RAW BODY of an address with /webhooks/waafipay in it. The signature is
 *                      checked over those bytes, so no other body parser may run before it;
 *   sanitizeAll        which leaves these addresses out.
 *
 * Neither path has a :param, so there is none to guard against an undecodable one.
 */
export const waafiPayWebhooksBinder: AreaBinder = {
  area: "WaafiPay webhooks",
  modules: () => [WaafiPayWebhookModule.register(), PlatformWaafiPayWebhookModule.register()],
  bind(ctx) {
    ctx.consumer.apply(ctx.legacyChain([])).forRoutes(...waafiPayWebhookRoutes());
  },
};
