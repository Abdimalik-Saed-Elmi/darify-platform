import type express from "express";
import { RequestMethod } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { checkRole } from "@/middlewares/roles";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { InventoryModule } from "@/business/stock/inventory/inventory.module";
import {
  INVENTORY_ITEM_ADJUSTMENTS_ROUTES,
  INVENTORY_ITEM_BATCH_COST_ROUTES,
  INVENTORY_ITEM_BATCHES_ROUTES,
  INVENTORY_ITEM_BY_ID_ROUTES,
  INVENTORY_ITEM_HISTORY_ROUTES,
  INVENTORY_ITEM_STOCK_IN_ROUTES,
  INVENTORY_ITEM_USAGE_PREVIEW_ROUTES,
  INVENTORY_ITEM_USAGES_ROUTES,
  INVENTORY_ITEMS_EXPORT_ROUTES,
  INVENTORY_ITEMS_LOW_STOCK_ROUTES,
  INVENTORY_ITEMS_ROUTES,
} from "@/business/stock/inventory/presentation/inventory.routes";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

type Mount = "admin" | "manager";

/** The routes Inventory.Routes.ts served on a mount behind the mount's guards alone, in its order. Each pair bound EXACTLY ONCE, HEAD not of its own. */
export const inventoryRoutesOf = (mount: Mount): BoundRoute[] => [
  { path: INVENTORY_ITEMS_LOW_STOCK_ROUTES[mount], method: RequestMethod.GET },
  { path: INVENTORY_ITEMS_EXPORT_ROUTES[mount], method: RequestMethod.GET },
  { path: INVENTORY_ITEMS_ROUTES[mount], method: RequestMethod.GET },
  { path: INVENTORY_ITEMS_ROUTES[mount], method: RequestMethod.POST },
  { path: INVENTORY_ITEM_USAGES_ROUTES[mount], method: RequestMethod.GET },
  { path: INVENTORY_ITEM_USAGE_PREVIEW_ROUTES[mount], method: RequestMethod.POST },
  { path: INVENTORY_ITEM_USAGES_ROUTES[mount], method: RequestMethod.POST },
  { path: INVENTORY_ITEM_HISTORY_ROUTES[mount], method: RequestMethod.GET },
  { path: INVENTORY_ITEM_STOCK_IN_ROUTES[mount], method: RequestMethod.POST },
  { path: INVENTORY_ITEM_BATCHES_ROUTES[mount], method: RequestMethod.GET },
  { path: INVENTORY_ITEM_BATCH_COST_ROUTES[mount], method: RequestMethod.PATCH },
  { path: INVENTORY_ITEM_BY_ID_ROUTES[mount], method: RequestMethod.GET },
  { path: INVENTORY_ITEM_BY_ID_ROUTES[mount], method: RequestMethod.PUT },
  { path: INVENTORY_ITEM_BY_ID_ROUTES[mount], method: RequestMethod.DELETE },
];
/** The one route with a guard of its own: checkRole([ADMIN, MANAGER]) after the mount's guards. */
export const inventoryAdjustmentOf = (mount: Mount): BoundRoute => ({ path: INVENTORY_ITEM_ADJUSTMENTS_ROUTES[mount], method: RequestMethod.POST });

/** Every path with a :param, as the router's layers held them. */
const paramTemplatesOf = (mount: Mount): string[] => [
  INVENTORY_ITEM_USAGES_ROUTES[mount],
  INVENTORY_ITEM_USAGE_PREVIEW_ROUTES[mount],
  INVENTORY_ITEM_ADJUSTMENTS_ROUTES[mount],
  INVENTORY_ITEM_HISTORY_ROUTES[mount],
  INVENTORY_ITEM_STOCK_IN_ROUTES[mount],
  INVENTORY_ITEM_BATCHES_ROUTES[mount],
  INVENTORY_ITEM_BATCH_COST_ROUTES[mount],
  INVENTORY_ITEM_BY_ID_ROUTES[mount],
];

/**
 * THE SUPPLIES (INVENTORY ITEMS), the day-1 example of ADR-060's move. Express mounted one router on both mounts, behind
 * the mount's guards and nothing else:
 *
 *   admin    adminRoutes.use("/inventory", inventoryRoutes)     (src/routes/admin/index.ts)
 *   manager  router.use("/inventory", inventoryRoutes)          (src/routes/manager/Manager.Routes.ts)
 *
 * so each route's chain is its mount's guards; POST /items/:itemId/adjustments then ran checkRole([ADMIN, MANAGER]) of
 * its own. The ROUTER's layers decoded :itemId and :batchId, after the mount's guards and before any guard of a route,
 * so an undecodable one meets the mount's chain alone - on the adjustments path too.
 */
export const inventoryBinder: AreaBinder = {
  area: "stock inventory items",
  modules: () => [InventoryModule.register()],
  bind(ctx) {
    const staffOnly = checkRole([UserRole.ADMIN, UserRole.MANAGER]) as express.RequestHandler;
    const adminAdjustment = ctx.legacyChain([...ctx.adminChain, staffOnly]);
    const managerAdjustment = ctx.legacyChain([...ctx.managerChain, staffOnly]);

    ctx.gateway.use(undecodableParamOf(ctx.chains.admin, paramTemplatesOf("admin")));
    ctx.gateway.use(undecodableParamOf(ctx.chains.manager, paramTemplatesOf("manager")));

    ctx.consumer.apply(ctx.chains.admin).forRoutes(...inventoryRoutesOf("admin"));
    ctx.consumer.apply(adminAdjustment).forRoutes(inventoryAdjustmentOf("admin"));
    ctx.consumer.apply(ctx.chains.manager).forRoutes(...inventoryRoutesOf("manager"));
    ctx.consumer.apply(managerAdjustment).forRoutes(inventoryAdjustmentOf("manager"));
  },
};
