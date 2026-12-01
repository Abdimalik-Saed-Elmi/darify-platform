import { Request, Response } from "express";
import { notCancelled } from "@/utils/mongo-filters";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { denyIfManagerBuildingDenied } from "@/utils/manager-scope";
import { costSupplyUsage, summarizeMaintenanceCost } from "@/services/maintenance-cost";
import { STOCK_DRAW_SOURCE } from "@/services/stock/stock.service";

/**
 * GET /admin/maintenance-requests/:maintenanceId/costs
 * Supplies used and Expenses incurred for one Maintenance Request, with its total cost.
 */
export const getMaintenanceRequestCosts = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { maintenanceId } = req.params;
    const request = await prisma.maintenanceRequest.findFirst({
      where: { id: maintenanceId, companyId, isDeleted: false },
      select: { id: true, buildingId: true },
    });
    if (!request) {
      return res.status(404).json({
        success: false,
        error: "Maintenance request not found",
      });
    }
    if (denyIfManagerBuildingDenied(req, res, request.buildingId)) return;

    const [supplies, expenses] = await Promise.all([
      prisma.inventoryUsage.findMany({
        // InventoryUsage has no cancelledAt column in either schema, so no filter belongs here. The
        // cancelled-filter this carried failed Prisma's own validation on BOTH providers (Unknown
        // argument cancelledAt, raised before any database call), so every call of this route
        // answered 500 - the money review's probe of 1 Dec 2026 proved it on the generated client.
        // Removing it is a repair: the route answers again, and no cancellation state can hide
        // here because the model has none.
        where: { companyId, maintenanceRequestId: request.id },
        orderBy: { usedAt: "desc" },
        select: {
          id: true,
          quantityUsed: true,
          unitCost: true,
          totalCost: true,
          costMissing: true,
          chargedToOwner: true,
          reason: true,
          usedAt: true,
          unit: { select: { id: true, unitNumber: true } },
          item: { select: { id: true, name: true } },
          recordedBy: { select: { id: true, name: true } },
        },
      }),
      prisma.expense.findMany({
        where: { companyId, maintenanceRequestId: request.id, AND: [notCancelled("Expense")] },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          title: true,
          amount: true,
          isOwnerChargeable: true,
          createdAt: true,
          category: { select: { id: true, name: true } },
          account: { select: { id: true, name: true } },
          unit: { select: { id: true, unitNumber: true } },
        },
      }),
    ]);

    // A usage costs what its Stock Batch draws cost (ADR-0003).
    const draws = supplies.length
      ? await prisma.stockBatchDraw.findMany({
          where: {
            companyId,
            sourceType: STOCK_DRAW_SOURCE.SUPPLY_USAGE,
            sourceId: { in: supplies.map((s) => s.id) },
          },
          select: { sourceId: true, quantity: true, costPerUnit: true, costMissing: true },
        })
      : [];
    const drawsByUsage = new Map<string, typeof draws>();
    for (const d of draws) {
      const list = drawsByUsage.get(d.sourceId) ?? [];
      list.push(d);
      drawsByUsage.set(d.sourceId, list);
    }
    const costed = supplies.map((s) => ({ ...s, draws: drawsByUsage.get(s.id) ?? [] }));

    return res.status(200).json({
      success: true,
      data: {
        supplies: costed.map(({ draws: usageDraws, ...s }) => ({
          ...s,
          ...costSupplyUsage({ ...s, draws: usageDraws }),
        })),
        expenses,
        summary: summarizeMaintenanceCost({ expenses, supplies: costed }),
      },
    });
  } catch (error) {
    logger.error("Error fetching maintenance request costs:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch maintenance costs",
    });
  }
};
