import { Request, Response } from "express";
import type { Prisma } from "@prisma/client";
import { LeaseStatus, PosSalePaymentStatus, PosSaleStatus } from "@prisma/client";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { cashAndBankRuleMessage } from "@/services/financial/cash-and-bank-rules";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { stockRuleMessage } from "@/services/stock/stock-rules";
import { withStockTransaction } from "@/services/stock/stock.service";
import {
  getShopAccountBalance,
  listShopAccounts,
  NOT_VOIDED_SALE,
  recordShopAccountPayment,
  voidShopSale,
} from "@/services/shop/shop-account.service";
import { canGiveShopDiscount, canVoidShopSale } from "@/services/shop/shop-permissions";
import { ensureSaleCounter } from "@/services/shop/sale-number.service";
import { recordShopSale } from "@/services/shop/shop-sale.service";
import { shopSaleRuleMessage } from "@/services/shop/shop-sale-rules";

const roundCurrency = (n: number) => Math.round(n * 100) / 100;

const saleInclude = {
  tenant: {
    select: {
      id: true,
      displayName: true,
      contactEmail: true,
      contactPhone: true,
    },
  },
  unit: {
    select: {
      id: true,
      unitNumber: true,
      building: { select: { id: true, name: true } },
    },
  },
  cashier: { select: { id: true, name: true, email: true } },
  paidIntoAccount: { select: { id: true, name: true } },
  paymentMethod: { select: { id: true, name: true } },
  voidedBy: { select: { id: true, name: true } },
  lineItems: {
    orderBy: { createdAt: "asc" as const },
    // Cost is for the books and product pages only: never on the Sale screen or the Receipt.
    omit: { totalCost: true, costMissing: true },
    include: {
      product: {
        select: {
          id: true,
          name: true,
          category: { select: { id: true, name: true } },
        },
      },
    },
  },
} satisfies Prisma.PosSaleInclude;

const paymentInclude = {
  recordedBy: { select: { id: true, name: true, email: true } },
  paidIntoAccount: { select: { id: true, name: true } },
  paymentMethod: { select: { id: true, name: true } },
  unit: {
    select: {
      id: true,
      unitNumber: true,
      building: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.PosTenantPaymentInclude;

const shopErrorMessage = (error: unknown) =>
  shopSaleRuleMessage(error) ?? stockRuleMessage(error) ?? cashAndBankRuleMessage(error);

/**
 * SECURITY #150 item 3 (7 Dec 2026): a manager's Shop reads are scoped to his Buildings. Shop code may not
 * import pm (darify-platform's architecture gate), so - as stock does (InventoryController) - it reads the
 * scope `requireManagerScope` left on the request and answers the manager-scope refusal in the words of
 * `denyIfManagerBuildingDenied` (LeaseController's "Building not in your assignments"). null for an
 * administrator (no manager scope): nothing is narrowed.
 */
const managerBuildingIdsOf = (req: Request): string[] | null => req.managerScope?.buildingIds ?? null;
/** True for an administrator, and for a manager when the Building is one of his. */
const isInManagerBuildings = (req: Request, buildingId: string | null | undefined): boolean => {
  const ids = managerBuildingIdsOf(req);
  return !ids || (!!buildingId && ids.includes(buildingId));
};
const BUILDING_REFUSAL = { success: false, error: "Building not in your assignments", code: "BUILDING_ACCESS_DENIED" } as const;

/** GET /pos/catalog — categories with sellable items */
export const getPosCatalog = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { categoryId, search } = req.query;

    const productWhere: Prisma.SaleProductWhereInput = {
      companyId,
      isDeleted: false,
      isActive: true,
      quantityOnHand: { gt: 0 },
    };
    if (categoryId) productWhere.categoryId = String(categoryId);
    if (search) {
      productWhere.OR = [
        { name: { contains: String(search), mode: "insensitive" } },
      ];
    }

    const categories = await prisma.saleProductCategory.findMany({
      where: { companyId, isDeleted: false, isActive: true },
      orderBy: { name: "asc" },
      include: {
        products: {
          where: productWhere,
          orderBy: { name: "asc" },
          select: {
            id: true,
            name: true,
            quantityOnHand: true,
            unitOfMeasure: true,
            sellingPrice: true,
            categoryId: true,
          },
        },
      },
    });

    const data = categories
      .map((c) => ({
        id: c.id,
        name: c.name,
        // No cost here: the till never shows it.
        items: c.products.map((product) => ({
          ...product,
          unitPrice: Math.max(0, product.sellingPrice),
        })),
      }))
      .filter((c) => c.items.length > 0 || categoryId);

    return res.status(200).json({ success: true, data });
  } catch (error) {
    logger.error("Error fetching POS catalog:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch POS catalog",
    });
  }
};

