import type { IncomingMessage, ServerResponse } from "http";
import express from "express";
import { Inject, Module, RequestMethod, type DynamicModule, type MiddlewareConsumer, type NestModule } from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import { UserRole } from "@prisma/client";
import { authenticate, authorize } from "@/middlewares/auth";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import fileUploadErrorHandler from "@/middlewares/fileUploadErrorHandler";
import { companyDocumentsUpload } from "@/middlewares/uploadMiddleware";
import { validateUploadedFileContent } from "@/middlewares/fileContentValidation";
import { requireManagerScope } from "@/utils/manager-scope";
import { handBackAsNodeMadeIt } from "@/gateway/hand-back";
import { FacilityModule } from "@/areas/core/facility/facility.module";
import {
  FACILITY_BULK_CREATE_ROUTES,
  FACILITY_BY_ID_ROUTES,
  FACILITY_CREATE_ROUTES,
  FACILITY_LIST_ROUTES,
} from "@/areas/core/facility/presentation/facility.routes";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { BuildingModule } from "@/areas/core/building/building.module";
import { BUILDING_BY_ID_ROUTES, BUILDING_PICTURE_ROUTES, BUILDING_TOGGLE_STATUS_ROUTES } from "@/areas/core/building/presentation/building.routes";
import { companyWritability } from "@/areas/platform/access/company-writability";
import { pmBuildingDependents } from "@/areas/pm/building-dependents";
import { PersonModule } from "@/areas/core/person/person.module";
import { PERSON_BY_ID_ROUTE, PERSON_CREATE_ROUTE, PERSON_LIST_ROUTE } from "@/areas/core/person/presentation/person.routes";
import { UnitTypeModule } from "@/areas/core/unit-type/unit-type.module";
import { UNIT_TYPE_BULK_ROUTES, UNIT_TYPE_BY_ID_ROUTES, UNIT_TYPE_ROUTES } from "@/areas/core/unit-type/presentation/unit-type.routes";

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

/**
 * Every facility route of one mount, with the method its chain is bound to (#103, #104). Each pair is bound
 * EXACTLY ONCE, so the chain - the one rate limiter among it - runs once per request.
 *
 * HEAD IS NOT BOUND OF ITS OWN. Express answers HEAD from a GET route (as the legacy router did, behind its
 * guards), and Nest 11 runs a middleware bound to GET for a HEAD request too (@nestjs/core middleware-module:
 * "actualRequestMethod === HEAD && requestMethod === GET"). A HEAD binding beside it would run the chain - and
 * count the rate limiter - twice on every HEAD that passes it. ported-routes.test.ts holds both halves: HEAD
 * meets the real authenticate, and the chain runs once.
 */
function facilityRoutesOf(mount: "admin" | "manager"): Array<{ path: string; method: RequestMethod }> {
  return [
    { path: FACILITY_CREATE_ROUTES[mount], method: RequestMethod.POST },
    { path: FACILITY_BULK_CREATE_ROUTES[mount], method: RequestMethod.POST },
    { path: FACILITY_LIST_ROUTES[mount], method: RequestMethod.GET },
    { path: FACILITY_BY_ID_ROUTES[mount], method: RequestMethod.GET },
    { path: FACILITY_BY_ID_ROUTES[mount], method: RequestMethod.PUT },
    { path: FACILITY_BY_ID_ROUTES[mount], method: RequestMethod.DELETE },
  ];
}

/**
 * #106: the Company's Persons, on the admin mount only (src/routes/admin/index.ts mounts /persons there and
 * nowhere else). Each pair bound EXACTLY ONCE, HEAD not of its own - as facilityRoutesOf says. POST
 * /persons/:personId/owner-login is platform's and stays on Express: it is not bound here, so it falls through.
 */
function personRoutes(): Array<{ path: string; method: RequestMethod }> {
  return [
    { path: PERSON_LIST_ROUTE, method: RequestMethod.GET },
    { path: PERSON_CREATE_ROUTE, method: RequestMethod.POST },
    { path: PERSON_BY_ID_ROUTE, method: RequestMethod.GET },
  ];
}

/**
 * #105: every unit-type route of one mount (UnitTypeCompany.Routes.ts served both). Each pair bound EXACTLY ONCE,
 * HEAD not of its own - as facilityRoutesOf says.
 */
function unitTypeRoutesOf(mount: "admin" | "manager"): Array<{ path: string; method: RequestMethod }> {
  return [
    { path: UNIT_TYPE_ROUTES[mount], method: RequestMethod.GET },
    { path: UNIT_TYPE_BULK_ROUTES[mount], method: RequestMethod.POST },
    { path: UNIT_TYPE_ROUTES[mount], method: RequestMethod.POST },
    { path: UNIT_TYPE_BY_ID_ROUTES[mount], method: RequestMethod.GET },
    { path: UNIT_TYPE_BY_ID_ROUTES[mount], method: RequestMethod.PUT },
    { path: UNIT_TYPE_BY_ID_ROUTES[mount], method: RequestMethod.DELETE },
  ];
}

