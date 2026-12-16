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
import { getStockHistory } from "@/services/stock/stock-history.service";
import { stockStatusesFor } from "@/services/stock/stock-status.service";
import { CATEGORY_NAME_MAX, CATEGORY_NAME_TOO_LONG } from "@/services/stock/category-name";
import {
  ensureStockSetup,
  resolveItemUnits,
} from "@/services/stock/units-of-measure.service";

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

const productInclude = {
  category: { select: { id: true, name: true } },
  baseUnit: { select: { id: true, name: true } },
  buyingUnit: { select: { id: true, name: true } },
} as const;

// ===================== SALE PRODUCT CATEGORY =====================

export const getSaleProductCategories = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { search, includeInactive } = req.query;
    const where: Prisma.SaleProductCategoryWhereInput = { companyId };
    if (!parseBool(includeInactive, false)) {
      where.isDeleted = false;
      where.isActive = true;
    }
    if (search) {
      where.name = { contains: String(search), mode: "insensitive" };
    }

    const categories = await prisma.saleProductCategory.findMany({
      where,
      orderBy: { name: "asc" },
      include: { _count: { select: { products: true } } },
    });

    const data = categories.map(({ _count, ...c }) => ({
      ...c,
      productCount: _count.products,
    }));

    return res.status(200).json({ success: true, data });
  } catch (error) {
    logger.error("Error fetching sale product categories:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch product categories",
    });
  }
};

export const createSaleProductCategory = async (req: Request, res: Response) => {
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

    const category = await prisma.saleProductCategory.create({
      data: {
        name: name.trim(),
        description: description?.trim() || null,
        companyId,
      },
    });

    return res.status(201).json({
      success: true,
      data: category,
      message: "Product category created successfully",
    });
  } catch (error: any) {
    if (error?.code === "P2002") {
      return res.status(400).json({
        success: false,
        error: "A category with this name already exists",
      });
    }
    logger.error("Error creating sale product category:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to create product category",
    });
  }
};

export const updateSaleProductCategory = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { categoryId } = req.params;
    const { name, description, isActive } = req.body;

    const existing = await prisma.saleProductCategory.findFirst({
      where: { id: categoryId, companyId, isDeleted: false },
    });
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: "Product category not found",
      });
    }

    const data: Prisma.SaleProductCategoryUpdateInput = {};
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

    const category = await prisma.saleProductCategory.update({
      where: { id: categoryId },
      data,
    });

    return res.status(200).json({
      success: true,
      data: category,
      message: "Product category updated successfully",
    });
  } catch (error: any) {
    if (error?.code === "P2002") {
      return res.status(400).json({
        success: false,
        error: "A category with this name already exists",
      });
    }
    logger.error("Error updating sale product category:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update product category",
    });
  }
};

export const deleteSaleProductCategory = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { categoryId } = req.params;
    const existing = await prisma.saleProductCategory.findFirst({
      where: { id: categoryId, companyId, isDeleted: false },
    });
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: "Product category not found",
      });
    }

    const productCount = await prisma.saleProduct.count({
      where: { categoryId, isDeleted: false },
    });
    if (productCount > 0) {
      return res.status(400).json({
        success: false,
        error:
          "Cannot delete category that has products. Reassign or remove products first.",
      });
    }

    await prisma.saleProductCategory.update({
      where: { id: categoryId },
      data: { isDeleted: true, isActive: false },
    });

    return res.status(200).json({
      success: true,
      message: "Product category deleted successfully",
    });
  } catch (error) {
    logger.error("Error deleting sale product category:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to delete product category",
    });
  }
};


// ===================== SALE PRODUCT =====================

const productRef = (companyId: string, itemId: string): StockItemRef => ({
  companyId,
  kind: "SHOP_PRODUCT",
  itemId,
});

const parseDate = (value: unknown): string | undefined =>
  value && !Number.isNaN(Date.parse(String(value))) ? String(value) : undefined;

