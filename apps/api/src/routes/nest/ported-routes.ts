import express from "express";
import { Inject, Module, type DynamicModule, type MiddlewareConsumer, type NestModule } from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import { UserRole } from "@prisma/client";
import { authenticate, authorize } from "@/middlewares/auth";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import { companyDocumentsUpload } from "@/middlewares/uploadMiddleware";
import { validateUploadedFileContent } from "@/middlewares/fileContentValidation";
import { requireManagerScope } from "@/utils/manager-scope";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { legacyChain, type NodeMiddleware } from "./binders/chain";
import { facilityModule, facilityParamTemplateOf, facilityRoutesOf } from "./binders/facility";
import {
  buildingModule,
  buildingParamTemplatesOf,
  buildingPictureParamTemplatesOf,
  buildingPictureRoutesOf,
  buildingRoutesOf,
} from "./binders/building";
import { personModule, personParamTemplates, personRoutes } from "./binders/person";
import { unitTypeModule, unitTypeParamTemplateOf, unitTypeRoutesOf } from "./binders/unit-type";
import { buildingUnitRoutesOf, companyUnitParamTemplatesOf, companyUnitRoutesOf, unitModule, unitParamTemplatesOf, unitUploadRoutesOf } from "./binders/unit";
import { COMPANY_OVERRIDE_PARAM_TEMPLATES, COMPANY_OVERRIDE_ROUTES, companyOverrideModule } from "./binders/company-overrides";
import {
  ASSOC_DOOR_ROUTES,
  assocBuildingDoorModule,
  businessDoorChains,
  PM_DOOR_ROUTES,
  pmBuildingDoorModule,
  SALES_DOOR_ROUTES,
  salesBuildingDoorModule,
} from "./binders/business-doors";
import {
  SALES_INVENTORY_ROUTES,
  SALES_TITLE_EVIDENCE,
  SALES_TITLE_ROUTES,
  salesInventoryParamTemplates,
  salesTitleChains,
  salesTitleModule,
  salesTitleParamTemplates,
} from "./binders/sales-title";
import {
  byUndecodableSegment,
  maintenanceAdminChains,
  maintenanceBuildingByIdTemplateOf,
  maintenanceBuildingListTemplateOf,
  maintenanceBuildingRoutesOf,
  maintenanceCompanyParamTemplatesOf,
  maintenanceCompanyRoutesOf,
  maintenanceManagerChains,
  maintenanceModule,
} from "./binders/maintenance";
import {
  productCategoryModule,
  referenceListAdminOnlyRoutesOf,
  referenceListParamTemplatesOf,
  referenceListRoutesOf,
  stockReferenceListsModule,
} from "./binders/reference-lists";
import { APPENDED_BINDERS, type BinderContext } from "./binders";

/**
 * THE COMPOSITION ROOT OF THE ROUTES NESTJS SERVES (issue #103). Why each ported path runs the Express app's own chain,
 * and how: ./binders/chain.ts (legacyChain).
 *
 * Phase 3 F3 split the areas out, one binder file per area under ./binders/ - each area's route lists, :param
 * templates, Module registration and door chains. This file still composes them, in the order it always did: the
 * Modules, then every path-less gateway step, then every consumer binding. A slice that ports a new area appends an
 * AreaBinder to ./binders/index.ts (APPENDED_BINDERS) and does not edit this file.
 */
