import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import type { ProductCategoriesPort, ProductCategoryRow, ProductCategoryWhere } from "../application/product-categories";

/**
 * The shop's product categories, on Prisma (issue #189): every database call ProductController's four category
 * handlers made - same model, same filter, same include, same order - moved here whole.
 */
@Injectable()
export class PrismaProductCategories implements ProductCategoriesPort {
  async list(where: ProductCategoryWhere): Promise<ProductCategoryRow[]> {
    const categories = await prisma.saleProductCategory.findMany({
      where: where as Prisma.SaleProductCategoryWhereInput,
      orderBy: { name: "asc" },
      include: { _count: { select: { products: true } } },
    });
    return categories.map(({ _count, ...c }) => ({ ...c, productCount: _count.products })) as unknown as ProductCategoryRow[];
  }
  async findOne(where: ProductCategoryWhere): Promise<ProductCategoryRow | null> {
    return (await prisma.saleProductCategory.findFirst({ where: where as Prisma.SaleProductCategoryWhereInput })) as unknown as ProductCategoryRow | null;
  }
  async create(data: { name: string; description: string | null; companyId: string }): Promise<ProductCategoryRow> {
    return (await prisma.saleProductCategory.create({ data })) as unknown as ProductCategoryRow;
  }
  async update(categoryId: string, data: Record<string, unknown>): Promise<ProductCategoryRow> {
    return (await prisma.saleProductCategory.update({ where: { id: categoryId }, data: data as Prisma.SaleProductCategoryUpdateInput })) as unknown as ProductCategoryRow;
  }
  async countLiveProducts(categoryId: string): Promise<number> {
    return prisma.saleProduct.count({ where: { categoryId, isDeleted: false } });
  }
  async markDeleted(categoryId: string): Promise<void> {
    await prisma.saleProductCategory.update({ where: { id: categoryId }, data: { isDeleted: true, isActive: false } });
  }
}
