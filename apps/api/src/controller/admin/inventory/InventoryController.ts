import { Request, Response } from "express";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import {
  classifyStockStatus,
  matchesStockStatusFilter,
  parseStockStatusFilter,
  planOpeningBatch,
  planStockIn,
  stockRuleMessage,
  summarizeStockStatuses,
  type StockStatus,
} from "@/services/stock/stock-rules";
import { cashAndBankRuleMessage } from "@/services/financial/cash-and-bank-rules";
import {
  adjustStock,
  ensureStockOpened,
  getStockSummary,
  hasStockMovements,
  openStock,
  setMissingBatchCost,
  stockIn,
  withStockTransaction,
  type StockItemRef,
} from "@/services/stock/stock.service";
import {
  ensureStockSetup,
  resolveItemUnits,
} from "@/services/stock/units-of-measure.service";
import {
  previewSupplyUsage,
  recordSupplyUsage,
  StockAccessError,
} from "@/services/stock/supply-usage.service";
import { getStockHistory } from "@/services/stock/stock-history.service";
import { stockStatusesFor } from "@/services/stock/stock-status.service";
import { CATEGORY_NAME_MAX, CATEGORY_NAME_TOO_LONG } from "@/services/stock/category-name";

const supplyRef = (companyId: string, itemId: string): StockItemRef => ({
  companyId,
  kind: "SUPPLY",
  itemId,
});

/** Low / Out / Expiring soon for each Supply (one query for the whole list). */
function supplyStatuses(
  companyId: string,
  items: { id: string; quantityOnHand: number; minimumStockLevel: number }[],
): Promise<Map<string, StockStatus>> {
  return stockStatusesFor(prisma, companyId, "SUPPLY", items);
}

/** A Supply from before Stock Batches: open its stock as one cost-missing batch on first view. */
async function openLegacySupplyIfNeeded(companyId: string, itemId: string): Promise<void> {
  const item = await prisma.inventoryItem.findFirst({
    where: { id: itemId, companyId, isDeleted: false },
    select: { stockOpenedAt: true },
  });
  if (item && !item.stockOpenedAt) {
    await withStockTransaction((tx) => ensureStockOpened(tx, supplyRef(companyId, itemId)));
  }
}

const parseDate = (value: unknown): Date | null =>
  value && !Number.isNaN(Date.parse(String(value))) ? new Date(String(value)) : null;

const parseBool = (value: unknown, defaultVal = false): boolean => {
  if (value === undefined || value === null) return defaultVal;
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return value === "true" || value === "1";
  return defaultVal;
};

const parseNum = (value: unknown, fallback = 0): number => {
  if (value === undefined || value === null || value === "") return fallback;
  const n = typeof value === "string" ? parseFloat(value) : Number(value);
  return Number.isNaN(n) ? fallback : n;
};

const csvEscape = (value: string | number | null | undefined): string => {
  const s = value === null || value === undefined ? "" : String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
};

const itemInclude = {
  category: { select: { id: true, name: true } },
  baseUnit: { select: { id: true, name: true } },
  buyingUnit: { select: { id: true, name: true } },
} as const;

// ===================== INVENTORY CATEGORY =====================

export const getInventoryCategories = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { search, includeInactive } = req.query;
    const where: Prisma.InventoryCategoryWhereInput = { companyId };
    if (!parseBool(includeInactive, false)) {
      where.isDeleted = false;
      where.isActive = true;
    }
    if (search) {
      where.name = { contains: String(search), mode: "insensitive" };
    }

    const categories = await prisma.inventoryCategory.findMany({
      where,
      orderBy: { name: "asc" },
      include: { _count: { select: { items: true } } },
    });

    const data = categories.map(({ _count, ...c }) => ({
      ...c,
      itemCount: _count.items,
    }));

    return res.status(200).json({ success: true, data });
  } catch (error) {
    logger.error("Error fetching inventory categories:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch inventory categories",
    });
  }
};

export const getInventoryCategoryById = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { categoryId } = req.params;
    const category = await prisma.inventoryCategory.findFirst({
      where: { id: categoryId, companyId, isDeleted: false },
      include: { _count: { select: { items: true } } },
    });

    if (!category) {
      return res.status(404).json({
        success: false,
        error: "Inventory category not found",
      });
    }

    const { _count, ...rest } = category;
    return res.status(200).json({
      success: true,
      data: { ...rest, itemCount: _count.items },
    });
  } catch (error) {
    logger.error("Error fetching inventory category:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch inventory category",
    });
  }
};

