import type { IncomingMessage, ServerResponse } from "http";
import express from "express";
import { Inject, Module, RequestMethod, type DynamicModule, type MiddlewareConsumer, type NestModule } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { authenticate, authorize } from "@/middlewares/auth";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import fileUploadErrorHandler from "@/middlewares/fileUploadErrorHandler";
import { requireManagerScope } from "@/utils/manager-scope";
import { handBackAsNodeMadeIt } from "@/gateway/hand-back";
import { FacilityModule } from "@/areas/core/facility/facility.module";
import { FACILITY_BULK_CREATE_ROUTES, FACILITY_CREATE_ROUTES } from "@/areas/core/facility/presentation/facility.routes";
import { HttpAdapterHost } from "@nestjs/core";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { BuildingModule } from "@/areas/core/building/building.module";
import { BUILDING_TOGGLE_STATUS_ROUTES } from "@/areas/core/building/presentation/building.routes";
import { companyWritability } from "@/areas/platform/access/company-writability";

type NodeMiddleware = (req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void) => void;

/**
 * THE COMPOSITION ROOT OF THE ROUTES NESTJS SERVES (issue #103).
 *
 * A route that leaves Express must be answered exactly as Express answered it - including every refusal
 * the chain in front of its handler makes (helmet's headers, CORS on a real request and a preflight, the
 * rate limiter's headers and 429, the body parsers' and CORS's errors, authenticate's 401s, the writable-
 * company, role and manager-scope 403/404s). So nothing in that chain is re-implemented: each ported path
 * runs THE SAME middleware instances the legacy app runs (`front`, collected by createLegacyExpressApp in
 * its own order - one rate limiter, one window, counting legacy and Nest requests together), then the
 * upload error middleware the legacy app has after them, then the mount's own guards as its router file
 * applies them (src/routes/admin/index.ts lines 97-101; Manager.Routes.ts lines 56-59).
 *
 * They run inside a small Express 4 app with the legacy app's one setting that changes an answer (trust
 * proxy 1, which decides req.ip for the limiter and the audit row), after handBackAsNodeMadeIt, so they
 * see Express 4's request and response exactly as in the legacy app, and the Nest handler that follows
 * answers through Express 4's res.json - the same bytes, ETag included. A guard that answers ends the
 * request there, as it did; one that calls next(err) reaches the gateway's LegacyErrorFilter, which is the
 * legacy global error handler.
 */
function legacyChain(front: readonly express.RequestHandler[], guards: readonly express.RequestHandler[]): NodeMiddleware {
  const chain = express();
  chain.set("trust proxy", 1);
  for (const mw of front) chain.use(mw);
  chain.use(fileUploadErrorHandler);
  for (const g of guards) chain.use(g);
  return (req, res, next) => {
    handBackAsNodeMadeIt(req, res);
    chain(req as express.Request, res as express.Response, (err?: unknown) => (err ? next(err) : next()));
  };
}

export type PortedRoutesInput = {
  /** The legacy app's front middleware instances, in its order (createLegacyExpressApp). */
  front: readonly express.RequestHandler[];
  /**
   * The authentication step at the head of each mount's guards. Production passes none and gets the real
   * `authenticate` (a JWT check that hydrates req.user from the database). Issue #134: the read harness
   * (scripts/postgres-boot/serve-aggregate.ts) passes its declared header authentication - the one
   * substitution every harness lane makes for the Express routers it mounts - so a route NestJS serves is
   * compared through this same composition root, behind every other guard unchanged.
   */
  authenticate?: express.RequestHandler;
};

const PORTED_ROUTES_INPUT = Symbol("PORTED_ROUTES_INPUT");

/** Each legacy app registers its own (its own limiter instance), so the input is a provider, not a static. */
@Module({})
export class PortedRoutesModule implements NestModule {
  static register(input: PortedRoutesInput): DynamicModule {
    return {
      module: PortedRoutesModule,
      imports: [FacilityModule.register({ companyWritability }), BuildingModule.register({ companyWritability })],
      providers: [{ provide: PORTED_ROUTES_INPUT, useValue: input }],
    };
  }

  constructor(
    @Inject(PORTED_ROUTES_INPUT) private readonly input: PortedRoutesInput,
    @Inject(HttpAdapterHost) private readonly adapterHost: HttpAdapterHost,
  ) {}

  configure(consumer: MiddlewareConsumer): void {
    const input = this.input;
    const authn = input.authenticate ?? authenticate;
    const admin = legacyChain(input.front, [authn, requireWritableCompany, authorize(UserRole.ADMIN)]);
    const manager = legacyChain(input.front, [authn, requireWritableCompany, checkRole([UserRole.MANAGER]), requireManagerScope]);
    // #107: a :param that does not decode is refused AFTER the mount's chain, as Express 4 refused it
    // (src/gateway/undecodable-param.ts). Path-less, on the gateway's own Express instance, ahead of every layer the
    // consumer binds below - configure() runs before Nest registers a layer.
    const gateway = this.adapterHost.httpAdapter.getInstance() as { use: (step: ReturnType<typeof undecodableParamOf>) => void };
    gateway.use(undecodableParamOf(admin, [BUILDING_TOGGLE_STATUS_ROUTES.admin, BUILDING_TOGGLE_STATUS_ROUTES.branches]));
    gateway.use(undecodableParamOf(manager, [BUILDING_TOGGLE_STATUS_ROUTES.manager]));
    consumer.apply(admin).forRoutes(
      { path: FACILITY_CREATE_ROUTES.admin, method: RequestMethod.POST },
      { path: FACILITY_BULK_CREATE_ROUTES.admin, method: RequestMethod.POST },
      // #107: the canonical /buildings router and its legacy /branches alias sat behind the same admin guards.
      { path: BUILDING_TOGGLE_STATUS_ROUTES.admin, method: RequestMethod.PATCH },
      { path: BUILDING_TOGGLE_STATUS_ROUTES.branches, method: RequestMethod.PATCH },
    );
    consumer.apply(manager).forRoutes(
      { path: FACILITY_CREATE_ROUTES.manager, method: RequestMethod.POST },
      { path: FACILITY_BULK_CREATE_ROUTES.manager, method: RequestMethod.POST },
      { path: BUILDING_TOGGLE_STATUS_ROUTES.manager, method: RequestMethod.PATCH },
    );
  }
}
