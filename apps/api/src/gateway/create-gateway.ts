import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { ExpressAdapter, type NestExpressApplication } from "@nestjs/platform-express";
import type { LogLevel } from "@nestjs/common";
import { GatewayModule, type GatewayInput } from "./gateway.module";

export interface GatewayOptions {
  /** Nest's own log levels. Default: errors and warnings only, so the server's start-up output is unchanged. */
  logger?: LogLevel[] | false;
}

/**
 * THE NESTJS GATEWAY: the API's one request handler (P2-03, ADR-060).
 *
 * A route of `input.modules` answers behind its own chain (src/routes/nest/binders/chain.ts); every other request is answered by
 * `input.lastStep` (src/platform/last-step.ts): /health and the 404.
 *
 * Both run small Express 4 apps on the request as Node made it, and each line here is what lets them:
 *
 * - `bodyParser: false`. Nest's default JSON and urlencoded parsers would consume the request stream
 *   before the request front (src/platform/request-front.ts) sees it: its 50 MB limits, and the raw-body
 *   capture the WaafiPay webhook's signature check reads (`rawBody`, set by the front's own `express.json`
 *   verify), would then never run, and multipart uploads would meet a drained stream.
 * - The last step is called as a plain two-argument handler (gateway.module.ts), NOT with `app.use(lastStep)`.
 *   Mounting an Express app as a sub-app fires its `mount` event, which re-parents its request, response and
 *   settings prototypes onto the OUTER app's - Nest 11's adapter is Express 5, the last step is Express 4, and
 *   Express 5's getter-only `req.query` (its "simple" parser) would then shadow Express 4's "extended" one. As
 *   a plain handler it runs on Express 4's request and response and its own settings (trust proxy, etag,
 *   query parser).
 * - `x-powered-by` is disabled on the outer Express 5 instance: helmet, in the front, removes the header, and
 *   the outer app must not add one the API never sent.
 * - No global prefix, pipe, guard, interceptor or CORS: Nest adds nothing to an answer. The one global
 *   filter (LegacyErrorFilter, #103) answers only errors a route lets escape; the last step never reaches it,
 *   because it is called without `next`.
 *
 * The caller serves `gateway.getHttpAdapter().getInstance()` with its own http.Server (src/index.ts
 * has its socket.io wiring), or calls `gateway.listen`.
 */
export async function createGateway(input: GatewayInput, options: GatewayOptions = {}): Promise<NestExpressApplication> {
  const adapter = new ExpressAdapter();
  adapter.getInstance().disable("x-powered-by");
  const gateway = await NestFactory.create<NestExpressApplication>(GatewayModule.of(input), adapter, {
    bodyParser: false,
    logger: options.logger ?? ["error", "warn"],
    abortOnError: false,
  });
  await gateway.init();
  return gateway;
}