export const createInventoryCategory = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { name, description } = req.body;
    if (!name?.trim()) {
      return res.status(400).json({
        success: false,
        error: "Category name is required",
      });
    }
    // #117 (owner ruling, 6 Dec 2026): a name is at most 200 characters on both systems; made at #189's pin.
    if (name.trim().length > CATEGORY_NAME_MAX) {
      return res.status(400).json({ success: false, error: CATEGORY_NAME_TOO_LONG });
    }

    const category = await prisma.inventoryCategory.create({
      data: {
        name: name.trim(),
        description: description?.trim() || null,
        companyId,
      },
    });

    return res.status(201).json({
      success: true,
      data: category,
      message: "Inventory category created successfully",
    });
  } catch (error: any) {
    if (error?.code === "P2002") {
      return res.status(400).json({
        success: false,
        error: "A category with this name already exists for your company",
      });
    }
    logger.error("Error creating inventory category:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to create inventory category",
    });
  }
};

export const updateInventoryCategory = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { categoryId } = req.params;
    const { name, description, isActive } = req.body;

    const existing = await prisma.inventoryCategory.findFirst({
      where: { id: categoryId, companyId, isDeleted: false },
    });
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: "Inventory category not found",
      });
    }

    const data: Prisma.InventoryCategoryUpdateInput = {};
    if (name !== undefined) {
      if (!String(name).trim()) {
        return res.status(400).json({
          success: false,
          error: "Category name cannot be empty",
        });
      }
      // #117: a name is at most 200 characters on both systems.
      if (String(name).trim().length > CATEGORY_NAME_MAX) {
        return res.status(400).json({ success: false, error: CATEGORY_NAME_TOO_LONG });
      }
      data.name = String(name).trim();
    }
    if (description !== undefined) {
      data.description = description?.trim() || null;
    }
    if (isActive !== undefined) data.isActive = parseBool(isActive, true);

    const category = await prisma.inventoryCategory.update({
      where: { id: categoryId },
      data,
    });

    return res.status(200).json({
      success: true,
      data: category,
      message: "Inventory category updated successfully",
    });
  } catch (error: any) {
    if (error?.code === "P2002") {
      return res.status(400).json({
        success: false,
        error: "A category with this name already exists for your company",
      });
    }
    logger.error("Error updating inventory category:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update inventory category",
    });
  }
};

export const deleteInventoryCategory = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { categoryId } = req.params;
    const existing = await prisma.inventoryCategory.findFirst({
      where: { id: categoryId, companyId, isDeleted: false },
    });
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: "Inventory category not found",
      });
    }

    const itemCount = await prisma.inventoryItem.count({
      where: { categoryId, isDeleted: false },
    });
    if (itemCount > 0) {
      return res.status(400).json({
        success: false,
        error:
          "Cannot delete category that has inventory items. Reassign or remove items first.",
      });
    }

    await prisma.inventoryCategory.update({
      where: { id: categoryId },
      data: { isDeleted: true, isActive: false },
    });

    return res.status(200).json({
      success: true,
      message: "Inventory category deleted successfully",
    });
  } catch (error) {
    logger.error("Error deleting inventory category:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to delete inventory category",
    });
  }
};

// ===================== INVENTORY ITEM =====================

