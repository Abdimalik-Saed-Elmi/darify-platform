import type express from "express";
import { RequestMethod } from "@nestjs/common";
import { requireModule } from "@/middlewares/module-switch";
import { requirePmForWrites } from "@/platform/access/pm-write-gate";
import { PmBuildingDoorModule } from "@/business/pm/building-door/pm-building-door.module";
import { PM_BUILDING_ATTACHMENTS_ROUTE, PM_BUILDING_OWNER_ROUTE } from "@/business/pm/building-door/presentation/pm-building-door.routes";
import { AssocBuildingDoorModule } from "@/business/assoc/building-door/assoc-building-door.module";
import {
  ASSOC_BUILDING_ATTACHMENT_ROUTE,
  ASSOC_BUILDING_ATTACHMENTS_ROUTE,
  ASSOC_COMMITTEE_ROUTE,
  ASSOC_SHARED_PARTS_ROUTE,
} from "@/business/assoc/building-door/presentation/assoc-building-door.routes";
import { SalesBuildingDoorModule } from "@/business/sales/building-door/sales-building-door.module";
import {
  SALES_BUILDING_ATTACHMENTS_ROUTE,
  SALES_BUILDING_END_ROUTE,
  SALES_BUILDING_TITLE_CHAIN_ROUTE,
  SALES_BUILDING_TITLE_EVIDENCE_ROUTE,
} from "@/business/sales/building-door/presentation/sales-building-door.routes";
import { legacyChain, type BoundRoute, type NodeMiddleware } from "./chain";

/** #110: the three businesses' building doors - their Modules, in the composition root's order. */
export const pmBuildingDoorModule = () => PmBuildingDoorModule.register();
export const assocBuildingDoorModule = () => AssocBuildingDoorModule.register();
export const salesBuildingDoorModule = () => SalesBuildingDoorModule.register();

/**
 * #110: the no-money routes of the three businesses' building doors, admin mount only (Manager.Routes.ts mounts none
 * of them). Each pair bound EXACTLY ONCE, HEAD not of its own - as facilityRoutesOf says. Each door has its own chain
 * (businessDoorChains): the admin mount's guards, then what the door's router mount ran. Their money routes - pm
 * attach, units, end and start (property.ts); assoc attach and end (associations.ts); sales attach and PATCH, still on Express - are not bound here.
 */
export const PM_DOOR_ROUTES: BoundRoute[] = [
  { path: PM_BUILDING_ATTACHMENTS_ROUTE, method: RequestMethod.GET },
  { path: PM_BUILDING_OWNER_ROUTE, method: RequestMethod.POST },
];
export const ASSOC_DOOR_ROUTES: BoundRoute[] = [
  { path: ASSOC_BUILDING_ATTACHMENTS_ROUTE, method: RequestMethod.GET },
  { path: ASSOC_BUILDING_ATTACHMENT_ROUTE, method: RequestMethod.PATCH },
  { path: ASSOC_SHARED_PARTS_ROUTE, method: RequestMethod.POST },
  { path: ASSOC_COMMITTEE_ROUTE, method: RequestMethod.POST },
];
export const SALES_DOOR_ROUTES: BoundRoute[] = [
  { path: SALES_BUILDING_ATTACHMENTS_ROUTE, method: RequestMethod.GET },
  { path: SALES_BUILDING_END_ROUTE, method: RequestMethod.POST },
  { path: SALES_BUILDING_TITLE_CHAIN_ROUTE, method: RequestMethod.POST },
  { path: SALES_BUILDING_TITLE_EVIDENCE_ROUTE, method: RequestMethod.POST },
];

/**
 * #110: the three businesses' doors, each the admin mount's guards and then what its router mount ran
 * (src/routes/admin/index.ts):
 *   pm     adminRoutes.use("/pm/buildings/:buildingId", requirePmForWrites("/pm/buildings/:buildingId"), router) -
 *          the pm write gate (a GET passes it; a write needs the Company to hold pm);
 *   assoc  adminRoutes.use("/associations", associationStatementRoutes) and then ("/associations", associationRoutes),
 *          EACH of which opens with router.use(requireModule("assoc")) - so Express asked the switch twice on every
 *          door request, and so does this chain (the second asks the same store and answers the same);
 *   sales  adminRoutes.use("/sales", salesRoutes), which opens with router.use(requireModule("sales")).
 */
export function businessDoorChains(
  front: readonly express.RequestHandler[],
  adminChain: readonly express.RequestHandler[],
): { pmDoor: NodeMiddleware; assocDoor: NodeMiddleware; salesDoor: NodeMiddleware } {
  const pmDoor = legacyChain(front, [...adminChain, requirePmForWrites("/pm/buildings/:buildingId") as express.RequestHandler]);
  const assocDoor = legacyChain(front, [...adminChain, requireModule("assoc") as express.RequestHandler, requireModule("assoc") as express.RequestHandler]);
  const salesDoor = legacyChain(front, [...adminChain, requireModule("sales") as express.RequestHandler]);
  return { pmDoor, assocDoor, salesDoor };
}