/** Each legacy app registers its own (its own limiter instance), so the input is a provider, not a static. */
@Module({})
export class PortedRoutesModule implements NestModule {
  static register(input: PortedRoutesInput): DynamicModule {
    return {
      module: PortedRoutesModule,
      imports: [
        FacilityModule.register({ companyWritability }),
        BuildingModule.register({ companyWritability, pmDependents: pmBuildingDependents }),
        PersonModule.register({ companyWritability }),
        UnitTypeModule.register({ companyWritability }),
      ],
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
    // #107 (B2/B3): the picture uploads ran the route's own multer and content check AFTER the mount's guards
    // (Building.Routes.ts: router.post("/upload/:buildingId/image", companyDocumentsUpload,
    // validateUploadedFileContent, handler)), so their chain is the mount's with those two appended. A multer
    // error goes on to LegacyErrorFilter - the legacy global handler - as it went there from the router.
    const ROUTE_UPLOAD = [companyDocumentsUpload, validateUploadedFileContent] as express.RequestHandler[];
    const adminUpload = legacyChain(input.front, [authn, requireWritableCompany, authorize(UserRole.ADMIN), ...ROUTE_UPLOAD]);
    const managerUpload = legacyChain(input.front, [authn, requireWritableCompany, checkRole([UserRole.MANAGER]), requireManagerScope, ...ROUTE_UPLOAD]);
    // #104, #107: a :param that does not decode is refused AFTER the mount's chain, as Express 4 refused it
    // (src/gateway/undecodable-param.ts, the one implementation for every ported route). Path-less, on the
    // gateway's own Express instance, ahead of every layer the consumer binds below: Nest binds a plain path
    // EXACTLY (an all() route), so a step that must see the raw segment before any `:param` layer is matched
    // cannot be bound through the consumer. configure() runs before Nest registers a layer.
    const gateway = this.adapterHost.httpAdapter.getInstance() as { use: (step: NodeMiddleware) => void };
    // #106: /persons/<raw> too - the legacy Person router's `/:personId` layer failed the decode for every
    // method after the admin mount's chain, as the facility router's did (recorded in persons-handover.test.ts).
    gateway.use(
      undecodableParamOf(admin, [
        FACILITY_BY_ID_ROUTES.admin,
        BUILDING_TOGGLE_STATUS_ROUTES.admin,
        BUILDING_TOGGLE_STATUS_ROUTES.branches,
        BUILDING_BY_ID_ROUTES.admin,
        BUILDING_BY_ID_ROUTES.branches,
        PERSON_BY_ID_ROUTE,
        // #105: /unit-types/<raw> (recorded in unit-types-handover.test.ts).
        UNIT_TYPE_BY_ID_ROUTES.admin,
        // #107 (B2/B3): the decode failed at the route's match, before its multer - so the mount's chain alone runs.
        BUILDING_PICTURE_ROUTES.cover.admin,
        BUILDING_PICTURE_ROUTES.cover.branches,
        BUILDING_PICTURE_ROUTES.gallery.admin,
        BUILDING_PICTURE_ROUTES.gallery.branches,
      ]),
    );
    gateway.use(
      undecodableParamOf(manager, [
        FACILITY_BY_ID_ROUTES.manager,
        BUILDING_TOGGLE_STATUS_ROUTES.manager,
        BUILDING_BY_ID_ROUTES.manager,
        UNIT_TYPE_BY_ID_ROUTES.manager,
        BUILDING_PICTURE_ROUTES.cover.manager,
        BUILDING_PICTURE_ROUTES.gallery.manager,
      ]),
    );
    consumer.apply(admin).forRoutes(
      ...facilityRoutesOf("admin"),
      ...personRoutes(),
      // #107: the canonical /buildings router and its legacy /branches alias sat behind the same admin guards.
      { path: BUILDING_TOGGLE_STATUS_ROUTES.admin, method: RequestMethod.PATCH },
      { path: BUILDING_TOGGLE_STATUS_ROUTES.branches, method: RequestMethod.PATCH },
      { path: BUILDING_BY_ID_ROUTES.admin, method: RequestMethod.DELETE },
      { path: BUILDING_BY_ID_ROUTES.branches, method: RequestMethod.DELETE },
      { path: BUILDING_BY_ID_ROUTES.admin, method: RequestMethod.PUT },
      { path: BUILDING_BY_ID_ROUTES.branches, method: RequestMethod.PUT },
      // #105: every unit-type route of the admin mount.
      ...unitTypeRoutesOf("admin"),
    );
    consumer
      .apply(manager)
      .forRoutes(
        ...facilityRoutesOf("manager"),
        { path: BUILDING_TOGGLE_STATUS_ROUTES.manager, method: RequestMethod.PATCH },
        { path: BUILDING_BY_ID_ROUTES.manager, method: RequestMethod.DELETE },
        { path: BUILDING_BY_ID_ROUTES.manager, method: RequestMethod.PUT },
        ...unitTypeRoutesOf("manager"),
      );
    consumer.apply(adminUpload).forRoutes(
      { path: BUILDING_PICTURE_ROUTES.cover.admin, method: RequestMethod.POST },
      { path: BUILDING_PICTURE_ROUTES.cover.branches, method: RequestMethod.POST },
      { path: BUILDING_PICTURE_ROUTES.gallery.admin, method: RequestMethod.POST },
      { path: BUILDING_PICTURE_ROUTES.gallery.branches, method: RequestMethod.POST },
    );
    consumer
      .apply(managerUpload)
      .forRoutes({ path: BUILDING_PICTURE_ROUTES.cover.manager, method: RequestMethod.POST }, { path: BUILDING_PICTURE_ROUTES.gallery.manager, method: RequestMethod.POST });
  }
}