/**
 * A Shop Product from before Stock Batches: open its stock as one batch (at its
 * stored unit cost, or cost missing) on first view.
 */
async function openLegacyProductIfNeeded(companyId: string, productId: string): Promise<void> {
  const product = await prisma.saleProduct.findFirst({
    where: { id: productId, companyId, isDeleted: false },
    select: { stockOpenedAt: true },
  });
  if (product && !product.stockOpenedAt) {
    await withStockTransaction((tx) => ensureStockOpened(tx, productRef(companyId, productId)));
  }
}

export const getSaleProducts = async (req: Request, res: Response) => {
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

    const where: Prisma.SaleProductWhereInput = {
      companyId,
      isDeleted: false,
    };

    if (search) {
      const term = String(search);
      where.OR = [{ name: { contains: term, mode: "insensitive" } }];
    }
    if (categoryId) where.categoryId = String(categoryId);

    const skipN = parseInt(String(skip), 10) || 0;
    const takeN = Math.min(parseInt(String(take), 10) || 20, 500);

    const sortField = String(sortBy);
    const allowedSort = [
      "name",
      "quantityOnHand",
      "sellingPrice",
      "createdAt",
      "updatedAt",
    ] as const;
    const orderField = allowedSort.includes(sortField as (typeof allowedSort)[number])
      ? sortField
      : "name";
    const orderDir = String(sortOrder).toLowerCase() === "desc" ? "desc" : "asc";

    let products = await prisma.saleProduct.findMany({
      where,
      include: productInclude,
      orderBy: { [orderField]: orderDir },
    });

    if (parseBool(lowStock, false)) {
      products = products.filter(
        (p) => p.quantityOnHand <= p.minimumStockLevel,
      );
    }

    // Summary counts cover everything the search/category filters match;
    // the status filter then narrows the rows.
    const statuses = await stockStatusesFor(prisma, companyId, "SHOP_PRODUCT", products);
    const summary = summarizeStockStatuses(products.map((p) => statuses.get(p.id)!));
    const statusFilter = parseStockStatusFilter(status);
    if (statusFilter) {
      products = products.filter((p) => matchesStockStatusFilter(statuses.get(p.id)!, statusFilter));
    }

    const total = products.length;
    const paged = products.slice(skipN, skipN + takeN);

    const data = paged.map((product) => ({
      ...product,
      isLowStock: product.quantityOnHand <= product.minimumStockLevel,
      stockStatus: statuses.get(product.id)!,
    }));

    return res.status(200).json({
      success: true,
      data: {
        products: data,
        total,
        pages: Math.ceil(total / takeN) || 1,
        summary,
      },
    });
  } catch (error) {
    logger.error("Error fetching sale products:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch products",
    });
  }
};

export const getSaleProductById = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { productId } = req.params;
    await ensureStockSetup(companyId);
    await openLegacyProductIfNeeded(companyId, productId);
    const product = await prisma.saleProduct.findFirst({
      where: { id: productId, companyId, isDeleted: false },
      include: {
        ...productInclude,
        stockReceipts: {
          orderBy: { receivedAt: "desc" },
          take: 50,
          include: {
            recordedBy: { select: { id: true, name: true, email: true } },
          },
        },
        _count: { select: { stockReceipts: true, posSaleLineItems: true } },
      },
    });

    if (!product) {
      return res.status(404).json({
        success: false,
        error: "Product not found",
      });
    }

    const { _count, ...rest } = product;
    const ref = productRef(companyId, productId);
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
        stockReceiptCount: _count.stockReceipts,
        saleLineCount: _count.posSaleLineItems,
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
    logger.error("Error fetching sale product:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch product",
    });
  }
};

/**
 * POST /products — a new Shop Product with its Opening Stock:
 * { name, categoryId, sellingPrice, baseUnitId, buyingUnitId?, buyingUnitSize?,
 *   openingStock, openingCostPerUnit, openingDate, minimumStockLevel?, notes? }.
 * Older clients' `quantityOnHand` / `unitCost` are read as the opening stock
 * and cost (dated today).
 */
