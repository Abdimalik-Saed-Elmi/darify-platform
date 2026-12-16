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
import { BUILDING_BY_ID_ROUTES, BUILDING_CREATE_ROUTES, BUILDING_PICTURE_ROUTES, BUILDING_TOGGLE_STATUS_ROUTES } from "@/areas/core/building/presentation/building.routes";
import type { BuildingPlanLimits } from "@/areas/core/building/application/create-building";
import { companyWritability } from "@/areas/platform/access/company-writability";
import { pmBuildingDependents } from "@/areas/pm/building-dependents";
import { PersonModule } from "@/areas/core/person/person.module";
import { PERSON_BY_ID_ROUTE, PERSON_CREATE_ROUTE, PERSON_LIST_ROUTE } from "@/areas/core/person/presentation/person.routes";
import { UnitTypeModule } from "@/areas/core/unit-type/unit-type.module";
import { UNIT_TYPE_BULK_ROUTES, UNIT_TYPE_BY_ID_ROUTES, UNIT_TYPE_ROUTES } from "@/areas/core/unit-type/presentation/unit-type.routes";
import { UnitModule } from "@/areas/core/unit/unit.module";
import type { UnitPlanLimits } from "@/areas/core/unit/application/unit-ports";
import {
  BUILDING_UNIT_BY_ID_ROUTES,
  BUILDING_UNITS_BULK_ROUTES,
  BUILDING_UNITS_ROUTES,
  COMPANY_UNIT_BY_ID_ROUTES,
  COMPANY_UNITS_ROUTES,
  UNIT_GALLERY_UPLOAD_ROUTES,
  UNIT_IMAGE_UPLOAD_ROUTES,
  UNITS_BULK_ASSIGN_TYPE_ROUTES,
} from "@/areas/core/unit/presentation/unit.routes";
import { pmUnitFacts } from "@/areas/pm/unit-facts";
import { activeCompanyCurrency } from "@/services/company-currency";
import { checkPlanLimit, PlanLimitError } from "@/utils/plan-limits";
import { CompanyOverrideModule } from "@/areas/billing/overrides/company-override.module";
import { COMPANY_BILLING_ROUTE, COMPANY_OVERRIDE_REVOKE_ROUTE, COMPANY_OVERRIDES_ROUTE } from "@/areas/billing/overrides/presentation/company-override.routes";
import { requireModule } from "@/middlewares/module-switch";
import { requirePmForWrites } from "@/areas/platform/access/pm-write-gate";
import { PmBuildingDoorModule } from "@/areas/pm/building-door/pm-building-door.module";
import { PM_BUILDING_ATTACHMENTS_ROUTE, PM_BUILDING_OWNER_ROUTE } from "@/areas/pm/building-door/presentation/pm-building-door.routes";
import { AssocBuildingDoorModule } from "@/areas/assoc/building-door/assoc-building-door.module";
import {
  ASSOC_BUILDING_ATTACHMENT_ROUTE,
  ASSOC_BUILDING_ATTACHMENTS_ROUTE,
  ASSOC_COMMITTEE_ROUTE,
  ASSOC_SHARED_PARTS_ROUTE,
} from "@/areas/assoc/building-door/presentation/assoc-building-door.routes";
import { SalesBuildingDoorModule } from "@/areas/sales/building-door/sales-building-door.module";
import {
  SALES_BUILDING_ATTACHMENTS_ROUTE,
  SALES_BUILDING_END_ROUTE,
  SALES_BUILDING_TITLE_CHAIN_ROUTE,
  SALES_BUILDING_TITLE_EVIDENCE_ROUTE,
} from "@/areas/sales/building-door/presentation/sales-building-door.routes";
import { singleFileUpload } from "@/middlewares/uploadMiddleware";
import { SalesTitleModule } from "@/areas/sales/title-chain/sales-title.module";
import {
  SALES_INVENTORY_ATTACH_ROUTE,
  SALES_INVENTORY_DETACH_ROUTE,
  SALES_INVENTORY_ITEMS_ROUTE,
  SALES_TITLE_CHAIN_ROUTE,
  SALES_TITLE_COMPLETENESS_ROUTE,
  SALES_TITLE_EVIDENCE_ROUTE,
  SALES_TITLE_LINKS_ROUTE,
  SALES_TITLE_RULES_ROUTE,
  SALES_TITLE_UNIT_CHAIN_ROUTE,
} from "@/areas/sales/title-chain/presentation/sales-title.routes";

