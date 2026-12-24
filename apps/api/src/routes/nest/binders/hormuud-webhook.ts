import { RequestMethod } from "@nestjs/common";
import { HormuudWebhookModule } from "@/platform/hormuud-webhook/hormuud-webhook.module";
import { HORMUUD_DLR_ROUTE } from "@/platform/hormuud-webhook/presentation/hormuud-webhook.routes";
import type { AreaBinder } from "./index";

/**
 * HORMUUD'S DELIVERY WEBHOOK (ADR-060, lane 5). legacy-express-app.ts mounted it with no guard, straight after the app's own
 * middleware: the chain is that middleware and nothing more. Among it, the same instances as Express ran:
 *
 *   the limiter        which leaves /api/v1/webhooks/ out (lib/request-limit.ts notCounted, by the original address);
 *   the body parsers   JSON and form, 50 MB each (the raw body is kept for WaafiPay's addresses only: Hormuud signs nothing);
 *   sanitizeAll        which leaves this address out.
 *
 * What lets a report in is the Company's secret in the address, which the handler checks. GET and POST, each bound EXACTLY
 * ONCE, HEAD not of its own. The path has no :param, so there is none to guard against an undecodable one.
 */
export const hormuudWebhookBinder: AreaBinder = {
  area: "lane 5: Hormuud's delivery webhook",
  modules: () => [HormuudWebhookModule.register()],
  bind(ctx) {
    ctx.consumer.apply(ctx.legacyChain([])).forRoutes({ path: HORMUUD_DLR_ROUTE, method: RequestMethod.GET }, { path: HORMUUD_DLR_ROUTE, method: RequestMethod.POST });
  },
};
