import type { IncomingMessage, ServerResponse } from "http";
import { Inject, Module, type DynamicModule, type OnModuleInit, type Provider } from "@nestjs/common";
import { APP_FILTER, HttpAdapterHost } from "@nestjs/core";
import { ApiDocsModule } from "./api-docs/api-docs.module";
import { apiDocsOn } from "./api-docs/setting";
import { handBackAsNodeMadeIt } from "./hand-back";
import { handoverOf } from "./handover";
import { LEGACY_ERROR_HANDLER, LegacyErrorFilter } from "./legacy-error.filter";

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
 * THE GATEWAY'S ROOT MODULE (P2-03). It registers no controller and no middleware of its own.
 *
 * Since #103 it imports the modules the legacy app HANDED OVER (handover.ts): the routes NestJS now
 * serves, each behind the legacy chain its composition root puts in front of it. With a handover it also
 * installs one global filter, LegacyErrorFilter, so an error escaping a Nest route answers what the legacy
 * global error handler answered. Without a handover (a bare probe app) it is the P2-03 shell exactly.
 *
 * Its one job is to put the legacy app BEHIND every route Nest will ever register and IN FRONT OF
 * Nest's own 404 and exception handlers. NestApplication.init() runs, in this order (Nest 11,
 * nest-application.js `init`): registerModules, registerRouter (every controller's routes),
 * callInitHook (this `onModuleInit`), registerRouterHooks (Nest's 404 and error handlers). So the
 * fallback appended here sits exactly between the two, and a route a later port registers wins over it
 * without anything here changing.
 *
 * A handover that brings a last step (src/platform/last-step.ts) has every such request answered by it, and the handler
 * underneath is asked nothing: src/index.ts's gateway is built so. Without one, the request goes to the handler as it did.
 *
 * Constructor parameters are injected with explicit tokens, so nothing depends on
 * `emitDecoratorMetadata` (vitest's esbuild transform does not emit it).
 */
@Module({})
export class GatewayModule implements OnModuleInit {
  static forLegacyApp(legacy: LegacyRequestHandler): DynamicModule {
    const handover = handoverOf(legacy);
    const providers: Provider[] = [{ provide: LEGACY_REQUEST_HANDLER, useValue: handover?.lastStep ?? legacy }];
    if (handover) {
      providers.push({ provide: LEGACY_ERROR_HANDLER, useValue: handover.errorHandler }, { provide: APP_FILTER, useClass: LegacyErrorFilter });
    }
    // ADR-060: Swagger at /docs, only where the setting shows it (./api-docs/setting.ts).
    return { module: GatewayModule, imports: [...(handover?.modules ?? []), ...(apiDocsOn() ? [ApiDocsModule] : [])], providers };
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

export { handBackAsNodeMadeIt } from "./hand-back";