import { MaintenanceModule } from "@/areas/pm/maintenance/maintenance.module";
import {
  MAINTENANCE_BUILDING_BY_ID_ROUTES,
  MAINTENANCE_BUILDING_ROUTES,
  MAINTENANCE_COMPANY_BY_ID_ROUTES,
  MAINTENANCE_COMPANY_ROUTES,
  MAINTENANCE_COSTS_ROUTES,
} from "@/areas/pm/maintenance/presentation/maintenance.routes";
import { StockReferenceListsModule } from "@/areas/stock/reference-lists/reference-lists.module";
import {
  INVENTORY_CATEGORIES_ROUTES,
  INVENTORY_CATEGORY_BY_ID_ROUTES,
  SUPPLIER_BY_ID_ROUTES,
  SUPPLIERS_ROUTES,
  UNIT_OF_MEASURE_BY_ID_ROUTES,
  UNITS_OF_MEASURE_ROUTES,
} from "@/areas/stock/reference-lists/presentation/reference-lists.routes";
import { ProductCategoryModule } from "@/areas/shop/product-category/product-category.module";
import { PRODUCT_CATEGORIES_ROUTES, PRODUCT_CATEGORY_BY_ID_ROUTES } from "@/areas/shop/product-category/presentation/product-category.routes";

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

/**
 * #108: the unit routes of the three building-unit registrations (Building.Routes.ts buildUnitsRoutes, mounted at
 * /admin/buildings/:buildingId/units, its alias /admin/branches/:branchId/units, and /manager/buildings/:buildingId/units)
 * and of /units on both mounts (UnitCompany.Routes.ts) - except the two picture uploads, which have a chain of their
 * own (unitUploadRoutesOf). Each pair bound EXACTLY ONCE, HEAD not of its own - as facilityRoutesOf says.
 */
function buildingUnitRoutesOf(mount: "admin" | "branches" | "manager"): Array<{ path: string; method: RequestMethod }> {
  return [
    { path: BUILDING_UNITS_ROUTES[mount], method: RequestMethod.GET },
    { path: BUILDING_UNITS_BULK_ROUTES[mount], method: RequestMethod.POST },
    { path: BUILDING_UNITS_ROUTES[mount], method: RequestMethod.POST },
    { path: BUILDING_UNIT_BY_ID_ROUTES[mount], method: RequestMethod.GET },
    { path: BUILDING_UNIT_BY_ID_ROUTES[mount], method: RequestMethod.PUT },
    { path: BUILDING_UNIT_BY_ID_ROUTES[mount], method: RequestMethod.DELETE },
  ];
}
function companyUnitRoutesOf(mount: "admin" | "manager"): Array<{ path: string; method: RequestMethod }> {
  return [
    { path: COMPANY_UNITS_ROUTES[mount], method: RequestMethod.GET },
    { path: UNITS_BULK_ASSIGN_TYPE_ROUTES[mount], method: RequestMethod.POST },
    { path: COMPANY_UNIT_BY_ID_ROUTES[mount], method: RequestMethod.GET },
  ];
}
/**
 * #108 C2, C3: the picture uploads. UnitCompany.Routes.ts ran multer (companyDocumentsUpload) and the content check
 * AFTER the mount's guards, on these two paths only; so their chain is the mount's with those two after it - bound
 * instead of the mount's chain, not beside it, so the rate limiter still counts once. A multer or content-check
 * error goes to next(err) and LegacyErrorFilter, the legacy global handler, as it went on Express (the upload error
 * middleware sat ahead of the routes there too, and never saw it).
 */
function unitUploadRoutesOf(mount: "admin" | "manager"): Array<{ path: string; method: RequestMethod }> {
  return [
    { path: UNIT_IMAGE_UPLOAD_ROUTES[mount], method: RequestMethod.POST },
    { path: UNIT_GALLERY_UPLOAD_ROUTES[mount], method: RequestMethod.POST },
  ];
}

