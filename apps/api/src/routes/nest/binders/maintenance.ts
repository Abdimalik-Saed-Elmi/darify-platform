import type express from "express";
import { RequestMethod } from "@nestjs/common";
import { requirePmForWrites } from "@/platform/access/pm-write-gate";
import { MaintenanceModule } from "@/business/pm/maintenance/maintenance.module";
import {
  MAINTENANCE_BUILDING_BY_ID_ROUTES,
  MAINTENANCE_BUILDING_ROUTES,
  MAINTENANCE_COMPANY_BY_ID_ROUTES,
  MAINTENANCE_COMPANY_ROUTES,
  MAINTENANCE_COSTS_ROUTES,
} from "@/business/pm/maintenance/presentation/maintenance.routes";
import { legacyChain, type BoundRoute, type NodeMiddleware } from "./chain";

/** #163: Property Management's maintenance requests - MaintenanceModule, as the composition root registers it. */
export const maintenanceModule = () => MaintenanceModule.register();

/**
 * #163: Property Management's maintenance requests. The company router (MaintenanceCompany.Routes.ts) served
 * /maintenance-requests on both mounts; the building router (BuildingMaintenance.Routes.ts) served a Building's
 * requests on /admin/buildings/:buildingId, its /admin/branches/:branchId alias and /manager/buildings/:buildingId.
 * Each pair bound EXACTLY ONCE, HEAD not of its own - as facilityRoutesOf says.
 */
export function maintenanceCompanyRoutesOf(mount: "admin" | "manager"): BoundRoute[] {
  return [
    { path: MAINTENANCE_COMPANY_ROUTES[mount], method: RequestMethod.GET },
    { path: MAINTENANCE_COMPANY_ROUTES[mount], method: RequestMethod.POST },
    { path: MAINTENANCE_COSTS_ROUTES[mount], method: RequestMethod.GET },
    { path: MAINTENANCE_COMPANY_BY_ID_ROUTES[mount], method: RequestMethod.GET },
    { path: MAINTENANCE_COMPANY_BY_ID_ROUTES[mount], method: RequestMethod.PUT },
    { path: MAINTENANCE_COMPANY_BY_ID_ROUTES[mount], method: RequestMethod.DELETE },
  ];
}
export function maintenanceBuildingRoutesOf(mount: "admin" | "branches" | "manager"): BoundRoute[] {
  return [
    { path: MAINTENANCE_BUILDING_ROUTES[mount], method: RequestMethod.GET },
    { path: MAINTENANCE_BUILDING_ROUTES[mount], method: RequestMethod.POST },
    { path: MAINTENANCE_BUILDING_BY_ID_ROUTES[mount], method: RequestMethod.GET },
    { path: MAINTENANCE_BUILDING_BY_ID_ROUTES[mount], method: RequestMethod.PUT },
    { path: MAINTENANCE_BUILDING_BY_ID_ROUTES[mount], method: RequestMethod.DELETE },
  ];
}

/** #163: the admin mount's maintenance chains - each admin registration behind its own pm write gate. */
export function maintenanceAdminChains(
  front: readonly express.RequestHandler[],
  adminChain: readonly express.RequestHandler[],
): { maintenanceAdmin: NodeMiddleware; maintenanceBuildings: NodeMiddleware; maintenanceBranches: NodeMiddleware } {
  const maintenanceAdmin = legacyChain(front, [...adminChain, requirePmForWrites("/maintenance-requests") as express.RequestHandler]);
  const maintenanceBuildings = legacyChain(front, [...adminChain, requirePmForWrites("/buildings/:buildingId/maintenance-requests") as express.RequestHandler]);
  const maintenanceBranches = legacyChain(front, [...adminChain, requirePmForWrites("/branches/:branchId/maintenance-requests") as express.RequestHandler]);
  return { maintenanceAdmin, maintenanceBuildings, maintenanceBranches };
}

/** The manager mount's, behind the same gates; it has no /branches alias. */
export function maintenanceManagerChains(
  front: readonly express.RequestHandler[],
  managerChain: readonly express.RequestHandler[],
): { managerMaintenance: NodeMiddleware; managerMaintenanceBuildings: NodeMiddleware } {
  const managerMaintenance = legacyChain(front, [...managerChain, requirePmForWrites("/maintenance-requests") as express.RequestHandler]);
  const managerMaintenanceBuildings = legacyChain(front, [...managerChain, requirePmForWrites("/buildings/:buildingId/maintenance-requests") as express.RequestHandler]);
  return { managerMaintenance, managerMaintenanceBuildings };
}

/**
 * #163: WHICH CHAIN AN UNDECODABLE :param MET on /admin/{buildings,branches}/:x/maintenance-requests/:maintenanceId.
 * The mount's own layer (adminRoutes.use("/buildings/:buildingId/maintenance-requests", requirePmForWrites(...), router))
 * decoded :buildingId BEFORE the pm write gate ran; the router's "/:maintenanceId" layer decoded :maintenanceId AFTER
 * it. So a raw building segment meets the admin guards alone, and a raw request segment the guards and the gate
 * (recorded in maintenance-handover.test.ts: 500 and 403 MODULE_DISABLED with pm suspended). Pure, apart from
 * running the chain it picks.
 */
export function byUndecodableSegment(segment: number, mountChain: NodeMiddleware, routerChain: NodeMiddleware): NodeMiddleware {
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

/** #163: the maintenance :param templates. */
export const maintenanceCompanyParamTemplatesOf = (mount: "admin" | "manager"): string[] => [MAINTENANCE_COMPANY_BY_ID_ROUTES[mount], MAINTENANCE_COSTS_ROUTES[mount]];
export const maintenanceBuildingListTemplateOf = (mount: "admin" | "branches" | "manager"): string => MAINTENANCE_BUILDING_ROUTES[mount];
export const maintenanceBuildingByIdTemplateOf = (mount: "admin" | "branches" | "manager"): string => MAINTENANCE_BUILDING_BY_ID_ROUTES[mount];