export const getInventoryItems = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const {
      search,
      skip = "0",
      take = "20",
      categoryId,
      lowStock,
      status,
      sortBy = "name",
      sortOrder = "asc",
    } = req.query;

    await ensureStockSetup(companyId);

    const where: Prisma.InventoryItemWhereInput = {
      companyId,
      isDeleted: false,
    };

    if (search) {
      const term = String(search);
      where.OR = [
        { name: { contains: term, mode: "insensitive" } },
        { location: { contains: term, mode: "insensitive" } },
        { notes: { contains: term, mode: "insensitive" } },
      ];
    }
    if (categoryId) where.categoryId = String(categoryId);

    const skipN = parseInt(String(skip), 10) || 0;
    const takeN = Math.min(parseInt(String(take), 10) || 20, 500);

    const sortField = String(sortBy);
    const allowedSort = [
      "name",
      "quantityOnHand",
      "createdAt",
      "updatedAt",
    ] as const;
    const orderField = allowedSort.includes(sortField as (typeof allowedSort)[number])
      ? sortField
      : "name";
    const orderDir = String(sortOrder).toLowerCase() === "desc" ? "desc" : "asc";

    let items = await prisma.inventoryItem.findMany({
      where,
      include: itemInclude,
      orderBy: { [orderField]: orderDir },
    });

    if (parseBool(lowStock, false)) {
      items = items.filter(
        (item) => item.quantityOnHand <= item.minimumStockLevel,
      );
    }

    // Summary counts cover everything the search/category filters match;
    // the status filter then narrows the rows.
    const statuses = await supplyStatuses(companyId, items);
    const summary = summarizeStockStatuses(items.map((i) => statuses.get(i.id)!));
    const statusFilter = parseStockStatusFilter(status);
    if (statusFilter) {
      items = items.filter((i) => matchesStockStatusFilter(statuses.get(i.id)!, statusFilter));
    }

    const total = items.length;
    const paged = items.slice(skipN, skipN + takeN);

    const data = paged.map((item) => ({
      ...item,
      isLowStock: item.quantityOnHand <= item.minimumStockLevel,
      stockStatus: statuses.get(item.id)!,
    }));

    return res.status(200).json({
      success: true,
      data: {
        items: data,
        total,
        pages: Math.ceil(total / takeN) || 1,
        summary,
      },
    });
  } catch (error) {
    logger.error("Error fetching inventory items:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch inventory items",
    });
  }
};

export const getLowStockItems = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const items = await prisma.inventoryItem.findMany({
      where: { companyId, isDeleted: false, isActive: true },
      include: itemInclude,
      orderBy: { name: "asc" },
    });

    const lowStock = items
      .filter((item) => item.quantityOnHand <= item.minimumStockLevel)
      .map((item) => ({
        ...item,
        isLowStock: true,
        shortfall: Math.max(0, item.minimumStockLevel - item.quantityOnHand),
      }));

    return res.status(200).json({ success: true, data: lowStock });
  } catch (error) {
    logger.error("Error fetching low stock items:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch low stock items",
    });
  }
};

export const exportInventoryItemsCsv = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { search, categoryId, lowStock } = req.query;

    let items = await prisma.inventoryItem.findMany({
      where: {
        companyId,
        isDeleted: false,
        ...(categoryId ? { categoryId: String(categoryId) } : {}),
      },
      include: itemInclude,
      orderBy: { name: "asc" },
    });

    if (search) {
      const term = String(search).toLowerCase();
      items = items.filter(
        (item) =>
          item.name.toLowerCase().includes(term) ||
          (item.location?.toLowerCase().includes(term) ?? false),
      );
    }
    if (parseBool(lowStock, false)) {
      items = items.filter(
        (item) => item.quantityOnHand <= item.minimumStockLevel,
      );
    }

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="inventory-export.csv"',
    );

    const header = [
      "Name",
      "Category",
      "Quantity On Hand",
      "Unit",
      "Min Stock",
      "Location",
      "Low Stock",
      "Notes",
    ].join(",");

    res.write(`${header}\n`);
    for (const item of items) {
      const line = [
        csvEscape(item.name),
        csvEscape(item.category.name),
        csvEscape(item.quantityOnHand),
        csvEscape(item.baseUnit?.name),
        csvEscape(item.minimumStockLevel),
        csvEscape(item.location),
        csvEscape(item.quantityOnHand <= item.minimumStockLevel ? "Yes" : "No"),
        csvEscape(item.notes),
      ].join(",");
      res.write(`${line}\n`);
    }
    res.end();
    return;
  } catch (error) {
    logger.error("Error exporting inventory CSV:", error);
    if (!res.headersSent) {
      return res.status(500).json({
        success: false,
        error: "Failed to export inventory",
      });
    }
    return;
  }
};

