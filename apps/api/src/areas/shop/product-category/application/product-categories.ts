/**
 * THE SHOP'S PRODUCT CATEGORIES ON NESTJS (issue #189, P2-14): the port the controller calls, which the module binds to
 * its Prisma infrastructure. Phase 2 preserves Express behaviour: the handlers' checks, in their order, are the
 * presentation layer's; every database call ProductController's four category handlers made is one call of this port.
 * A SaleProductCategory holds a name, a description and two flags - no money (confirmed at the pin: core-writes
 * observations, classes PC1-PC3).
 */

/** A category as the handlers answered it (its own columns, plus productCount where the read adds one). */
export type ProductCategoryRow = { id: string; name: string; isActive: boolean } & Record<string, unknown>;

/** A list or lookup filter, built by the handler exactly as the Express handler built its Prisma `where`. */
export type ProductCategoryWhere = Record<string, unknown>;

export interface ProductCategoriesPort {
  /** findMany(where) by name, each with productCount (its products, deleted ones included - the Express `_count`). */
  list(where: ProductCategoryWhere): Promise<ProductCategoryRow[]>;
  /** findFirst(where) with no relation: the row an edit or a delete starts from. */
  findOne(where: ProductCategoryWhere): Promise<ProductCategoryRow | null>;
  create(data: { name: string; description: string | null; companyId: string }): Promise<ProductCategoryRow>;
  update(categoryId: string, data: Record<string, unknown>): Promise<ProductCategoryRow>;
  /** The live products in the category (saleProduct.count, isDeleted false). */
  countLiveProducts(categoryId: string): Promise<number>;
  /** isDeleted true, isActive false: categories are never removed. */
  markDeleted(categoryId: string): Promise<void>;
}

export const PRODUCT_CATEGORIES = Symbol("PRODUCT_CATEGORIES");