/** #108: the building-unit templates with a :param (the list and bulk paths carry :buildingId too). */
function unitParamTemplatesOf(mount: "admin" | "branches" | "manager"): string[] {
  return [BUILDING_UNITS_ROUTES[mount], BUILDING_UNITS_BULK_ROUTES[mount], BUILDING_UNIT_BY_ID_ROUTES[mount]];
}

/**
 * #108: the subscription's unit limit, for core's unit module. utils/plan-limits is billing's, which core may not
 * read (areas.ts), so the root adapts it: the PlanLimitError the Express handlers caught becomes the refusal they
 * answered; any other error is thrown on, as they threw it on.
 */
const unitPlanLimits: UnitPlanLimits = {
  async refusal(companyId, requested) {
    try {
      await checkPlanLimit(companyId, "units", requested);
      return null;
    } catch (e) {
      if (e instanceof PlanLimitError) {
        return { message: e.message, code: e.code, limit: e.limit, current: e.current, planName: e.planName, requested: e.requested };
      }
      throw e;
    }
  },
};

/**
 * #109: the subscription's Building limit (and its Unit limit, which never refuses), for core's building module -
 * adapted from billing's utils/plan-limits as unitPlanLimits is. checkPlanLimit reads the Company's extra-building
 * grants in both spellings of CompanyOverride.kind (b8c4f820, #108), so the PostgreSQL arm answers what MongoDB's does.
 */
const buildingPlanLimits: BuildingPlanLimits = {
  async refusal(companyId, resource, requested) {
    try {
      await checkPlanLimit(companyId, resource, requested);
      return null;
    } catch (e) {
      if (e instanceof PlanLimitError) {
        return { message: e.message, code: e.code, limit: e.limit, current: e.current, planName: e.planName, requested: e.requested };
      }
      throw e;
    }
  },
};

/**
 * #110: the no-money routes of the three businesses' building doors, admin mount only (Manager.Routes.ts mounts none
 * of them). Each pair bound EXACTLY ONCE, HEAD not of its own - as facilityRoutesOf says. Each door has its own chain
 * (businessDoorChains): the admin mount's guards, then what the door's router mount ran. Their money routes - pm
 * attach, units, end and start; assoc attach and end; sales attach and PATCH - are not bound here and stay on Express.
 */
const PM_DOOR_ROUTES = [
  { path: PM_BUILDING_ATTACHMENTS_ROUTE, method: RequestMethod.GET },
  { path: PM_BUILDING_OWNER_ROUTE, method: RequestMethod.POST },
];
const ASSOC_DOOR_ROUTES = [
  { path: ASSOC_BUILDING_ATTACHMENTS_ROUTE, method: RequestMethod.GET },
  { path: ASSOC_BUILDING_ATTACHMENT_ROUTE, method: RequestMethod.PATCH },
  { path: ASSOC_SHARED_PARTS_ROUTE, method: RequestMethod.POST },
  { path: ASSOC_COMMITTEE_ROUTE, method: RequestMethod.POST },
];
const SALES_DOOR_ROUTES = [
  { path: SALES_BUILDING_ATTACHMENTS_ROUTE, method: RequestMethod.GET },
  { path: SALES_BUILDING_END_ROUTE, method: RequestMethod.POST },
  { path: SALES_BUILDING_TITLE_CHAIN_ROUTE, method: RequestMethod.POST },
  { path: SALES_BUILDING_TITLE_EVIDENCE_ROUTE, method: RequestMethod.POST },
];

/**
 * #194 (P2-15): sales' title chain and inventory items - the six no-money writes and the five reads of Sales.Routes.ts
 * (a Unit's inventory periods, its attach and detach) and Title.Routes.ts (the rules, a Unit's chain, a chain, its
 * completeness, and the chain's create, edit, owner and evidence). Each pair bound EXACTLY ONCE, HEAD not of its own.
 * The listings and the title holds (the double-sale check, its resolution and the holds' reads) decide money and stay
 * on Express.
 */
