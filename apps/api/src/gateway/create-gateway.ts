import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { ExpressAdapter, type NestExpressApplication } from "@nestjs/platform-express";
import type { LogLevel } from "@nestjs/common";
import { GatewayModule, type LegacyRequestHandler } from "./gateway.module";

export interface GatewayOptions {
  /** Nest's own log levels. Default: errors and warnings only, so the server's start-up output is unchanged. */
  logger?: LogLevel[] | false;
}

/**
 * THE NESTJS GATEWAY, WITH THE LEGACY EXPRESS APP AS ITS FALLBACK (P2-03; plan phase-2/01 §3.2).
 *
 * One process. A path Nest registers wins; everything else falls through to the legacy app unchanged.
 * Since #103 Nest registers the routes the legacy app handed over (handover.ts) - first POST /facilities on
 * both mounts - each behind the legacy chain; every other request falls through.
 *
 * What keeps the fall-through byte-identical, each one a decision:
 *
 * - `bodyParser: false`. Nest's default JSON and urlencoded parsers would consume the request stream
 *   before the legacy app sees it: the legacy app's 50 MB limits, and the raw-body capture the WaafiPay
 *   webhook's signature check reads (`rawBody`, set by the legacy app's own `express.json` verify),
 *   would then never run, and multipart uploads would meet a drained stream. With the parser off the
 *   body is untouched until the legacy app's own parsers read it. A ported controller that needs a body
 *   parser gets one scoped to its own routes, never a global one.
 * - The legacy app is mounted as a plain two-argument handler (gateway.module.ts), NOT with
 *   `app.use(legacyApp)`. Mounting an Express app as a sub-app fires its `mount` event, which re-parents
 *   its request, response and settings prototypes onto the OUTER app's - Nest 11's adapter is Express 5,
 *   the legacy app is Express 4, and Express 5's getter-only `req.query` (its "simple" parser) would then
 *   shadow Express 4's "extended" one. As a plain handler the legacy app sets its own prototypes on
 *   entry (Express 4's expressInit), so it runs on Express 4's request and response, its own settings
 *   (trust proxy, etag, query parser) and Express 4's path syntax, exactly as before.
 * - `x-powered-by` is disabled on the outer Express 5 instance: the legacy app decides that header
 *   itself (helmet removes it), and the outer app must not add one the legacy app never sent.
 * - No global prefix, pipe, guard, interceptor or CORS: Nest adds nothing to a fall-through. The one global
 *   filter (LegacyErrorFilter, #103) answers only errors a Nest route lets escape; a fall-through never
 *   reaches it, because the legacy app is called without `next`.
 *
 * The caller serves `gateway.getHttpAdapter().getInstance()` with its own http.Server (src/index.ts
 * keeps its socket.io wiring), or calls `gateway.listen`.
 */
export async function createGateway(
  legacy: LegacyRequestHandler,
  options: GatewayOptions = {},
): Promise<NestExpressApplication> {
  const adapter = new ExpressAdapter();
  adapter.getInstance().disable("x-powered-by");
  const gateway = await NestFactory.create<NestExpressApplication>(GatewayModule.forLegacyApp(legacy), adapter, {
    bodyParser: false,
    logger: options.logger ?? ["error", "warn"],
    abortOnError: false,
  });
  await gateway.init();
  return gateway;
}
