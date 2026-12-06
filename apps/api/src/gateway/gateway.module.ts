import { IncomingMessage, ServerResponse } from "http";
import { Inject, Module, type DynamicModule, type OnModuleInit } from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";

/**
 * The legacy Express app as the gateway sees it: a plain Node request handler.
 *
 * It is called with TWO arguments and never with `next`, which is exactly how `http.createServer(app)`
 * called it before the gateway existed. So a request the legacy app does not answer ends in the legacy
 * app's own 404 handler and its own finalhandler - never in Nest's 404 or Nest's exception filter.
 */
export type LegacyRequestHandler = (req: IncomingMessage, res: ServerResponse) => void;

export const LEGACY_REQUEST_HANDLER = Symbol("LEGACY_REQUEST_HANDLER");

/**
 * THE GATEWAY'S ROOT MODULE (P2-03). It registers no controller, no middleware, no global pipe, guard,
 * interceptor or filter: zero routes are moved.
 *
 * Its one job is to put the legacy app BEHIND every route Nest will ever register and IN FRONT OF
 * Nest's own 404 and exception handlers. NestApplication.init() runs, in this order (Nest 11,
 * nest-application.js `init`): registerModules, registerRouter (every controller's routes),
 * callInitHook (this `onModuleInit`), registerRouterHooks (Nest's 404 and error handlers). So the
 * fallback appended here sits exactly between the two, and a route a later port registers wins over it
 * without anything here changing.
 *
 * Constructor parameters are injected with explicit tokens, so nothing depends on
 * `emitDecoratorMetadata` (vitest's esbuild transform does not emit it).
 */
@Module({})
export class GatewayModule implements OnModuleInit {
  static forLegacyApp(legacy: LegacyRequestHandler): DynamicModule {
    return { module: GatewayModule, providers: [{ provide: LEGACY_REQUEST_HANDLER, useValue: legacy }] };
  }

  constructor(
    @Inject(HttpAdapterHost) private readonly adapterHost: HttpAdapterHost,
    @Inject(LEGACY_REQUEST_HANDLER) private readonly legacy: LegacyRequestHandler,
  ) {}

  onModuleInit(): void {
    const legacy = this.legacy;
    this.adapterHost.httpAdapter.use((req: IncomingMessage, res: ServerResponse) => {
      handBackAsNodeMadeIt(req, res);
      legacy(req, res);
    });
  }
}

/**
 * The own properties Express 5's `app.handle` and router put on a request and response before any
 * middleware runs (express 5 application.js `handle`, router 2 `handle`/`trim_prefix`), and that Node's
 * http server never sets.
 */
const EXPRESS5_REQUEST_PROPS = ["res", "next", "baseUrl", "originalUrl", "params", "route"] as const;
const EXPRESS5_RESPONSE_PROPS = ["req", "locals"] as const;

/**
 * Give the legacy app the request and response exactly as `http.createServer` hands them over.
 *
 * Measured, not assumed (P2-03, gateway-fall-through.test.ts): Nest 11's outer Express 5 app has already
 * set the request's prototype to EXPRESS 5's request, whose `query` is a getter. The legacy Express 4
 * app runs its `query` middleware BEFORE its own `expressInit` (express 4 application.js `lazyrouter`),
 * and that middleware only parses when `!req.query` - so it read Express 5's getter, skipped, and then
 * expressInit swapped the prototype to Express 4's, leaving `req.query` UNDEFINED in every handler.
 * Every list read with a query string answered 400 through the gateway and 200 without it.
 *
 * So the prototypes go back to Node's own, and the properties Express 5 added are removed, before the
 * legacy app sees either object: from the legacy app's side the gateway is then not there at all.
 */
export function handBackAsNodeMadeIt(req: IncomingMessage, res: ServerResponse): void {
  Object.setPrototypeOf(req, IncomingMessage.prototype);
  Object.setPrototypeOf(res, ServerResponse.prototype);
  const rq = req as unknown as Record<string, unknown>;
  const rs = res as unknown as Record<string, unknown>;
  for (const k of EXPRESS5_REQUEST_PROPS) delete rq[k];
  for (const k of EXPRESS5_RESPONSE_PROPS) delete rs[k];
}