export const getInventoryItemById = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { itemId } = req.params;
    await ensureStockSetup(companyId);
    await openLegacySupplyIfNeeded(companyId, itemId);

    const item = await prisma.inventoryItem.findFirst({
      where: { id: itemId, companyId, isDeleted: false },
      include: {
        ...itemInclude,
        usages: {
          orderBy: { usedAt: "desc" },
          take: 50,
          include: {
            recordedBy: { select: { id: true, name: true, email: true } },
            maintenanceRequest: { select: { id: true, title: true } },
            unit: { select: { id: true, unitNumber: true } },
          },
        },
        _count: { select: { usages: true } },
      },
    });

    if (!item) {
      return res.status(404).json({
        success: false,
        error: "Inventory item not found",
      });
    }

    const { _count, ...rest } = item;
    const ref = supplyRef(companyId, itemId);
    const [stock, moved] = await Promise.all([
      getStockSummary(prisma, ref),
      hasStockMovements(prisma, ref),
    ]);
    const supplierIds = [
      ...new Set(stock.batches.map((b) => b.supplierId).filter((id): id is string => !!id)),
    ];
    const suppliers = supplierIds.length
      ? await prisma.supplier.findMany({
          where: { companyId, id: { in: supplierIds } },
          select: { id: true, name: true },
        })
      : [];
    const supplierName = new Map(suppliers.map((s) => [s.id, s.name]));
    return res.status(200).json({
      success: true,
      data: {
        ...rest,
        usageCount: _count.usages,
        isLowStock: rest.quantityOnHand <= rest.minimumStockLevel,
        stockStatus: classifyStockStatus({
          quantityOnHand: rest.quantityOnHand,
          minimumStockLevel: rest.minimumStockLevel,
          batches: stock.batches,
          now: new Date(),
        }),
        stock: {
          ...stock,
          batches: stock.batches.map((b) => ({
            ...b,
            supplierName: b.supplierId ? supplierName.get(b.supplierId) ?? null : null,
          })),
        },
        /** Stock is counted in the base unit, so it can no longer change. */
        baseUnitLocked: !!rest.baseUnitId && moved,
      },
    });
  } catch (error) {
    logger.error("Error fetching inventory item:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch inventory item",
    });
  }
};

export const createInventoryItem = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const {
      name,
      categoryId,
      openingStock,
      openingCostPerUnit,
      openingDate,
      baseUnitId,
      buyingUnitId,
      buyingUnitSize,
      minimumStockLevel,
      location,
      notes,
    } = req.body;

    if (!name?.trim()) {
      return res.status(400).json({
        success: false,
        error: "Item name is required",
      });
    }
    if (!categoryId) {
      return res.status(400).json({
        success: false,
        error: "Category is required",
      });
    }

    const category = await prisma.inventoryCategory.findFirst({
      where: {
        id: String(categoryId),
        companyId,
        isDeleted: false,
        isActive: true,
      },
    });
    if (!category) {
      return res.status(400).json({
        success: false,
        error: "Invalid or inactive category",
      });
    }

    const minStock = parseNum(minimumStockLevel, 0);
    if (minStock < 0) {
      return res.status(400).json({
        success: false,
        error: "Minimum stock level cannot be negative",
      });
    }

    await ensureStockSetup(companyId);
    const units = await resolveItemUnits(prisma, companyId, {
      baseUnitId,
      buyingUnitId,
      buyingUnitSize,
    });
    const opening = planOpeningBatch({
      openingStock,
      openingCostPerUnit,
      openingDate,
      now: new Date(),
    });
    const userId = (req as any).user?.id ?? null;

    const item = await withStockTransaction(async (tx) => {
      const created = await tx.inventoryItem.create({
        data: {
          name: name.trim(),
          categoryId: String(categoryId),
          quantityOnHand: 0,
          minimumStockLevel: minStock,
          location: location?.trim() || null,
          notes: notes?.trim() || null,
          baseUnitId: units.baseUnitId,
          buyingUnitId: units.buyingUnitId,
          buyingUnitSize: units.buyingUnitSize,
          companyId,
        },
      });
      await openStock(tx, {
        ...supplyRef(companyId, created.id),
        plan: opening,
        recordedById: userId,
      });
      return tx.inventoryItem.findUniqueOrThrow({
        where: { id: created.id },
        include: itemInclude,
      });
    });

    return res.status(201).json({
      success: true,
      data: {
        ...item,
        isLowStock: item.quantityOnHand <= item.minimumStockLevel,
      },
      message: "Inventory item created successfully",
    });
  } catch (error) {
    const message = stockRuleMessage(error);
    if (message) return res.status(400).json({ success: false, error: message });
    logger.error("Error creating inventory item:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to create inventory item",
    });
  }
};

