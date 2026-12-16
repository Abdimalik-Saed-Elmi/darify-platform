import { Module, type DynamicModule } from "@nestjs/common";
import { PRODUCT_CATEGORIES } from "./application/product-categories";
import { PrismaProductCategories } from "./infrastructure/prisma-product-categories";
import { ProductCategoryController } from "./presentation/product-category.controller";

/**
 * THE SHOP'S PRODUCT CATEGORIES MODULE (shop, issue #189): the category routes of /pos/products on both mounts. The
 * controller gets its port by token; the port is bound here to the Prisma infrastructure. The guard chains are the
 * composition root's, as the Express router files owned them.
 */
@Module({})
export class ProductCategoryModule {
  static register(): DynamicModule {
    return {
      module: ProductCategoryModule,
      controllers: [ProductCategoryController],
      providers: [{ provide: PRODUCT_CATEGORIES, useClass: PrismaProductCategories }],
    };
  }
}
