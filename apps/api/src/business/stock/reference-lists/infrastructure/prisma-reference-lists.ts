import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { createUnitOfMeasure, listUnitsOfMeasure, setUnitOfMeasureActive } from "@/services/stock/units-of-measure.service";
import { createSupplier, listSuppliers, updateSupplier } from "@/services/supplier/supplier.service";
import type { CategoryWhere, InventoryCategoriesPort, ReferenceRow, SuppliersPort, UnitsOfMeasurePort } from "../application/reference-lists";

/**
 * A Company's Units of Measure (issue #189): the functions UnitsOfMeasureController called, unchanged - so
 * ensureStockSetup (seed the ten defaults for a Company with none, map legacy items' units; once per Company per
 * process, the same in-process set the Express /inventory/items reads use) runs exactly where it ran.
 */
@Injectable()
export class PrismaUnitsOfMeasure implements UnitsOfMeasurePort {
  async list(companyId: string, options: { includeInactive: boolean }): Promise<ReferenceRow[]> {
    return (await listUnitsOfMeasure(companyId, options)) as unknown as ReferenceRow[];
  }
  async create(companyId: string, rawName: unknown): Promise<ReferenceRow> {
    return (await createUnitOfMeasure(companyId, rawName)) as unknown as ReferenceRow;
  }
  async setActive(companyId: string, unitId: string, isActive: boolean): Promise<ReferenceRow> {
    return (await setUnitOfMeasureActive(companyId, unitId, isActive)) as unknown as ReferenceRow;
  }
}

/** A Company's Suppliers (issue #189): the functions SupplierController called, unchanged. */
@Injectable()
export class PrismaSuppliers implements SuppliersPort {
  async list(companyId: string, options: { search?: string; includeInactive: boolean }): Promise<ReferenceRow[]> {
    return (await listSuppliers(companyId, options)) as unknown as ReferenceRow[];
  }
  async create(companyId: string, input: Record<string, unknown>): Promise<ReferenceRow> {
    return (await createSupplier(companyId, input)) as unknown as ReferenceRow;
  }
  async update(companyId: string, supplierId: string, input: Record<string, unknown>): Promise<ReferenceRow> {
    return (await updateSupplier(companyId, supplierId, input)) as unknown as ReferenceRow;
  }
}

const withItemCount = <T extends { _count: { items: number } }>({ _count, ...c }: T) => ({ ...c, itemCount: _count.items });

/**
 * A Company's inventory (supply) categories, on Prisma (issue #189): every database call InventoryController's five
 * category handlers made - same model, same filter, same include, same order - moved here whole.
 */
@Injectable()
export class PrismaInventoryCategories implements InventoryCategoriesPort {
  async list(where: CategoryWhere): Promise<ReferenceRow[]> {
    const categories = await prisma.inventoryCategory.findMany({
      where: where as Prisma.InventoryCategoryWhereInput,
      orderBy: { name: "asc" },
      include: { _count: { select: { items: true } } },
    });
    return categories.map(withItemCount) as unknown as ReferenceRow[];
  }
  async findOneWithCount(where: CategoryWhere): Promise<ReferenceRow | null> {
    const category = await prisma.inventoryCategory.findFirst({
      where: where as Prisma.InventoryCategoryWhereInput,
      include: { _count: { select: { items: true } } },
    });
    return category ? (withItemCount(category) as unknown as ReferenceRow) : null;
  }
  async findOne(where: CategoryWhere): Promise<ReferenceRow | null> {
    return (await prisma.inventoryCategory.findFirst({ where: where as Prisma.InventoryCategoryWhereInput })) as unknown as ReferenceRow | null;
  }
  async create(data: { name: string; description: string | null; companyId: string }): Promise<ReferenceRow> {
    return (await prisma.inventoryCategory.create({ data })) as unknown as ReferenceRow;
  }
  async update(categoryId: string, data: Record<string, unknown>): Promise<ReferenceRow> {
    return (await prisma.inventoryCategory.update({ where: { id: categoryId }, data: data as Prisma.InventoryCategoryUpdateInput })) as unknown as ReferenceRow;
  }
  async countLiveItems(categoryId: string): Promise<number> {
    return prisma.inventoryItem.count({ where: { categoryId, isDeleted: false } });
  }
  async markDeleted(categoryId: string): Promise<void> {
    await prisma.inventoryCategory.update({ where: { id: categoryId }, data: { isDeleted: true, isActive: false } });
  }
}