/** GET /pos/tenant-units/:tenantId — active lease units for tenant */
export const getTenantUnitsForPos = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { tenantId } = req.params;

    const tenant = await prisma.tenant.findFirst({
      where: { id: tenantId, companyId, isDeleted: false },
    });
    if (!tenant) {
      return res.status(404).json({
        success: false,
        error: "Tenant not found",
      });
    }

    const managerBuildingIds = managerBuildingIdsOf(req);
    const leaseTenants = await prisma.leaseTenant.findMany({
      where: {
        tenantId,
        isDeleted: false,
        lease: {
          companyId,
          isDeleted: false,
          status: LeaseStatus.ACTIVE,
          // A manager is given only the Units of his Buildings.
          ...(managerBuildingIds && { unit: { buildingId: { in: managerBuildingIds } } }),
        },
      },
      include: {
        lease: {
          include: {
            unit: {
              select: {
                id: true,
                unitNumber: true,
                building: { select: { id: true, name: true } },
              },
            },
          },
        },
      },
    });

    const units = leaseTenants.map((lt) => ({
      leaseId: lt.leaseId,
      unit: lt.lease.unit,
    }));

    return res.status(200).json({ success: true, data: units });
  } catch (error) {
    logger.error("Error fetching tenant units for POS:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch tenant units",
    });
  }
};

/**
 * POST /pos/sales — a Shop sale:
 * { tenantId, unitId, paymentStatus: PAID | PARTIAL_PAID | CUSTOMER_ACCOUNT,
 *   amountPaid? (part paid), paidIntoAccountId + paymentMethodId (paid / part
 *   paid), lineItems: [{ productId, quantity }], notes?, soldAt? }.
 * Stock (oldest batch first, cost recorded per line), the Cash & Bank posting
 * and the sale land in one transaction; see services/shop/shop-sale.service.ts.
 */
export const createPosSale = async (req: Request, res: Response) => {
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

    const {
      tenantId,
      unitId,
      paymentStatus,
      amountPaid,
      paidIntoAccountId,
      paymentMethodId,
      notes,
      lineItems,
      soldAt,
      discount,
    } = req.body ?? {};

    if (!tenantId || !unitId) {
      return res.status(400).json({
        success: false,
        error: "Tenant and unit are required",
      });
    }

    const tenant = await prisma.tenant.findFirst({
      where: { id: String(tenantId), companyId, isDeleted: false },
    });
    if (!tenant) {
      return res.status(400).json({
        success: false,
        error: "Invalid tenant",
      });
    }

    const unit = await prisma.unit.findFirst({
      where: { id: String(unitId), companyId, isDeleted: false },
    });
    if (!unit) {
      return res.status(400).json({
        success: false,
        error: "Invalid unit",
      });
    }
    // A manager sells only at a Unit of his Buildings.
    if (!isInManagerBuildings(req, unit.buildingId)) return res.status(403).json(BUILDING_REFUSAL);

    const leaseBinding = await prisma.leaseTenant.findFirst({
      where: {
        tenantId: String(tenantId),
        isDeleted: false,
        lease: {
          unitId: String(unitId),
          companyId,
          isDeleted: false,
          status: LeaseStatus.ACTIVE,
        },
      },
    });
    if (!leaseBinding) {
      return res.status(400).json({
        success: false,
        error: "Selected unit is not an active lease for this tenant",
      });
    }

    const now = new Date();
    let soldAtDate = now;
    if (soldAt && !Number.isNaN(Date.parse(String(soldAt)))) {
      soldAtDate = new Date(String(soldAt));
      if (soldAtDate.getTime() > now.getTime() + 5 * 60 * 1000) {
        return res.status(400).json({ success: false, error: "Sale date cannot be in the future" });
      }
    }

    await ensureSaleCounter(prisma, companyId);
    const result = await withStockTransaction((tx) =>
      recordShopSale(tx, {
        companyId,
        tenantId: String(tenantId),
        unitId: String(unitId),
        cashierId: userId,
        soldAt: soldAtDate,
        notes: typeof notes === "string" ? notes.trim() || null : null,
        sale: { lines: lineItems, paymentStatus, amountPaid, paidIntoAccountId, paymentMethodId, discount },
        canDiscount: canGiveShopDiscount((req as any).user?.role),
      }),
    );

    const sale = await prisma.posSale.findUniqueOrThrow({
      where: { id: result.sale.id },
      include: saleInclude,
    });

    return res.status(201).json({
      success: true,
      data: sale,
      message: "Sale completed successfully",
    });
  } catch (error) {
    const message = shopErrorMessage(error);
    if (message) return res.status(400).json({ success: false, error: message });
    logger.error("Error creating POS sale:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to complete sale",
    });
  }
};