export type PortedRoutesInput = {
  /** The request front (src/platform/request-front.ts): the instances the gateway's last step runs too, in the same order. */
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

/** Each gateway registers its own (its own limiter instance), so the input is a provider, not a static. */
@Module({})
export class PortedRoutesModule implements NestModule {
  static register(input: PortedRoutesInput): DynamicModule {
    return {
      module: PortedRoutesModule,
      imports: [
        facilityModule(),
        buildingModule(),
        personModule(),
        unitTypeModule(),
        unitModule(),
        companyOverrideModule(),
        pmBuildingDoorModule(),
        assocBuildingDoorModule(),
        salesBuildingDoorModule(),
        salesTitleModule(),
        maintenanceModule(),
        stockReferenceListsModule(),
        productCategoryModule(),
        ...APPENDED_BINDERS.flatMap((b) => b.modules()),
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
    // #108 (C2/C3): the unit picture uploads' chains are the same - the mount's guards, then that multer and content check.
    const ROUTE_UPLOAD = [companyDocumentsUpload, validateUploadedFileContent] as express.RequestHandler[];
    const adminUpload = legacyChain(input.front, [authn, requireWritableCompany, authorize(UserRole.ADMIN), ...ROUTE_UPLOAD]);
    const managerUpload = legacyChain(input.front, [authn, requireWritableCompany, checkRole([UserRole.MANAGER]), requireManagerScope, ...ROUTE_UPLOAD]);
    // #153: the global mount's chain - authenticate, then authorize(GLOBAL_ADMIN), and nothing else.
    // No requireWritableCompany: platform staff act on any Company.
    const global = legacyChain(input.front, [authn, authorize(UserRole.GLOBAL_ADMIN)]);
    // #110: the three businesses' doors, each the admin mount's guards and then what its router mount ran (./binders/business-doors.ts).
    const adminChain = [authn, requireWritableCompany, authorize(UserRole.ADMIN)] as express.RequestHandler[];
    const { pmDoor, assocDoor, salesDoor } = businessDoorChains(input.front, adminChain);
    // #194: the sales title chain's two chains, built where #201 built them (./binders/sales-title.ts).
    const { salesTitle, salesTitleEvidence } = salesTitleChains(input.front, adminChain);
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
        facilityParamTemplateOf("admin"),
        ...buildingParamTemplatesOf("admin"),
        ...personParamTemplates(),
        // #105: /unit-types/<raw> (recorded in unit-types-handover.test.ts).
        unitTypeParamTemplateOf("admin"),
        // #108: a raw :buildingId / :branchId failed the units mount's decode, a raw :unitId the router's
        // (recorded in units-handover.test.ts).
        ...unitParamTemplatesOf("admin"),
        ...unitParamTemplatesOf("branches"),
        ...companyUnitParamTemplatesOf("admin"),
        // #107 (B2/B3): the decode failed at the route's match, before its multer - so the mount's chain alone runs.
        ...buildingPictureParamTemplatesOf("admin"),
      ]),
    );
    // #110: a raw :buildingId failed the pm mount's decode (adminRoutes.use("/pm/buildings/:buildingId", ...)) after the
    // admin guards and BEFORE requirePmForWrites; the assoc and sales routers' route layers failed it after their
    // Module switches (recorded in business-doors-handover.test.ts).
    gateway.use(undecodableParamOf(admin, PM_DOOR_ROUTES.map((r) => r.path)));
    gateway.use(undecodableParamOf(assocDoor, ASSOC_DOOR_ROUTES.map((r) => r.path)));
    gateway.use(undecodableParamOf(salesDoor, SALES_DOOR_ROUTES.map((r) => r.path)));
    // #194: a raw :unitId failed Sales.Routes.ts's route layer after its switch; a raw :unitId or :chainId on /sales/title
    // failed Title.Routes.ts's route layer after both switches and before the evidence's multer.
    gateway.use(undecodableParamOf(salesDoor, salesInventoryParamTemplates()));
    gateway.use(undecodableParamOf(salesTitle, salesTitleParamTemplates()));
    // #163: the maintenance requests. The company router's "/:maintenanceId" layers decoded after the mount's pm gate,
    // the admin's and the manager's; a Building's requests as byUndecodableSegment says (segment 5 is :buildingId /
    // :branchId in /api/v1/admin/<buildings|branches>/<id>/maintenance-requests/...).
    const { maintenanceAdmin, maintenanceBuildings, maintenanceBranches } = maintenanceAdminChains(input.front, adminChain);
    const managerChain = [authn, requireWritableCompany, checkRole([UserRole.MANAGER]), requireManagerScope] as express.RequestHandler[];
    const { managerMaintenance, managerMaintenanceBuildings } = maintenanceManagerChains(input.front, managerChain);
    gateway.use(undecodableParamOf(maintenanceAdmin, maintenanceCompanyParamTemplatesOf("admin")));
    gateway.use(undecodableParamOf(admin, [maintenanceBuildingListTemplateOf("admin"), maintenanceBuildingListTemplateOf("branches")]));
    gateway.use(undecodableParamOf(byUndecodableSegment(5, admin, maintenanceBuildings), [maintenanceBuildingByIdTemplateOf("admin")]));
    gateway.use(undecodableParamOf(byUndecodableSegment(5, admin, maintenanceBranches), [maintenanceBuildingByIdTemplateOf("branches")]));
    gateway.use(undecodableParamOf(managerMaintenance, maintenanceCompanyParamTemplatesOf("manager")));
    gateway.use(undecodableParamOf(byUndecodableSegment(5, manager, managerMaintenanceBuildings), [maintenanceBuildingByIdTemplateOf("manager")]));
    gateway.use(
      undecodableParamOf(manager, [
        maintenanceBuildingListTemplateOf("manager"),
        facilityParamTemplateOf("manager"),
        ...buildingParamTemplatesOf("manager"),
        unitTypeParamTemplateOf("manager"),
        ...unitParamTemplatesOf("manager"),
        ...companyUnitParamTemplatesOf("manager"),
        ...buildingPictureParamTemplatesOf("manager"),
      ]),
    );
    // #153: the overrides router's :companyId and :overrideId failed the decode after the global mount's chain.
    gateway.use(undecodableParamOf(global, COMPANY_OVERRIDE_PARAM_TEMPLATES));
    consumer.apply(global).forRoutes(...COMPANY_OVERRIDE_ROUTES);
    consumer.apply(admin).forRoutes(
      ...facilityRoutesOf("admin"),
      ...personRoutes(),
      ...buildingRoutesOf("admin"),
      // #105: every unit-type route of the admin mount.
      ...unitTypeRoutesOf("admin"),
      // #108: the units of a Building (and its /branches alias), and the Company's units.
      ...buildingUnitRoutesOf("admin"),
      ...buildingUnitRoutesOf("branches"),
      ...companyUnitRoutesOf("admin"),
    );
    consumer.apply(adminUpload).forRoutes(...unitUploadRoutesOf("admin"));
    consumer
      .apply(manager)
      .forRoutes(...facilityRoutesOf("manager"), ...buildingRoutesOf("manager"), ...unitTypeRoutesOf("manager"), ...buildingUnitRoutesOf("manager"), ...companyUnitRoutesOf("manager"));
    consumer.apply(managerUpload).forRoutes(...unitUploadRoutesOf("manager"));
    consumer.apply(adminUpload).forRoutes(...buildingPictureRoutesOf("admin"));
    consumer.apply(managerUpload).forRoutes(...buildingPictureRoutesOf("manager"));
    consumer.apply(pmDoor).forRoutes(...PM_DOOR_ROUTES);
    consumer.apply(assocDoor).forRoutes(...ASSOC_DOOR_ROUTES);
    consumer.apply(salesDoor).forRoutes(...SALES_DOOR_ROUTES);
    consumer.apply(salesDoor).forRoutes(...SALES_INVENTORY_ROUTES);
    consumer.apply(salesTitle).forRoutes(...SALES_TITLE_ROUTES);
    consumer.apply(salesTitleEvidence).forRoutes(SALES_TITLE_EVIDENCE);
    // #163: the maintenance requests - each registration behind its own pm write gate, on both mounts.
    consumer.apply(maintenanceAdmin).forRoutes(...maintenanceCompanyRoutesOf("admin"));
    consumer.apply(maintenanceBuildings).forRoutes(...maintenanceBuildingRoutesOf("admin"));
    consumer.apply(maintenanceBranches).forRoutes(...maintenanceBuildingRoutesOf("branches"));
    consumer.apply(managerMaintenance).forRoutes(...maintenanceCompanyRoutesOf("manager"));
    consumer.apply(managerMaintenanceBuildings).forRoutes(...maintenanceBuildingRoutesOf("manager"));
    // #189: the reference lists. A raw :unitId failed the route's decode BEFORE its authorize(ADMIN) ran, so the
    // undecodable step runs the mount's chain alone (recorded in reference-lists-handover.test.ts).
    gateway.use(undecodableParamOf(admin, referenceListParamTemplatesOf("admin")));
    gateway.use(undecodableParamOf(manager, referenceListParamTemplatesOf("manager")));
    const adminOnlyAfter = (guards: express.RequestHandler[]) => legacyChain(input.front, [...guards, authorize(UserRole.ADMIN)]);
    consumer.apply(admin).forRoutes(...referenceListRoutesOf("admin"));
    consumer.apply(manager).forRoutes(...referenceListRoutesOf("manager"));
    consumer.apply(adminOnlyAfter(adminChain)).forRoutes(...referenceListAdminOnlyRoutesOf("admin"));
    consumer.apply(adminOnlyAfter(managerChain)).forRoutes(...referenceListAdminOnlyRoutesOf("manager"));
    // F3: the areas ported after the split, each from its own binder file, in merge order (./binders/index.ts).
    const ctx: BinderContext = {
      front: input.front,
      authn,
      adminChain,
      managerChain,
      chains: { admin, manager, adminUpload, managerUpload, global },
      legacyChain: (guards) => legacyChain(input.front, guards),
      gateway,
      consumer,
    };
    for (const binder of APPENDED_BINDERS) binder.bind(ctx);
  }
}
