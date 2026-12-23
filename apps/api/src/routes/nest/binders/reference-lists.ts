import { RequestMethod } from "@nestjs/common";
import { StockReferenceListsModule } from "@/business/stock/reference-lists/reference-lists.module";
import {
  INVENTORY_CATEGORIES_ROUTES,
  INVENTORY_CATEGORY_BY_ID_ROUTES,
  SUPPLIER_BY_ID_ROUTES,
  SUPPLIERS_ROUTES,
  UNIT_OF_MEASURE_BY_ID_ROUTES,
  UNITS_OF_MEASURE_ROUTES,
} from "@/business/stock/reference-lists/presentation/reference-lists.routes";
import { ProductCategoryModule } from "@/business/shop/product-category/product-category.module";
import { PRODUCT_CATEGORIES_ROUTES, PRODUCT_CATEGORY_BY_ID_ROUTES } from "@/business/shop/product-category/presentation/product-category.routes";
import type { BoundRoute } from "./chain";

/** #189: the reference lists' Modules, in the composition root's order. */
export const stockReferenceListsModule = () => StockReferenceListsModule.register();
export const productCategoryModule = () => ProductCategoryModule.register();

/**
 * #189: the reference lists. Express mounted UnitsOfMeasure.Routes.ts at /units-of-measure, Supplier.Routes.ts at
 * /suppliers, Inventory.Routes.ts at /inventory and Product.Routes.ts at /pos/products, on both mounts, behind the
 * mount's guards alone - except the two Units of Measure writes, whose route added authorize(UserRole.ADMIN) after
 * them (referenceListAdminOnlyRoutesOf). Each pair bound EXACTLY ONCE, HEAD not of its own - as facilityRoutesOf says.
 */
export function referenceListRoutesOf(mount: "admin" | "manager"): BoundRoute[] {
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
export function referenceListAdminOnlyRoutesOf(mount: "admin" | "manager"): BoundRoute[] {
  return [
    { path: UNITS_OF_MEASURE_ROUTES[mount], method: RequestMethod.POST },
    { path: UNIT_OF_MEASURE_BY_ID_ROUTES[mount], method: RequestMethod.PATCH },
  ];
}
/** #189: the :params of the reference lists - each decoded by its router's route layer, after the mount's guards and before a route's own middleware. */
export function referenceListParamTemplatesOf(mount: "admin" | "manager"): string[] {
  return [UNIT_OF_MEASURE_BY_ID_ROUTES[mount], SUPPLIER_BY_ID_ROUTES[mount], INVENTORY_CATEGORY_BY_ID_ROUTES[mount], PRODUCT_CATEGORY_BY_ID_ROUTES[mount]];
}