/** GET /pos/sales — list sales with filters */
export const listPosSales = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const {
      search,
      tenantId,
      unitId,
      paymentStatus,
      status,
      categoryId,
      dateFrom,
      dateTo,
      sortBy = "soldAt",
      sortOrder = "desc",
      skip = "0",
      take = "50",
    } = req.query;

    const where: Prisma.PosSaleWhereInput = { companyId, isDeleted: false };
    // Voided sales stay listed (marked Voided); ?status=VOIDED or COMPLETED narrows it.
    const and: Prisma.PosSaleWhereInput[] = [];
    if (status === PosSaleStatus.VOIDED) where.status = PosSaleStatus.VOIDED;
    else if (status === PosSaleStatus.COMPLETED) and.push(NOT_VOIDED_SALE);

    if (tenantId) where.tenantId = String(tenantId);
    if (unitId) where.unitId = String(unitId);
    if (
      paymentStatus &&
      Object.values(PosSalePaymentStatus).includes(
        String(paymentStatus) as PosSalePaymentStatus,
      )
    ) {
      where.paymentStatus = String(paymentStatus) as PosSalePaymentStatus;
    }

    if (dateFrom || dateTo) {
      where.soldAt = {};
      if (dateFrom && !Number.isNaN(Date.parse(String(dateFrom)))) {
        where.soldAt.gte = new Date(String(dateFrom));
      }
      if (dateTo && !Number.isNaN(Date.parse(String(dateTo)))) {
        const end = new Date(String(dateTo));
        end.setHours(23, 59, 59, 999);
        where.soldAt.lte = end;
      }
    }

    if (categoryId) {
      where.lineItems = {
        some: {
          product: { categoryId: String(categoryId) },
        },
      };
    }

    if (search) {
      const q = String(search);
      where.OR = [
        { saleNumber: { contains: q, mode: "insensitive" } },
        { tenant: { displayName: { contains: q, mode: "insensitive" } } },
        { tenant: { contactEmail: { contains: q, mode: "insensitive" } } },
        { unit: { unitNumber: { contains: q, mode: "insensitive" } } },
        { lineItems: { some: { itemName: { contains: q, mode: "insensitive" } } } },
      ];
    }

    // SECURITY #150 item 3: a manager lists only the sales made at a Unit in his Buildings.
    const managerBuildingIds = managerBuildingIdsOf(req);
    if (managerBuildingIds) and.push({ unit: { buildingId: { in: managerBuildingIds } } });

    if (and.length) where.AND = and;

    const skipNum = Math.max(0, parseInt(String(skip), 10) || 0);
    const takeNum = Math.min(200, Math.max(1, parseInt(String(take), 10) || 50));

    const orderField =
      sortBy === "grandTotal" || sortBy === "amountPaid" || sortBy === "amountOwed"
        ? sortBy
        : "soldAt";
    const orderDir = sortOrder === "asc" ? "asc" : "desc";

    const [sales, total] = await Promise.all([
      prisma.posSale.findMany({
        where,
        skip: skipNum,
        take: takeNum,
        orderBy: { [orderField]: orderDir },
        include: saleInclude,
      }),
      prisma.posSale.count({ where }),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        sales,
        total,
        pages: Math.ceil(total / takeNum),
      },
    });
  } catch (error) {
    logger.error("Error listing POS sales:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch sales",
    });
  }
};

/** GET /pos/sales/:saleId */
export const getPosSaleById = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { saleId } = req.params;
    const sale = await prisma.posSale.findFirst({
      where: { id: saleId, companyId, isDeleted: false },
      include: saleInclude,
    });

    if (!sale) {
      return res.status(404).json({
        success: false,
        error: "Sale not found",
      });
    }
    // SECURITY #150 item 3: a sale made at a Unit outside the manager's Buildings is refused (after the
    // existence check, as LeaseController.getLease refuses a lease).
    const managerBuildingIds = managerBuildingIdsOf(req);
    if (managerBuildingIds && !managerBuildingIds.includes(sale.unit?.building?.id ?? "")) {
      return res.status(403).json(BUILDING_REFUSAL);
    }

    return res.status(200).json({ success: true, data: sale });
  } catch (error) {
    logger.error("Error fetching POS sale:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch sale",
    });
  }
};