const SALES_INVENTORY_ROUTES = [
  { path: SALES_INVENTORY_ITEMS_ROUTE, method: RequestMethod.GET },
  { path: SALES_INVENTORY_ATTACH_ROUTE, method: RequestMethod.POST },
  { path: SALES_INVENTORY_DETACH_ROUTE, method: RequestMethod.POST },
];
const SALES_TITLE_ROUTES = [
  { path: SALES_TITLE_RULES_ROUTE, method: RequestMethod.GET },
  { path: SALES_TITLE_UNIT_CHAIN_ROUTE, method: RequestMethod.GET },
  { path: SALES_TITLE_UNIT_CHAIN_ROUTE, method: RequestMethod.POST },
  { path: SALES_TITLE_CHAIN_ROUTE, method: RequestMethod.GET },
  { path: SALES_TITLE_CHAIN_ROUTE, method: RequestMethod.PATCH },
  { path: SALES_TITLE_LINKS_ROUTE, method: RequestMethod.POST },
  { path: SALES_TITLE_COMPLETENESS_ROUTE, method: RequestMethod.GET },
];
const SALES_TITLE_EVIDENCE = { path: SALES_TITLE_EVIDENCE_ROUTE, method: RequestMethod.POST };

/**
 * #163: Property Management's maintenance requests. The company router (MaintenanceCompany.Routes.ts) served
 * /maintenance-requests on both mounts; the building router (BuildingMaintenance.Routes.ts) served a Building's
 * requests on /admin/buildings/:buildingId, its /admin/branches/:branchId alias and /manager/buildings/:buildingId.
 * Each pair bound EXACTLY ONCE, HEAD not of its own - as facilityRoutesOf says.
 */
function maintenanceCompanyRoutesOf(mount: "admin" | "manager"): Array<{ path: string; method: RequestMethod }> {
  return [
    { path: MAINTENANCE_COMPANY_ROUTES[mount], method: RequestMethod.GET },
    { path: MAINTENANCE_COMPANY_ROUTES[mount], method: RequestMethod.POST },
    { path: MAINTENANCE_COSTS_ROUTES[mount], method: RequestMethod.GET },
    { path: MAINTENANCE_COMPANY_BY_ID_ROUTES[mount], method: RequestMethod.GET },
    { path: MAINTENANCE_COMPANY_BY_ID_ROUTES[mount], method: RequestMethod.PUT },
    { path: MAINTENANCE_COMPANY_BY_ID_ROUTES[mount], method: RequestMethod.DELETE },
  ];
}
function maintenanceBuildingRoutesOf(mount: "admin" | "branches" | "manager"): Array<{ path: string; method: RequestMethod }> {
  return [
    { path: MAINTENANCE_BUILDING_ROUTES[mount], method: RequestMethod.GET },
    { path: MAINTENANCE_BUILDING_ROUTES[mount], method: RequestMethod.POST },
    { path: MAINTENANCE_BUILDING_BY_ID_ROUTES[mount], method: RequestMethod.GET },
    { path: MAINTENANCE_BUILDING_BY_ID_ROUTES[mount], method: RequestMethod.PUT },
    { path: MAINTENANCE_BUILDING_BY_ID_ROUTES[mount], method: RequestMethod.DELETE },
  ];
}

/**
 * #189: the reference lists. Express mounted UnitsOfMeasure.Routes.ts at /units-of-measure, Supplier.Routes.ts at
 * /suppliers, Inventory.Routes.ts at /inventory and Product.Routes.ts at /pos/products, on both mounts, behind the
 * mount's guards alone - except the two Units of Measure writes, whose route added authorize(UserRole.ADMIN) after
 * them (referenceListAdminOnlyRoutesOf). Each pair bound EXACTLY ONCE, HEAD not of its own - as facilityRoutesOf says.
 */