export const createSaleProduct = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const {
      name,
      categoryId,
      quantityOnHand,
      openingStock,
      openingCostPerUnit,
      openingDate,
      baseUnitId,
      buyingUnitId,
      buyingUnitSize,
      unitCost,
      sellingPrice,
      minimumStockLevel,
      notes,
    } = req.body;

    if (!name?.trim()) {
      return res.status(400).json({
        success: false,
        error: "Product name is required",
      });
    }
    if (!categoryId) {
      return res.status(400).json({
        success: false,
        error: "Category is required",
      });
    }
    const category = await prisma.saleProductCategory.findFirst({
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

    const price = parseNum(sellingPrice, NaN);
    if (Number.isNaN(price) || price < 0) {
      return res.status(400).json({
        success: false,
        error: "Valid selling price is required",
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
      openingStock: openingStock ?? quantityOnHand ?? 0,
      openingCostPerUnit: openingCostPerUnit ?? unitCost,
      openingDate: parseDate(openingDate) ?? new Date().toISOString(),
      now: new Date(),
    });
    const userId = (req as any).user?.id ?? null;

    const product = await withStockTransaction(async (tx) => {
      const created = await tx.saleProduct.create({
        data: {
          name: name.trim(),
          categoryId: String(categoryId),
          quantityOnHand: 0,
          unitOfMeasure: units.baseUnitName,
          baseUnitId: units.baseUnitId,
          buyingUnitId: units.buyingUnitId,
          buyingUnitSize: units.buyingUnitSize,
          sellingPrice: price,
          minimumStockLevel: minStock,
          notes: notes?.trim() || null,
          companyId,
        },
      });
      await openStock(tx, {
        ...productRef(companyId, created.id),
        plan: opening,
        recordedById: userId,
      });
      return tx.saleProduct.findUniqueOrThrow({
        where: { id: created.id },
        include: productInclude,
      });
    });

    return res.status(201).json({
      success: true,
      data: {
        ...product,
        isLowStock: product.quantityOnHand <= product.minimumStockLevel,
      },
      message: "Product created successfully",
    });
  } catch (error) {
    const message = stockRuleMessage(error);
    if (message) return res.status(400).json({ success: false, error: message });
    logger.error("Error creating sale product:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to create product",
    });
  }
};