/** GET /pos/ledger — every Tenant with Shop sales and their Shop Account balance (3 queries). */
export const listPosLedgers = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    // SECURITY #150 item 3: a manager sees only the Shop Accounts of the Tenants he may see, worked out by
    // requireManagerVisibleTenantIds on the manager mount. Without them a manager is never answered the
    // whole Company: the request fails as a fault does here.
    let onlyTenantIds: string[] | undefined;
    if (req.managerScope) {
      if (!req.managerVisibleTenantIds) throw new Error("listPosLedgers: manager request without managerVisibleTenantIds");
      onlyTenantIds = req.managerVisibleTenantIds;
    }

    const { search, hasBalance } = req.query;
    const rows = await listShopAccounts(prisma, companyId, {
      search: search ? String(search) : null,
      hasBalance: hasBalance === "true",
      onlyTenantIds,
    });
    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    logger.error("Error listing POS ledgers:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch tenant ledgers",
    });
  }
};

/**
 * GET /pos/ledger/:tenantId — full ledger for tenant. A Tenant has one Shop Account, and every manager who may see the
 * Tenant is given the whole of it, whichever Building it was bought in (the owner, 24 December 2026).
 */
export const getPosTenantLedger = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { tenantId } = req.params;

    const tenant = await prisma.tenant.findFirst({
      where: { id: tenantId, companyId, isDeleted: false },
      select: {
        id: true,
        displayName: true,
        contactEmail: true,
        contactPhone: true,
      },
    });

    if (!tenant) {
      return res.status(404).json({
        success: false,
        error: "Tenant not found",
      });
    }

    const [sales, payments, outstandingBalance] = await Promise.all([
      prisma.posSale.findMany({
        where: { companyId, tenantId, isDeleted: false },
        orderBy: { soldAt: "desc" },
        include: saleInclude,
      }),
      prisma.posTenantPayment.findMany({
        where: { companyId, tenantId, isDeleted: false },
        orderBy: { paidAt: "desc" },
        include: paymentInclude,
      }),
      getShopAccountBalance(prisma, companyId, tenantId).then((b) => Math.max(0, b)),
    ]);

    // Voided sales are listed (marked Voided) but their owed amount no longer counts.
    const totalOwedOnSales = roundCurrency(
      sales
        .filter((sale) => sale.status !== PosSaleStatus.VOIDED)
        .reduce((s, sale) => s + sale.amountOwed, 0),
    );
    const totalPayments = roundCurrency(
      payments.reduce((s, p) => s + p.amount, 0),
    );

    return res.status(200).json({
      success: true,
      data: {
        tenant,
        outstandingBalance,
        summary: {
          totalSales: sales.length,
          totalOwedOnSales,
          totalPayments,
        },
        sales,
        payments,
      },
    });
  } catch (error) {
    logger.error("Error fetching tenant POS ledger:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch tenant ledger",
    });
  }
};

/**
 * POST /pos/ledger/:tenantId/payments — a Shop Account payment: { amount,
 * paidIntoAccountId, paymentMethodId, unitId?, notes?, paidAt? }. Checked
 * against the balance, posted to the Cash & Bank Account and saved in one
 * transaction; see services/shop/shop-account.service.ts.
 */
export const recordPosTenantPayment = async (req: Request, res: Response) => {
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

    const { tenantId } = req.params;
    const { amount, unitId, notes, paidAt, paidIntoAccountId, paymentMethodId } = req.body ?? {};

    const tenant = await prisma.tenant.findFirst({
      where: { id: tenantId, companyId, isDeleted: false },
      select: { id: true },
    });
    if (!tenant) {
      return res.status(404).json({
        success: false,
        error: "Tenant not found",
      });
    }

    if (unitId) {
      const unit = await prisma.unit.findFirst({
        where: { id: String(unitId), companyId, isDeleted: false },
        select: { id: true, buildingId: true },
      });
      if (!unit) {
        return res.status(400).json({
          success: false,
          error: "Invalid unit",
        });
      }
      // A manager names only a Unit of his Buildings.
      if (!isInManagerBuildings(req, unit.buildingId)) return res.status(403).json(BUILDING_REFUSAL);
    }

    const { payment } = await withCashAndBankTransaction((tx) =>
      recordShopAccountPayment(tx, {
        companyId,
        tenantId,
        unitId: unitId ? String(unitId) : null,
        amount,
        paidIntoAccountId,
        paymentMethodId,
        paidAt,
        notes: typeof notes === "string" ? notes.trim() || null : null,
        recordedById: userId,
      }),
    );

    const saved = await prisma.posTenantPayment.findUniqueOrThrow({
      where: { id: payment.id },
      include: paymentInclude,
    });

    return res.status(201).json({
      success: true,
      data: saved,
      message: "Payment recorded successfully",
    });
  } catch (error) {
    const message = shopErrorMessage(error);
    if (message) return res.status(400).json({ success: false, error: message });
    logger.error("Error recording POS tenant payment:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to record payment",
    });
  }
};