export const updateInventoryItem = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { itemId } = req.params;
    const existing = await prisma.inventoryItem.findFirst({
      where: { id: itemId, companyId, isDeleted: false },
    });
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: "Inventory item not found",
      });
    }

    const {
      name,
      categoryId,
      quantityOnHand,
      baseUnitId,
      buyingUnitId,
      buyingUnitSize,
      minimumStockLevel,
      location,
      notes,
      isActive,
    } = req.body;

    if (quantityOnHand !== undefined) {
      return res.status(400).json({
        success: false,
        error:
          "Quantity on hand cannot be edited. It changes only through Stock In, usage, or a Stock Adjustment.",
      });
    }

    const data: Prisma.InventoryItemUpdateInput = {};

    if (baseUnitId !== undefined) {
      const units = await resolveItemUnits(
        prisma,
        companyId,
        { baseUnitId, buyingUnitId, buyingUnitSize },
        existing,
      );
      if (
        units.baseUnitId !== existing.baseUnitId &&
        existing.baseUnitId &&
        (await hasStockMovements(prisma, supplyRef(companyId, itemId)))
      ) {
        return res.status(400).json({
          success: false,
          error:
            "The base unit cannot be changed once stock has come in or been used, because existing quantities are counted in it.",
        });
      }
      data.baseUnit = { connect: { id: units.baseUnitId } };
      data.buyingUnit = units.buyingUnitId
        ? { connect: { id: units.buyingUnitId } }
        : { disconnect: true };
      data.buyingUnitSize = units.buyingUnitSize;
    }

    if (name !== undefined) {
      if (!String(name).trim()) {
        return res.status(400).json({
          success: false,
          error: "Item name cannot be empty",
        });
      }
      data.name = String(name).trim();
    }
    if (categoryId !== undefined) {
      const category = await prisma.inventoryCategory.findFirst({
        where: {
          id: String(categoryId),
          companyId,
          isDeleted: false,
          isActive: true,
        },
      });
      if (!category) {
        return res.status(400).json({
          success: false,
          error: "Invalid or inactive category",
        });
      }
      data.category = { connect: { id: String(categoryId) } };
    }
    if (minimumStockLevel !== undefined) {
      const minStock = parseNum(minimumStockLevel, NaN);
      if (Number.isNaN(minStock) || minStock < 0) {
        return res.status(400).json({
          success: false,
          error: "Valid minimum stock level is required",
        });
      }
      data.minimumStockLevel = minStock;
    }
    if (location !== undefined) data.location = location?.trim() || null;
    if (notes !== undefined) data.notes = notes?.trim() || null;
    if (isActive !== undefined) data.isActive = parseBool(isActive, true);

    const item = await prisma.inventoryItem.update({
      where: { id: itemId },
      data,
      include: itemInclude,
    });

    return res.status(200).json({
      success: true,
      data: {
        ...item,
        isLowStock: item.quantityOnHand <= item.minimumStockLevel,
      },
      message: "Inventory item updated successfully",
    });
  } catch (error) {
    const message = stockRuleMessage(error);
    if (message) return res.status(400).json({ success: false, error: message });
    logger.error("Error updating inventory item:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update inventory item",
    });
  }
};

export const deleteInventoryItem = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { itemId } = req.params;
    const existing = await prisma.inventoryItem.findFirst({
      where: { id: itemId, companyId, isDeleted: false },
    });
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: "Inventory item not found",
      });
    }

    await prisma.inventoryItem.update({
      where: { id: itemId },
      data: { isDeleted: true, isActive: false },
    });

    return res.status(200).json({
      success: true,
      message: "Inventory item deleted successfully",
    });
  } catch (error) {
    logger.error("Error deleting inventory item:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to delete inventory item",
    });
  }
};

// ===================== INVENTORY USAGE =====================

export const getInventoryUsages = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { itemId } = req.params;
    const { skip = "0", take = "50" } = req.query;

    const item = await prisma.inventoryItem.findFirst({
      where: { id: itemId, companyId, isDeleted: false },
      select: { id: true },
    });
    if (!item) {
      return res.status(404).json({
        success: false,
        error: "Inventory item not found",
      });
    }

    const skipN = parseInt(String(skip), 10) || 0;
    const takeN = Math.min(parseInt(String(take), 10) || 50, 200);

    const [usages, total] = await Promise.all([
      prisma.inventoryUsage.findMany({
        where: { itemId, companyId },
        include: {
          recordedBy: { select: { id: true, name: true, email: true } },
          maintenanceRequest: { select: { id: true, title: true } },
          unit: { select: { id: true, unitNumber: true } },
        },
        orderBy: { usedAt: "desc" },
        skip: skipN,
        take: takeN,
      }),
      prisma.inventoryUsage.count({ where: { itemId, companyId } }),
    ]);

    return res.status(200).json({
      success: true,
      data: { usages, total, pages: Math.ceil(total / takeN) || 1 },
    });
  } catch (error) {
    logger.error("Error fetching inventory usages:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch usage history",
    });
  }
};