function referenceListRoutesOf(mount: "admin" | "manager"): Array<{ path: string; method: RequestMethod }> {
  return [
    { path: UNITS_OF_MEASURE_ROUTES[mount], method: RequestMethod.GET },
    { path: SUPPLIERS_ROUTES[mount], method: RequestMethod.GET },
    { path: SUPPLIERS_ROUTES[mount], method: RequestMethod.POST },
    { path: SUPPLIER_BY_ID_ROUTES[mount], method: RequestMethod.PATCH },
    { path: INVENTORY_CATEGORIES_ROUTES[mount], method: RequestMethod.GET },
    { path: INVENTORY_CATEGORIES_ROUTES[mount], method: RequestMethod.POST },
    { path: INVENTORY_CATEGORY_BY_ID_ROUTES[mount], method: RequestMethod.GET },
    { path: INVENTORY_CATEGORY_BY_ID_ROUTES[mount], method: RequestMethod.PUT },
    { path: INVENTORY_CATEGORY_BY_ID_ROUTES[mount], method: RequestMethod.DELETE },
    { path: PRODUCT_CATEGORIES_ROUTES[mount], method: RequestMethod.GET },
    { path: PRODUCT_CATEGORIES_ROUTES[mount], method: RequestMethod.POST },
    { path: PRODUCT_CATEGORY_BY_ID_ROUTES[mount], method: RequestMethod.PUT },
    { path: PRODUCT_CATEGORY_BY_ID_ROUTES[mount], method: RequestMethod.DELETE },
  ];
}
function referenceListAdminOnlyRoutesOf(mount: "admin" | "manager"): Array<{ path: string; method: RequestMethod }> {
  return [
    { path: UNITS_OF_MEASURE_ROUTES[mount], method: RequestMethod.POST },
    { path: UNIT_OF_MEASURE_BY_ID_ROUTES[mount], method: RequestMethod.PATCH },
  ];
}
/** #189: the :params of the reference lists - each decoded by its router's route layer, after the mount's guards and before a route's own middleware. */
function referenceListParamTemplatesOf(mount: "admin" | "manager"): string[] {
  return [UNIT_OF_MEASURE_BY_ID_ROUTES[mount], SUPPLIER_BY_ID_ROUTES[mount], INVENTORY_CATEGORY_BY_ID_ROUTES[mount], PRODUCT_CATEGORY_BY_ID_ROUTES[mount]];
}

/**
 * #163: WHICH CHAIN AN UNDECODABLE :param MET on /admin/{buildings,branches}/:x/maintenance-requests/:maintenanceId.
 * The mount's own layer (adminRoutes.use("/buildings/:buildingId/maintenance-requests", requirePmForWrites(...), router))
 * decoded :buildingId BEFORE the pm write gate ran; the router's "/:maintenanceId" layer decoded :maintenanceId AFTER
 * it. So a raw building segment meets the admin guards alone, and a raw request segment the guards and the gate
 * (recorded in maintenance-handover.test.ts: 500 and 403 MODULE_DISABLED with pm suspended). Pure, apart from
 * running the chain it picks.
 */
function byUndecodableSegment(segment: number, mountChain: NodeMiddleware, routerChain: NodeMiddleware): NodeMiddleware {
  return (req, res, next) => {
    const raw = ((req as { originalUrl?: string }).originalUrl ?? req.url ?? "").split("?")[0].split("/")[segment] ?? "";
    let mountFails = false;
    try {
      decodeURIComponent(raw);
    } catch {
      mountFails = true;
    }
    (mountFails ? mountChain : routerChain)(req, res, next);
  };
}

