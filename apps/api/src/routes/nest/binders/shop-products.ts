import type express from "express";
import { RequestMethod } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { checkRole } from "@/middlewares/roles";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { PRODUCT_CATEGORIES_ROUTES } from "@/business/shop/product-category/presentation/product-category.routes";
import { ShopProductsModule } from "@/business/shop/products/products.module";
import {
  PRODUCTS_ROUTES,
  PRODUCT_ADJUSTMENTS_ROUTES,
  PRODUCT_BATCHES_ROUTES,
  PRODUCT_BATCH_COST_ROUTES,
  PRODUCT_BY_ID_ROUTES,
  PRODUCT_HISTORY_ROUTES,
  PRODUCT_STOCK_IN_ROUTES,
} from "@/business/shop/products/presentation/products.routes";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

type Mount = "admin" | "manager";
const { DELETE, GET, HEAD, PATCH, POST, PUT } = RequestMethod;

/** The routes behind a mount's guards alone, in the router's order, each pair bound EXACTLY ONCE, HEAD not of its own. */
const routesOf = (mount: Mount): BoundRoute[] => [
  { path: PRODUCTS_ROUTES[mount], method: GET },
  { path: PRODUCTS_ROUTES[mount], method: POST },
  { path: PRODUCT_STOCK_IN_ROUTES[mount], method: POST },
  { path: PRODUCT_BATCHES_ROUTES[mount], method: GET },
  { path: PRODUCT_BATCH_COST_ROUTES[mount], method: PATCH },
  { path: PRODUCT_HISTORY_ROUTES[mount], method: GET },
  { path: PRODUCT_BY_ID_ROUTES[mount], method: GET },
  { path: PRODUCT_BY_ID_ROUTES[mount], method: PUT },
  { path: PRODUCT_BY_ID_ROUTES[mount], method: DELETE },
];
/** The one route with a guard of its own: checkRole([ADMIN, MANAGER]) after the mount's guards. */
const adjustmentOf = (mount: Mount): BoundRoute => ({ path: PRODUCT_ADJUSTMENTS_ROUTES[mount], method: POST });
const paramTemplatesOf = (mount: Mount): string[] => [...new Set([...routesOf(mount), adjustmentOf(mount)].map((r) => r.path))].filter((path) => path.includes(":"));

/**
 * THE SHOP PRODUCTS (ADR-060, lane 3). Product.Routes.ts was mounted by Pos.Routes.ts at /pos/products on both mounts, behind
 * the mount's guards alone: of the guards Manager.Routes.ts put in front of /pos, none is on a path of the products.
 * POST /:productId/adjustments then ran checkRole([ADMIN, MANAGER]). The router decoded every :param before that check, so an
 * undecodable one meets the mount's guards alone.
 */
export const shopProductsBinder: AreaBinder = {
  area: "lane 3: Shop Products",
  modules: () => [ShopProductsModule.register()],
  bind(ctx) {
    const staffOnly = checkRole([UserRole.ADMIN, UserRole.MANAGER]) as express.RequestHandler;
    for (const mount of ["admin", "manager"] as const) {
      ctx.gateway.use(undecodableParamOf(ctx.chains[mount], paramTemplatesOf(mount)));
      // GET /pos/products/categories also matches GET /pos/products/:productId. ./reference-lists.ts has put the mount's guards
      // in front of it already: without this they would run twice, and the rate limiter would count one request as two.
      // HEAD is left out by name: Nest runs a GET-bound chain for HEAD, but matches an exclusion against the request's own
      // method. Never RequestMethod.ALL: PUT and DELETE on that path are /pos/products/:productId and need their guards.
      const categories = PRODUCT_CATEGORIES_ROUTES[mount];
      ctx.consumer.apply(ctx.chains[mount]).exclude({ path: categories, method: GET }, { path: categories, method: HEAD }).forRoutes(...routesOf(mount));
      ctx.consumer.apply(ctx.legacyChain([...(mount === "admin" ? ctx.adminChain : ctx.managerChain), staffOnly])).forRoutes(adjustmentOf(mount));
    }
  },
};