/** No stock-batch draw, no Cash & Bank movement, no Journal Entry and nothing owed: an old sale that moved nothing. */
async function saleTouchedNothing(
  companyId: string,
  sale: { id: string; amountOwed: number; cashAndBankTransactionId?: string | null },
): Promise<boolean> {
  if (sale.amountOwed > 0 || sale.cashAndBankTransactionId) return false;
  const lines = await prisma.posSaleLineItem.findMany({ where: { saleId: sale.id, companyId }, select: { id: true } });
  const [draws, cash, entries] = await Promise.all([
    lines.length
      ? prisma.stockBatchDraw.count({ where: { companyId, sourceId: { in: lines.map((l) => l.id) } } })
      : Promise.resolve(0),
    prisma.accountTransaction.count({ where: { companyId, referenceId: sale.id } }),
    prisma.journalEntry.count({ where: { companyId, sourceId: sale.id } }),
  ]);
  return draws === 0 && cash === 0 && entries === 0;
}

/**
 * DELETE /pos/sales/:saleId — { reason }. Admin only. Removes a sale from the
 * lists for good. A sale not yet voided is voided first (stock back, money
 * back, its Journal Entry reversed — the same rules as Void, so the reason is
 * needed); a voided one is just removed. Its stock and Cash & Bank history,
 * and its entry with the Reversal, stay, so no balance changes.
 */
export const removePosSale = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const user = (req as any).user;
    if (!user?.id) return res.status(401).json({ success: false, error: "Authentication required" });
    if (!canVoidShopSale(user.role)) {
      return res.status(403).json({ success: false, error: "Only an admin can remove a sale" });
    }
    const { saleId } = req.params;
    const sale = await prisma.posSale.findFirst({ where: { id: saleId, companyId, isDeleted: false } });
    if (!sale) return res.status(404).json({ success: false, error: "Sale not found" });

    // A sale from before Stock Batches and the books that moved no money and
    // owes nothing touched no balance: it is removed as it is (its stock left
    // before stock was counted in batches, so none is put back).
    const untouched = sale.status !== PosSaleStatus.VOIDED && (await saleTouchedNothing(companyId, sale));

    await withStockTransaction(async (tx) => {
      if (sale.status !== PosSaleStatus.VOIDED && !untouched) {
        await voidShopSale(tx, { companyId, saleId, reason: req.body?.reason, voidedById: user.id });
      }
      await tx.posSale.update({ where: { id: saleId }, data: { isDeleted: true } });
    });
    return res.status(200).json({
      success: true,
      data: { id: saleId },
      message: untouched
        ? "Sale removed. It was recorded before stock tracking, so no stock was put back."
        : "Sale removed",
    });
  } catch (error) {
    const message = shopErrorMessage(error);
    if (message) return res.status(400).json({ success: false, error: message });
    logger.error("Error removing POS sale:", error);
    return res.status(500).json({ success: false, error: "Failed to remove sale" });
  }
};

/**
 * POST /pos/sales/:saleId/void — { reason }. Admin only. A Reversal: stock back
 * to its batches, the amount paid out of its Cash & Bank Account again, the
 * owed amount off the Shop Account; the sale stays listed as Voided.
 */
export const voidPosSale = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const user = (req as any).user;
    if (!user?.id) {
      return res.status(401).json({ success: false, error: "Authentication required" });
    }
    if (!canVoidShopSale(user.role)) {
      return res.status(403).json({ success: false, error: "Only an admin can void a sale" });
    }

    const { saleId } = req.params;
    const exists = await prisma.posSale.findFirst({
      where: { id: saleId, companyId, isDeleted: false },
      select: { id: true },
    });
    if (!exists) {
      return res.status(404).json({ success: false, error: "Sale not found" });
    }

    await withStockTransaction((tx) =>
      voidShopSale(tx, {
        companyId,
        saleId,
        reason: req.body?.reason,
        voidedById: user.id,
      }),
    );

    const sale = await prisma.posSale.findUniqueOrThrow({
      where: { id: saleId },
      include: saleInclude,
    });
    return res.status(200).json({ success: true, data: sale, message: "Sale voided" });
  } catch (error) {
    const message = shopErrorMessage(error);
    if (message) return res.status(400).json({ success: false, error: message });
    logger.error("Error voiding POS sale:", error);
    return res.status(500).json({ success: false, error: "Failed to void sale" });
  }
};
