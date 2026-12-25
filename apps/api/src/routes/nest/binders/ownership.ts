import type express from "express";
import { RequestMethod } from "@nestjs/common";
import { requirePmForWrites } from "@/platform/access/pm-write-gate";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { UNIT_HANDOVER_PORTS, unitHandoverSwitch } from "@/routes/unit-handover-ports";
import { OwnershipWritesModule } from "@/business/core/ownership-writes/ownership-writes.module";
import { OWNERSHIP_BY_ID_ROUTES, UNIT_HANDOVER_ROUTE, UNIT_OWNERSHIPS_ROUTES } from "@/business/core/ownership-writes/presentation/ownership-writes.routes";
import { UnitOwnerWritesModule } from "@/business/pm/unit-owner-writes/unit-owner-writes.module";
import {
  OWNER_BULK_OWNERSHIPS_ROUTES,
  UNIT_ASSIGNMENT_ROUTES,
  UNIT_FEE_SETTINGS_ROUTES,
  UNIT_OWNER_BOOTSTRAP_ROUTES,
} from "@/business/pm/unit-owner-writes/presentation/unit-owner-writes.routes";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

type Mount = "admin" | "manager";

/** #207: the write registrations each mount served, in the routers' order; each pair bound EXACTLY ONCE. */
export const ownershipRoutesOf = (mount: Mount): BoundRoute[] => [
  { path: UNIT_OWNERSHIPS_ROUTES[mount], method: RequestMethod.POST },
  { path: UNIT_OWNER_BOOTSTRAP_ROUTES[mount], method: RequestMethod.POST },
  { path: OWNERSHIP_BY_ID_ROUTES[mount], method: RequestMethod.PUT },
  { path: OWNERSHIP_BY_ID_ROUTES[mount], method: RequestMethod.DELETE },
  { path: OWNER_BULK_OWNERSHIPS_ROUTES[mount], method: RequestMethod.POST },
];
export const unitAssignmentWriteOf = (mount: Mount): BoundRoute => ({ path: UNIT_ASSIGNMENT_ROUTES[mount], method: RequestMethod.PUT });
export const unitFeeSettingsWriteOf = (mount: Mount): BoundRoute => ({ path: UNIT_FEE_SETTINGS_ROUTES[mount], method: RequestMethod.PUT });
export const UNIT_HANDOVER_WRITE: BoundRoute = { path: UNIT_HANDOVER_ROUTE, method: RequestMethod.POST };

/**
 * #207 (P3 M05): OWNERSHIP, FEE SETTINGS, ASSIGNMENT, HANDOVER - the fifteen write registrations. Express mounted them,
 * on each mount, as
 *
 *   admin    adminRoutes.use("/units/:unitId/ownerships", ownershipUnderUnitRoutes)                         POST /
 *            adminRoutes.use("/units/:unitId/handover", unitHandoverRoutes)          POST / requireModulesFrom(handoverModules)
 *            adminRoutes.use("/units/:unitId/owners/bootstrap", ownerBootstrapRoutes)                        POST /
 *            adminRoutes.use("/units/:unitId/assignment", requirePmForWrites("/units/:unitId/assignment"), ...)  PUT /
 *            adminRoutes.use("/units/:unitId/fee-settings", requirePmForWrites("/units/:unitId/fee-settings"), ...) PUT /
 *            adminRoutes.use("/ownerships", ownershipByIdRoutes)                              PUT, DELETE /:ownershipId
 *            adminRoutes.use("/owners", ownerRoutes)                                     POST /:ownerId/ownerships/bulk
 *                                                                                 (src/routes/admin/index.ts:141-149)
 *   manager  the same routers, under the manager mount's guards (Manager.Routes.ts:60-67), now with the same two write gates;
 *            no handover.
 *
 * So each route's chain is its mount's guards, then the pm write gate of the mount it came through, then (the
 * handover) the Module switch on the body's `to`. A guard that answers ends the request there; one that calls
 * next(err) reaches LegacyErrorFilter, the legacy global handler.
 *
 * WHICH CHAIN AN UNDECODABLE :param MET: every :unitId here is in a MOUNT path, decoded by the mount's layer before
 * its pm gate or the router's Module switch ran - the mount's guards alone; :ownershipId and :ownerId were decoded by
 * the router's route layer, and those routers have no middleware of their own - again the mount's guards alone.
 *
 * THE NEIGHBOURS are other binders': GET of /units/:unitId/ownerships, /assignment and /fee-settings and GET
 * /units/:unitId/history are ./property.ts's, and every other route of /owners is ./owners.ts's (ADR-060).
 */
export const ownershipBinder: AreaBinder = {
  area: "M05 ownership, fee settings, assignment, handover",
  modules: () => [OwnershipWritesModule.register(UNIT_HANDOVER_PORTS), UnitOwnerWritesModule.register()],
  bind(ctx) {
    const pmAssignment = requirePmForWrites("/units/:unitId/assignment") as express.RequestHandler;
    const pmFeeSettings = requirePmForWrites("/units/:unitId/fee-settings") as express.RequestHandler;
    const handoverSwitch = unitHandoverSwitch() as express.RequestHandler;
    const adminAssignment = ctx.legacyChain([...ctx.adminChain, pmAssignment]);
    const adminFeeSettings = ctx.legacyChain([...ctx.adminChain, pmFeeSettings]);
    const managerAssignment = ctx.legacyChain([...ctx.managerChain, pmAssignment]);
    const managerFeeSettings = ctx.legacyChain([...ctx.managerChain, pmFeeSettings]);
    const adminHandover = ctx.legacyChain([...ctx.adminChain, handoverSwitch]);

    const templatesOf = (mount: Mount) => [
      UNIT_OWNERSHIPS_ROUTES[mount],
      UNIT_OWNER_BOOTSTRAP_ROUTES[mount],
      UNIT_ASSIGNMENT_ROUTES[mount],
      UNIT_FEE_SETTINGS_ROUTES[mount],
      OWNERSHIP_BY_ID_ROUTES[mount],
      OWNER_BULK_OWNERSHIPS_ROUTES[mount],
    ];
    ctx.gateway.use(undecodableParamOf(ctx.chains.admin, [...templatesOf("admin"), UNIT_HANDOVER_ROUTE]));
    ctx.gateway.use(undecodableParamOf(ctx.chains.manager, templatesOf("manager")));

    ctx.consumer.apply(ctx.chains.admin).forRoutes(...ownershipRoutesOf("admin"));
    ctx.consumer.apply(adminAssignment).forRoutes(unitAssignmentWriteOf("admin"));
    ctx.consumer.apply(adminFeeSettings).forRoutes(unitFeeSettingsWriteOf("admin"));
    ctx.consumer.apply(adminHandover).forRoutes(UNIT_HANDOVER_WRITE);
    ctx.consumer.apply(ctx.chains.manager).forRoutes(...ownershipRoutesOf("manager"));
    ctx.consumer.apply(managerAssignment).forRoutes(unitAssignmentWriteOf("manager"));
    ctx.consumer.apply(managerFeeSettings).forRoutes(unitFeeSettingsWriteOf("manager"));
  },
};