/** Who may act where: a Building Manager's Buildings, or null for admins. */
const allowedBuildingIdsOf = (req: Request): string[] | null =>
  req.managerScope?.buildingIds ?? null;

const optionalId = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

/** 400 for stock rules, 403 outside a Manager's Buildings; null if unknown. */
function stockErrorResponse(res: Response, error: unknown): Response | null {
  if (error instanceof StockAccessError) {
    return res
      .status(403)
      .json({ success: false, error: error.message, code: "BUILDING_ACCESS_DENIED" });
  }
  // Brief 17 (A2): "Charge to Owner" on a Unit that is not in Property Management (pm's refusal,
  // raised through the Owner Charge service; read by its code so stock imports nothing new from pm).
  const refused = error as { code?: unknown; statusCode?: unknown; message?: string } | null;
  if (refused && refused.code === "UNIT_NOT_IN_PROPERTY_MANAGEMENT" && refused.statusCode === 409) {
    return res.status(409).json({ success: false, error: refused.message, code: refused.code });
  }
  const message = stockRuleMessage(error);
  return message ? res.status(400).json({ success: false, error: message }) : null;
}

/**
 * POST /items/:itemId/usages — use a Supply:
 * { quantityUsed, batchId? (default oldest first), usedAt?, reason?,
 *   projectReference?, maintenanceRequestId?, unitId?, chargeToOwner? }.
 * The cost comes from the Stock Batches drawn and is never typed (a
 * unitCost sent by an old client is ignored). "Charge to Owner" posts that
 * cost as an Owner Charge in the same transaction.
 */
export const recordInventoryUsage = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const userId = (req as any).user?.id;
    if (!userId) {
      return res.status(401).json({
        success: false,
        error: "Authentication required",
      });
    }

    const { itemId } = req.params;
    const body = req.body ?? {};
    const usedAtDate = parseDate(body.usedAt) ?? new Date();

    const result = await withStockTransaction(async (tx) => {
      const recorded = await recordSupplyUsage(tx, {
        companyId,
        itemId,
        quantity: body.quantityUsed ?? body.quantity,
        batchId: optionalId(body.batchId),
        usedAt: usedAtDate,
        reason: typeof body.reason === "string" ? body.reason : null,
        projectReference: typeof body.projectReference === "string" ? body.projectReference : null,
        maintenanceRequestId: optionalId(body.maintenanceRequestId),
        unitId: optionalId(body.unitId),
        chargeToOwner: parseBool(body.chargeToOwner, false),
        recordedById: userId,
        allowedBuildingIds: allowedBuildingIdsOf(req),
      });
      const updatedItem = await tx.inventoryItem.findUniqueOrThrow({
        where: { id: itemId },
        include: itemInclude,
      });
      return { ...recorded, updatedItem };
    });

    const usage = await prisma.inventoryUsage.findUnique({
      where: { id: result.usage.id },
      include: {
        recordedBy: { select: { id: true, name: true, email: true } },
        maintenanceRequest: { select: { id: true, title: true } },
        unit: { select: { id: true, unitNumber: true } },
      },
    });

    return res.status(201).json({
      success: true,
      data: {
        usage: usage ?? result.usage,
        split: result.draw,
        ownerCharge: result.ownerCharge,
        item: {
          ...result.updatedItem,
          isLowStock:
            result.updatedItem.quantityOnHand <=
            result.updatedItem.minimumStockLevel,
        },
      },
      message: result.ownerCharge
        ? "Usage recorded and charged to the Owner"
        : "Usage recorded successfully",
    });
  } catch (error: any) {
    const handled = stockErrorResponse(res, error);
    if (handled) return handled;
    logger.error("Error recording inventory usage:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to record usage",
    });
  }
};