export const updateSaleProduct = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { productId } = req.params;
    const existing = await prisma.saleProduct.findFirst({
      where: { id: productId, companyId, isDeleted: false },
    });
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: "Product not found",
      });
    }

    const {
      name,
      categoryId,
      quantityOnHand,
      baseUnitId,
      buyingUnitId,
      buyingUnitSize,
      sellingPrice,
      minimumStockLevel,
      notes,
      isActive,
    } = req.body;

    if (quantityOnHand !== undefined && Number(quantityOnHand) !== existing.quantityOnHand) {
      return res.status(400).json({
        success: false,
        error:
          "Quantity on hand cannot be edited. It changes only through Stock In, a sale, or a Stock Adjustment.",
      });
    }
    // `unitCost` is legacy: cost now lives on each Stock Batch, so it is ignored here.

    const data: Prisma.SaleProductUpdateInput = {};

    if (name !== undefined) {
      if (!String(name).trim()) {
        return res.status(400).json({
          success: false,
          error: "Product name cannot be empty",
        });
      }
      data.name = String(name).trim();
    }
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
        (await hasStockMovements(prisma, productRef(companyId, productId)))
      ) {
        return res.status(400).json({
          success: false,
          error:
            "The base unit cannot be changed once stock has come in or been sold, because existing quantities are counted in it.",
        });
      }
      data.unitOfMeasure = units.baseUnitName;
      data.baseUnit = { connect: { id: units.baseUnitId } };
      data.buyingUnit = units.buyingUnitId
        ? { connect: { id: units.buyingUnitId } }
        : { disconnect: true };
      data.buyingUnitSize = units.buyingUnitSize;
    }
    if (categoryId !== undefined) {
      const category = await prisma.saleProductCategory.findFirst({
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
    if (sellingPrice !== undefined) {
      const price = parseNum(sellingPrice, NaN);
      if (Number.isNaN(price) || price < 0) {
        return res.status(400).json({
          success: false,
          error: "Valid selling price is required",
        });
      }
      data.sellingPrice = price;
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
    if (notes !== undefined) data.notes = notes?.trim() || null;
    if (isActive !== undefined) data.isActive = parseBool(isActive, true);

    const product = await prisma.saleProduct.update({
      where: { id: productId },
      data,
      include: productInclude,
    });

    return res.status(200).json({
      success: true,
      data: {
        ...product,
        isLowStock: product.quantityOnHand <= product.minimumStockLevel,
      },
      message: "Product updated successfully",
    });
  } catch (error) {
    const message = stockRuleMessage(error);
    if (message) return res.status(400).json({ success: false, error: message });
    logger.error("Error updating sale product:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update product",
    });
  }
};

export const deleteSaleProduct = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { productId } = req.params;
    const existing = await prisma.saleProduct.findFirst({
      where: { id: productId, companyId, isDeleted: false },
    });
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: "Product not found",
      });
    }

    await prisma.saleProduct.update({
      where: { id: productId },
      data: { isDeleted: true, isActive: false },
    });

    return res.status(200).json({
      success: true,
      message: "Product deleted successfully",
    });
  } catch (error) {
    logger.error("Error deleting sale product:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to delete product",
    });
  }
};

/**
 * POST /products/:productId/stock-in — Stock In for a Shop Product, paid now:
 * { quantity, inBuyingUnit?, costPerUnit (per unit entered), receivedAt?,
 *   expiresAt?, cashAndBankAccountId, supplierId?, reference?, notes? }.
 * The Stock Batch, the Cash & Bank payment and the stock receipt row are saved
 * in one transaction. `quantityReceived` is accepted for `quantity`.
 */
export const recordSaleProductStockIn = async (req: Request, res: Response) => {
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

    const { productId } = req.params;
    const body = req.body ?? {};
    const reference = typeof body.reference === "string" ? body.reference.trim() || null : null;
    const notes = typeof body.notes === "string" ? body.notes.trim() || null : null;

    const result = await withStockTransaction(async (tx) => {
      const product = await tx.saleProduct.findFirst({
        where: { id: productId, companyId, isDeleted: false, isActive: true },
        select: { id: true, name: true, buyingUnitSize: true, buyingUnitId: true },
      });
      if (!product) {
        throw new Error("PRODUCT_NOT_FOUND");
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
        { buyingUnitSize: product.buyingUnitId ? product.buyingUnitSize : null },
      );

      const { batch, quantityOnHand, cashAndBankTransactionId } = await stockIn(tx, {
        ...productRef(companyId, productId),
        plan,
        description: `Stock In: ${product.name}${reference ? ` (${reference})` : ""}`,
        reference,
        notes,
        recordedById: userId,
      });

      const receipt = await tx.saleProductStockReceipt.create({
        data: {
          productId,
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
      const updatedProduct = await tx.saleProduct.findUniqueOrThrow({
        where: { id: productId },
        include: productInclude,
      });

      return { updatedProduct, receipt, batch, cashAndBankTransactionId };
    });

    return res.status(201).json({
      success: true,
      data: {
        receipt: result.receipt,
        batch: result.batch,
        cashAndBankTransactionId: result.cashAndBankTransactionId,
        product: {
          ...result.updatedProduct,
          isLowStock:
            result.updatedProduct.quantityOnHand <=
            result.updatedProduct.minimumStockLevel,
        },
      },
      message: "Stock received successfully",
    });
  } catch (error: any) {
    if (error?.message === "PRODUCT_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        error: "Product not found",
      });
    }
    const message = stockRuleMessage(error) ?? cashAndBankRuleMessage(error);
    if (message) return res.status(400).json({ success: false, error: message });
    logger.error("Error recording product stock-in:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to receive stock",
    });
  }
};