/** Each legacy app registers its own (its own limiter instance), so the input is a provider, not a static. */
@Module({})
export class PortedRoutesModule implements NestModule {
  static register(input: PortedRoutesInput): DynamicModule {
    return {
      module: PortedRoutesModule,
      imports: [
        FacilityModule.register({ companyWritability }),
        BuildingModule.register({ companyWritability, pmDependents: pmBuildingDependents, planLimits: buildingPlanLimits }),
        PersonModule.register({ companyWritability }),
        UnitTypeModule.register({ companyWritability }),
        UnitModule.register({ companyWritability, pmFacts: pmUnitFacts, planLimits: unitPlanLimits, companyCurrency: activeCompanyCurrency }),
        CompanyOverrideModule.register(),
        PmBuildingDoorModule.register(),
        AssocBuildingDoorModule.register(),
        SalesBuildingDoorModule.register(),
        SalesTitleModule.register(),
        MaintenanceModule.register(),
        StockReferenceListsModule.register(),
        ProductCategoryModule.register(),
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
    // #153: the global mount's chain - authenticate, then authorize(GLOBAL_ADMIN), and nothing else
    // (src/routes/global/index.ts lines 48-52). No requireWritableCompany: platform staff act on any Company.
    const global = legacyChain(input.front, [authn, authorize(UserRole.GLOBAL_ADMIN)]);
    // #110: the three businesses' doors, each the admin mount's guards and then what its router mount ran
    // (src/routes/admin/index.ts):
    //   pm     adminRoutes.use("/pm/buildings/:buildingId", requirePmForWrites("/pm/buildings/:buildingId"), router) -
    //          the pm write gate (a GET passes it; a write needs the Company to hold pm);
    //   assoc  adminRoutes.use("/associations", associationStatementRoutes) and then ("/associations", associationRoutes),
    //          EACH of which opens with router.use(requireModule("assoc")) - so Express asked the switch twice on every
    //          door request, and so does this chain (the second asks the same store and answers the same);
    //   sales  adminRoutes.use("/sales", salesRoutes), which opens with router.use(requireModule("sales")).
    const adminChain = [authn, requireWritableCompany, authorize(UserRole.ADMIN)] as express.RequestHandler[];
    const pmDoor = legacyChain(input.front, [...adminChain, requirePmForWrites("/pm/buildings/:buildingId") as express.RequestHandler]);
    const assocDoor = legacyChain(input.front, [...adminChain, requireModule("assoc") as express.RequestHandler, requireModule("assoc") as express.RequestHandler]);
    const salesDoor = legacyChain(input.front, [...adminChain, requireModule("sales") as express.RequestHandler]);
    // #194: a /sales/title request passed adminRoutes.use("/sales", salesRoutes) first - its router.use(requireModule("sales"))
    // ran, no route of it matched - and then adminRoutes.use("/sales/title", salesTitleRoutes), which opens with its own
    // router.use(requireModule("sales")). So the switch is asked twice, as on Express; the evidence route then ran
    // singleFileUpload (multer, field "file") before its handler, and a multer error went on to the legacy global handler.
    const salesTitle = legacyChain(input.front, [...adminChain, requireModule("sales") as express.RequestHandler, requireModule("sales") as express.RequestHandler]);
    const salesTitleEvidence = legacyChain(input.front, [
      ...adminChain,
      requireModule("sales") as express.RequestHandler,
      requireModule("sales") as express.RequestHandler,
      singleFileUpload as express.RequestHandler,
    ]);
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
        // #108: a raw :buildingId / :branchId failed the units mount's decode, a raw :unitId the router's
        // (recorded in units-handover.test.ts).
        ...unitParamTemplatesOf("admin"),
        ...unitParamTemplatesOf("branches"),
        COMPANY_UNIT_BY_ID_ROUTES.admin,
        UNIT_IMAGE_UPLOAD_ROUTES.admin,
        UNIT_GALLERY_UPLOAD_ROUTES.admin,
        // #107 (B2/B3): the decode failed at the route's match, before its multer - so the mount's chain alone runs.
        BUILDING_PICTURE_ROUTES.cover.admin,
        BUILDING_PICTURE_ROUTES.cover.branches,
        BUILDING_PICTURE_ROUTES.gallery.admin,
        BUILDING_PICTURE_ROUTES.gallery.branches,
      ]),
    );
    // #110: a raw :buildingId failed the pm mount's decode (adminRoutes.use("/pm/buildings/:buildingId", ...)) after the
    // admin guards and BEFORE requirePmForWrites; the assoc and sales routers' route layers failed it after their
    // Module switches (recorded in business-doors-handover.test.ts).
    gateway.use(undecodableParamOf(admin, PM_DOOR_ROUTES.map((r) => r.path)));
    gateway.use(undecodableParamOf(assocDoor, ASSOC_DOOR_ROUTES.map((r) => r.path)));
    gateway.use(undecodableParamOf(salesDoor, SALES_DOOR_ROUTES.map((r) => r.path)));
    // #194: a raw :unitId failed Sales.Routes.ts's route layer after its switch; a raw :unitId or :chainId on /sales/title
    // failed Title.Routes.ts's route layer after both switches and before the evidence's multer (Express 4 decodes a
    // layer's params when it matches the path, before its handlers run).
    gateway.use(undecodableParamOf(salesDoor, [SALES_INVENTORY_ITEMS_ROUTE, SALES_INVENTORY_ATTACH_ROUTE, SALES_INVENTORY_DETACH_ROUTE]));
    gateway.use(undecodableParamOf(salesTitle, [SALES_TITLE_UNIT_CHAIN_ROUTE, SALES_TITLE_CHAIN_ROUTE, SALES_TITLE_LINKS_ROUTE, SALES_TITLE_EVIDENCE_ROUTE, SALES_TITLE_COMPLETENESS_ROUTE]));
    // #163: the maintenance requests. The company router's "/:maintenanceId" layers decoded after the mount's pm gate
    // (admin) or the manager guards; a Building's requests as byUndecodableSegment says (segment 5 is :buildingId /
    // :branchId in /api/v1/admin/<buildings|branches>/<id>/maintenance-requests/...).
    const maintenanceAdmin = legacyChain(input.front, [...adminChain, requirePmForWrites("/maintenance-requests") as express.RequestHandler]);
    const maintenanceBuildings = legacyChain(input.front, [...adminChain, requirePmForWrites("/buildings/:buildingId/maintenance-requests") as express.RequestHandler]);
    const maintenanceBranches = legacyChain(input.front, [...adminChain, requirePmForWrites("/branches/:branchId/maintenance-requests") as express.RequestHandler]);
    gateway.use(undecodableParamOf(maintenanceAdmin, [MAINTENANCE_COMPANY_BY_ID_ROUTES.admin, MAINTENANCE_COSTS_ROUTES.admin]));
    gateway.use(undecodableParamOf(admin, [MAINTENANCE_BUILDING_ROUTES.admin, MAINTENANCE_BUILDING_ROUTES.branches]));
    gateway.use(undecodableParamOf(byUndecodableSegment(5, admin, maintenanceBuildings), [MAINTENANCE_BUILDING_BY_ID_ROUTES.admin]));
    gateway.use(undecodableParamOf(byUndecodableSegment(5, admin, maintenanceBranches), [MAINTENANCE_BUILDING_BY_ID_ROUTES.branches]));
    gateway.use(
      undecodableParamOf(manager, [
        MAINTENANCE_COMPANY_BY_ID_ROUTES.manager,
        MAINTENANCE_COSTS_ROUTES.manager,
        MAINTENANCE_BUILDING_ROUTES.manager,
        MAINTENANCE_BUILDING_BY_ID_ROUTES.manager,
        FACILITY_BY_ID_ROUTES.manager,
        BUILDING_TOGGLE_STATUS_ROUTES.manager,
        BUILDING_BY_ID_ROUTES.manager,
        UNIT_TYPE_BY_ID_ROUTES.manager,
        ...unitParamTemplatesOf("manager"),
        COMPANY_UNIT_BY_ID_ROUTES.manager,
        UNIT_IMAGE_UPLOAD_ROUTES.manager,
        UNIT_GALLERY_UPLOAD_ROUTES.manager,
        BUILDING_PICTURE_ROUTES.cover.manager,
        BUILDING_PICTURE_ROUTES.gallery.manager,
      ]),
    );
    // #153: the overrides router's :companyId and :overrideId failed the decode after the global mount's chain.
    gateway.use(undecodableParamOf(global, [COMPANY_OVERRIDES_ROUTE, COMPANY_BILLING_ROUTE, COMPANY_OVERRIDE_REVOKE_ROUTE]));
    // #153: the company overrides (src/routes/global/overridesRoutes.ts at the pinned ref), each pair bound EXACTLY
    // ONCE, HEAD not of its own - as facilityRoutesOf says.
    consumer.apply(global).forRoutes(
      { path: COMPANY_OVERRIDES_ROUTE, method: RequestMethod.GET },
      { path: COMPANY_OVERRIDES_ROUTE, method: RequestMethod.POST },
      { path: COMPANY_BILLING_ROUTE, method: RequestMethod.GET },
      { path: COMPANY_OVERRIDE_REVOKE_ROUTE, method: RequestMethod.POST },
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
      // #109: POST /buildings (the registration). The /branches alias's POST is retired - not bound, it falls through.
      { path: BUILDING_CREATE_ROUTES.admin, method: RequestMethod.POST },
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
      .forRoutes(
        ...facilityRoutesOf("manager"),
        { path: BUILDING_TOGGLE_STATUS_ROUTES.manager, method: RequestMethod.PATCH },
        { path: BUILDING_BY_ID_ROUTES.manager, method: RequestMethod.DELETE },
        { path: BUILDING_BY_ID_ROUTES.manager, method: RequestMethod.PUT },
        // #109: the manager router's create stub.
        { path: BUILDING_CREATE_ROUTES.manager, method: RequestMethod.POST },
        ...unitTypeRoutesOf("manager"),
        ...buildingUnitRoutesOf("manager"),
        ...companyUnitRoutesOf("manager"),
      );
    consumer.apply(managerUpload).forRoutes(...unitUploadRoutesOf("manager"));
    consumer.apply(adminUpload).forRoutes(
      { path: BUILDING_PICTURE_ROUTES.cover.admin, method: RequestMethod.POST },
      { path: BUILDING_PICTURE_ROUTES.cover.branches, method: RequestMethod.POST },
      { path: BUILDING_PICTURE_ROUTES.gallery.admin, method: RequestMethod.POST },
      { path: BUILDING_PICTURE_ROUTES.gallery.branches, method: RequestMethod.POST },
    );
    consumer
      .apply(managerUpload)
      .forRoutes({ path: BUILDING_PICTURE_ROUTES.cover.manager, method: RequestMethod.POST }, { path: BUILDING_PICTURE_ROUTES.gallery.manager, method: RequestMethod.POST });
    consumer.apply(pmDoor).forRoutes(...PM_DOOR_ROUTES);
    consumer.apply(assocDoor).forRoutes(...ASSOC_DOOR_ROUTES);
    consumer.apply(salesDoor).forRoutes(...SALES_DOOR_ROUTES);
    consumer.apply(salesDoor).forRoutes(...SALES_INVENTORY_ROUTES);
    consumer.apply(salesTitle).forRoutes(...SALES_TITLE_ROUTES);
    consumer.apply(salesTitleEvidence).forRoutes(SALES_TITLE_EVIDENCE);
    // #163: the maintenance requests - each admin registration behind its own pm write gate, the manager's behind none.
    consumer.apply(maintenanceAdmin).forRoutes(...maintenanceCompanyRoutesOf("admin"));
    consumer.apply(maintenanceBuildings).forRoutes(...maintenanceBuildingRoutesOf("admin"));
    consumer.apply(maintenanceBranches).forRoutes(...maintenanceBuildingRoutesOf("branches"));
    consumer.apply(manager).forRoutes(...maintenanceCompanyRoutesOf("manager"), ...maintenanceBuildingRoutesOf("manager"));
    // #189: the reference lists. A raw :unitId failed the route's decode BEFORE its authorize(ADMIN) ran, so the
    // undecodable step runs the mount's chain alone (recorded in reference-lists-handover.test.ts).
    gateway.use(undecodableParamOf(admin, referenceListParamTemplatesOf("admin")));
    gateway.use(undecodableParamOf(manager, referenceListParamTemplatesOf("manager")));
    const adminOnlyAfter = (guards: express.RequestHandler[]) => legacyChain(input.front, [...guards, authorize(UserRole.ADMIN)]);
    const managerChain = [authn, requireWritableCompany, checkRole([UserRole.MANAGER]), requireManagerScope] as express.RequestHandler[];
    consumer.apply(admin).forRoutes(...referenceListRoutesOf("admin"));
    consumer.apply(manager).forRoutes(...referenceListRoutesOf("manager"));
    consumer.apply(adminOnlyAfter(adminChain)).forRoutes(...referenceListAdminOnlyRoutesOf("admin"));
    consumer.apply(adminOnlyAfter(managerChain)).forRoutes(...referenceListAdminOnlyRoutesOf("manager"));
  }
}