/**
 * POST /items/:itemId/usages/preview — what a usage would take and cost:
 * { quantity?, batchId?, maintenanceRequestId?, unitId? } ->
 * { split: { allocations, totalCost, hasMissingCost } | null, error, unitId,
 *   owner, canChargeToOwner }. Writes nothing.
 */
export const previewInventoryUsage = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const { itemId } = req.params;
    const body = req.body ?? {};
    const exists = await prisma.inventoryItem.findFirst({
      where: { id: itemId, companyId, isDeleted: false },
      select: { id: true },
    });
    if (!exists) {
      return res.status(404).json({ success: false, error: "Inventory item not found" });
    }
    const data = await previewSupplyUsage(prisma, {
      companyId,
      itemId,
      quantity: body.quantity,
      batchId: optionalId(body.batchId),
      maintenanceRequestId: optionalId(body.maintenanceRequestId),
      unitId: optionalId(body.unitId),
      allowedBuildingIds: allowedBuildingIdsOf(req),
      usedAt: parseDate(body.usedAt), // Brief 17 ledger review F4: the day of the work, when the form has one
    });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    const handled = stockErrorResponse(res, error);
    if (handled) return handled;
    logger.error("Error previewing inventory usage:", error);
    return res.status(500).json({ success: false, error: "Failed to preview usage" });
  }
};

/**
 * POST /items/:itemId/adjustments — a Stock Adjustment of one batch
 * (Building Managers and admins; the route checks the role):
 * { batchId, kind: QUANTITY_LOSS | COST_WRITE_DOWN, quantity? (loss),
 *   newCostPerUnit? (write-down), reason: DAMAGED | EXPIRED | MISSING | OTHER,
 *   note? (required for OTHER), adjustedAt? }.
 */
export const recordInventoryAdjustment = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const userId = (req as any).user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, error: "Authentication required" });
    }
    const { itemId } = req.params;
    const body = req.body ?? {};
    const batchId = optionalId(body.batchId);
    if (!batchId) {
      return res.status(400).json({ success: false, error: "Choose the Stock Batch to adjust" });
    }
    const exists = await prisma.inventoryItem.findFirst({
      where: { id: itemId, companyId, isDeleted: false },
      select: { id: true },
    });
    if (!exists) {
      return res.status(404).json({ success: false, error: "Inventory item not found" });
    }

    const result = await withStockTransaction((tx) =>
      adjustStock(tx, {
        ...supplyRef(companyId, itemId),
        batchId,
        adjustment: {
          kind: body.kind,
          quantity: body.quantity,
          newCostPerUnit: body.newCostPerUnit,
          reason: body.reason,
          note: body.note,
          adjustedAt: body.adjustedAt,
        },
        recordedById: userId,
      }),
    );
    return res.status(201).json({
      success: true,
      data: result,
      message: "Stock Adjustment recorded",
    });
  } catch (error) {
    const handled = stockErrorResponse(res, error);
    if (handled) return handled;
    logger.error("Error recording stock adjustment:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to record the Stock Adjustment" });
  }
};

/** GET /items/:itemId/history — Stock In, use and adjustment rows, newest first, with who. */
export const getInventoryItemHistory = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const { itemId } = req.params;
    const exists = await prisma.inventoryItem.findFirst({
      where: { id: itemId, companyId, isDeleted: false },
      select: { id: true },
    });
    if (!exists) {
      return res.status(404).json({ success: false, error: "Inventory item not found" });
    }
    await openLegacySupplyIfNeeded(companyId, itemId);
    const rows = await getStockHistory(prisma, supplyRef(companyId, itemId));
    return res.status(200).json({ success: true, data: { rows } });
  } catch (error) {
    logger.error("Error fetching stock history:", error);
    return res.status(500).json({ success: false, error: "Failed to fetch history" });
  }
};

/**
 * POST /items/:itemId/stock-in — Stock In for a Supply, paid now:
 * { quantity, inBuyingUnit?, costPerUnit (per unit entered), receivedAt?,
 *   expiresAt?, cashAndBankAccountId, supplierId?, reference?, notes? }.
 * The Stock Batch, the Cash & Bank payment and the stock receipt row are saved
 * in one transaction. `quantityReceived` is accepted for `quantity`.
 */