// ===================== STOCK BATCHES =====================

async function productExists(companyId: string, productId: string): Promise<boolean> {
  const product = await prisma.saleProduct.findFirst({
    where: { id: productId, companyId, isDeleted: false },
    select: { id: true },
  });
  return !!product;
}

/** GET /products/:productId/batches — the Shop Product's Stock Batches (oldest first) and stock value. */
export const getSaleProductBatches = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const { productId } = req.params;
    if (!(await productExists(companyId, productId))) {
      return res.status(404).json({ success: false, error: "Product not found" });
    }
    await openLegacyProductIfNeeded(companyId, productId);
    const data = await getStockSummary(prisma, productRef(companyId, productId));
    return res.status(200).json({ success: true, data });
  } catch (error) {
    logger.error("Error fetching product stock batches:", error);
    return res.status(500).json({ success: false, error: "Failed to fetch Stock Batches" });
  }
};

/**
 * PATCH /products/:productId/batches/:batchId/cost { costPerUnit } — set the
 * cost of an opening batch flagged "cost missing" (once). Sale lines already
 * drawn from it are re-costed.
 */
export const setSaleProductBatchCost = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const { productId, batchId } = req.params;
    const batch = await withStockTransaction((tx) =>
      setMissingBatchCost(tx, {
        ...productRef(companyId, productId),
        batchId,
        costPerUnit: req.body?.costPerUnit,
      }),
    );
    return res.status(200).json({ success: true, data: batch, message: "Stock Batch cost set" });
  } catch (error) {
    const message = stockRuleMessage(error);
    if (message) return res.status(400).json({ success: false, error: message });
    logger.error("Error setting product batch cost:", error);
    return res.status(500).json({ success: false, error: "Failed to set the batch cost" });
  }
};

/**
 * POST /products/:productId/adjustments — a Stock Adjustment of one batch
 * (Building Managers and admins; the route checks the role). Same body as a
 * Supply's: { batchId, kind, quantity?, newCostPerUnit?, reason, note?, adjustedAt? }.
 */
export const recordSaleProductAdjustment = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const userId = (req as any).user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, error: "Authentication required" });
    }
    const { productId } = req.params;
    const body = req.body ?? {};
    const batchId =
      typeof body.batchId === "string" && body.batchId.trim() ? body.batchId.trim() : null;
    if (!batchId) {
      return res.status(400).json({ success: false, error: "Choose the Stock Batch to adjust" });
    }
    if (!(await productExists(companyId, productId))) {
      return res.status(404).json({ success: false, error: "Product not found" });
    }
    const result = await withStockTransaction((tx) =>
      adjustStock(tx, {
        ...productRef(companyId, productId),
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
    return res.status(201).json({ success: true, data: result, message: "Stock Adjustment recorded" });
  } catch (error) {
    const message = stockRuleMessage(error);
    if (message) return res.status(400).json({ success: false, error: message });
    logger.error("Error recording product stock adjustment:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to record the Stock Adjustment" });
  }
};

/** GET /products/:productId/history — Stock In, sale and adjustment rows, newest first, with who. */
export const getSaleProductHistory = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const { productId } = req.params;
    if (!(await productExists(companyId, productId))) {
      return res.status(404).json({ success: false, error: "Product not found" });
    }
    await openLegacyProductIfNeeded(companyId, productId);
    const rows = await getStockHistory(prisma, productRef(companyId, productId));
    return res.status(200).json({ success: true, data: { rows } });
  } catch (error) {
    logger.error("Error fetching product stock history:", error);
    return res.status(500).json({ success: false, error: "Failed to fetch history" });
  }
};
