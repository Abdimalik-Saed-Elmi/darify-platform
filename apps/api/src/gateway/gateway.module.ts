import type { IncomingMessage, ServerResponse } from "http";
import type express from "express";
import { Inject, Module, type DynamicModule, type OnModuleInit, type Type } from "@nestjs/common";
import { APP_FILTER, HttpAdapterHost } from "@nestjs/core";
import { ApiDocsModule } from "./api-docs/api-docs.module";
import { apiDocsOn } from "./api-docs/setting";
import { handBackAsNodeMadeIt } from "./hand-back";
import { LEGACY_ERROR_HANDLER, LegacyErrorFilter } from "./legacy-error.filter";

/** What a gateway is built from. The product's own is src/routes/gateway-input.ts; a test may give its own parts. */
export interface GatewayInput {
  /** The modules whose routes it serves, each route behind the chain its composition root puts in front of it. */
  modules: Array<Type<unknown> | DynamicModule>;
  /**
   * What answers a request no route took (src/platform/last-step.ts). It is called with TWO arguments and never with `next`,
   * as `http.createServer` calls a handler, so such a request never ends in Nest's 404 or Nest's exception filter.
   */
  lastStep: (req: IncomingMessage, res: ServerResponse) => void;
  /** Answers whatever a route or a middleware lets escape (LegacyErrorFilter). */
  errorHandler: express.ErrorRequestHandler;
}

export const LAST_STEP = Symbol("LAST_STEP");

/**
 * THE GATEWAY'S ROOT MODULE (P2-03). It registers no controller and no middleware of its own: it imports the modules it is
 * given, installs one global filter (LegacyErrorFilter), and puts the last step where it belongs.
 *
 * That place is BEHIND every route Nest will ever register and IN FRONT OF Nest's own 404 and exception
 * handlers. NestApplication.init() runs, in this order (Nest 11, nest-application.js `init`):
 * registerModules, registerRouter (every controller's routes), callInitHook (this `onModuleInit`),
 * registerRouterHooks (Nest's 404 and error handlers). So the step appended here sits exactly between the
 * two, and a route added later wins over it without anything here changing.
 *
 * Constructor parameters are injected with explicit tokens, so nothing depends on
 * `emitDecoratorMetadata` (vitest's esbuild transform does not emit it).
 */
@Module({})
export class GatewayModule implements OnModuleInit {
  static of(input: GatewayInput): DynamicModule {
    return {
      module: GatewayModule,
      // ADR-060: Swagger at /docs, only where the setting shows it (./api-docs/setting.ts).
      imports: [...input.modules, ...(apiDocsOn() ? [ApiDocsModule] : [])],
      providers: [
        { provide: LAST_STEP, useValue: input.lastStep },
        { provide: LEGACY_ERROR_HANDLER, useValue: input.errorHandler },
        { provide: APP_FILTER, useClass: LegacyErrorFilter },
      ],
    };
  }

  constructor(
    @Inject(HttpAdapterHost) private readonly adapterHost: HttpAdapterHost,
    @Inject(LAST_STEP) private readonly lastStep: GatewayInput["lastStep"],
  ) {}

  onModuleInit(): void {
    const { lastStep } = this;
    this.adapterHost.httpAdapter.use((req: IncomingMessage, res: ServerResponse) => {
      handBackAsNodeMadeIt(req, res);
      lastStep(req, res);
    });
  }
}