export const recordInventoryStockIn = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const userId = (req as any).user?.id;
    if (!userId) {
      return res.status(401).json({
        success: false,
        error: "Authentication required",
      });
    }

    const { itemId } = req.params;
    const body = req.body ?? {};
    const reference = typeof body.reference === "string" ? body.reference.trim() || null : null;
    const notes = typeof body.notes === "string" ? body.notes.trim() || null : null;

    const result = await withStockTransaction(async (tx) => {
      const item = await tx.inventoryItem.findFirst({
        where: { id: itemId, companyId, isDeleted: false, isActive: true },
        select: { id: true, name: true, buyingUnitSize: true, buyingUnitId: true },
      });
      if (!item) {
        throw new Error("ITEM_NOT_FOUND");
      }

      const plan = planStockIn(
        {
          quantity: body.quantity ?? body.quantityReceived,
          inBuyingUnit: parseBool(body.inBuyingUnit, false),
          costPerUnit: body.costPerUnit,
          receivedAt: body.receivedAt,
          expiresAt: body.expiresAt,
          cashAndBankAccountId: body.cashAndBankAccountId,
          supplierId: body.supplierId,
          now: new Date(),
        },
        { buyingUnitSize: item.buyingUnitId ? item.buyingUnitSize : null },
      );

      const { batch, quantityOnHand, cashAndBankTransactionId } = await stockIn(tx, {
        ...supplyRef(companyId, itemId),
        plan,
        description: `Stock In: ${item.name}${reference ? ` (${reference})` : ""}`,
        reference,
        notes,
        recordedById: userId,
      });

      const receipt = await tx.inventoryStockReceipt.create({
        data: {
          itemId,
          companyId,
          quantityReceived: batch.quantityReceived,
          balanceAfter: quantityOnHand,
          notes,
          reference,
          receivedAt: plan.receivedAt,
          recordedById: userId,
          stockBatchId: batch.id,
        },
        include: {
          recordedBy: { select: { id: true, name: true, email: true } },
        },
      });
      const updatedItem = await tx.inventoryItem.findUniqueOrThrow({
        where: { id: itemId },
        include: itemInclude,
      });

      return { updatedItem, receipt, batch, cashAndBankTransactionId };
    });

    return res.status(201).json({
      success: true,
      data: {
        receipt: result.receipt,
        batch: result.batch,
        cashAndBankTransactionId: result.cashAndBankTransactionId,
        item: {
          ...result.updatedItem,
          isLowStock:
            result.updatedItem.quantityOnHand <=
            result.updatedItem.minimumStockLevel,
        },
      },
      message: "Stock received successfully",
    });
  } catch (error: any) {
    if (error?.message === "ITEM_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        error: "Inventory item not found",
      });
    }
    const message = stockRuleMessage(error) ?? cashAndBankRuleMessage(error);
    if (message) return res.status(400).json({ success: false, error: message });
    logger.error("Error recording inventory stock-in:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to receive stock",
    });
  }
};

// ===================== STOCK BATCHES =====================

/** GET /items/:itemId/batches — the Supply's Stock Batches (oldest first) and stock value. */
export const getInventoryItemBatches = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { itemId } = req.params;
    const exists = await prisma.inventoryItem.findFirst({
      where: { id: itemId, companyId, isDeleted: false },
      select: { id: true },
    });
    if (!exists) {
      return res.status(404).json({ success: false, error: "Inventory item not found" });
    }
    await openLegacySupplyIfNeeded(companyId, itemId);
    const data = await getStockSummary(prisma, supplyRef(companyId, itemId));
    return res.status(200).json({ success: true, data });
  } catch (error) {
    logger.error("Error fetching stock batches:", error);
    return res.status(500).json({ success: false, error: "Failed to fetch Stock Batches" });
  }
};

/**
 * PATCH /items/:itemId/batches/:batchId/cost { costPerUnit } — set the cost of
 * an opening batch flagged "cost missing" (once).
 */
export const setInventoryBatchCost = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { itemId, batchId } = req.params;
    const batch = await withStockTransaction((tx) =>
      setMissingBatchCost(tx, {
        ...supplyRef(companyId, itemId),
        batchId,
        costPerUnit: req.body?.costPerUnit,
      }),
    );
    return res.status(200).json({
      success: true,
      data: batch,
      message: "Stock Batch cost set",
    });
  } catch (error) {
    const message = stockRuleMessage(error);
    if (message) return res.status(400).json({ success: false, error: message });
    logger.error("Error setting stock batch cost:", error);
    return res.status(500).json({ success: false, error: "Failed to set the batch cost" });
  }
};
