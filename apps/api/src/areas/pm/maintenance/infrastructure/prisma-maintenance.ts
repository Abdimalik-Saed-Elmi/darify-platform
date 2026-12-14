import { Injectable } from "@nestjs/common";
import type { MaintenanceRequest, Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { createAuditLog } from "@/lib/audit-log-writer";
import { notCancelled } from "@/utils/mongo-filters";
import { sendMaintenanceCreatedMessages, sendMaintenanceUpdatedMessages } from "@/services/messaging/maintenance-messages";
import { costSupplyUsage, summarizeMaintenanceCost } from "@/services/maintenance-cost";
import { STOCK_DRAW_SOURCE } from "@/services/stock/stock.service";
import type { MaintenanceAudit, MaintenanceCreate, MaintenanceRow, MaintenanceStore, MaintenanceView, MaintenanceWhere } from "../application/maintenance";

const USER = { select: { id: true, name: true, email: true } } as const;
const UNIT = { select: { id: true, unitNumber: true, floorNumber: true } } as const;

/** The deleted controllers' `include`s, key for key and in order (the order is the answer's key order). */
const INCLUDES = {
  company: { building: { select: { id: true, name: true } }, reportedBy: USER, assignedTo: USER, unit: UNIT },
  building: { reportedBy: USER, assignedTo: USER, unit: UNIT },
  "building-create": { reportedBy: USER, unit: UNIT },
} satisfies Record<MaintenanceView, Prisma.MaintenanceRequestInclude>;

/**
 * PROPERTY MANAGEMENT'S MAINTENANCE REQUESTS, ON PRISMA (issue #163): every database call MaintenanceCompanyController,
 * BuildingMaintenanceController and MaintenanceCostController made - same model, same filter, same select or include,
 * same order - moved here whole. The detached staff alerts and the costs read's money arithmetic are the same
 * functions the handlers called.
 */
@Injectable()
export class PrismaMaintenanceStore implements MaintenanceStore {
  async buildingInCompany(buildingId: string, companyId: string): Promise<boolean> {
    const b = await prisma.building.findFirst({ where: { id: buildingId, companyId, isDeleted: false }, select: { id: true } });
    return !!b;
  }

  async unitInBuilding(unitId: string, buildingId: string, companyId: string): Promise<boolean> {
    const unit = await prisma.unit.findFirst({ where: { id: unitId, buildingId, companyId, isDeleted: false }, select: { id: true } });
    return !!unit;
  }

  async userInCompany(userId: string, companyId: string): Promise<boolean> {
    const u = await prisma.user.findFirst({ where: { id: userId, companyId, isDeleted: false }, select: { id: true } });
    return !!u;
  }

  list(where: MaintenanceWhere, view: MaintenanceView, page: { skip: number; take: number }): Promise<unknown[]> {
    return prisma.maintenanceRequest.findMany({
      where: where as Prisma.MaintenanceRequestWhereInput,
      include: INCLUDES[view],
      orderBy: { createdAt: "desc" },
      skip: page.skip,
      take: page.take,
    });
  }

  async findOne(where: MaintenanceWhere, view: MaintenanceView | null): Promise<MaintenanceRow | null> {
    const w = where as Prisma.MaintenanceRequestWhereInput;
    const row = view ? await prisma.maintenanceRequest.findFirst({ where: w, include: INCLUDES[view] }) : await prisma.maintenanceRequest.findFirst({ where: w });
    return row as MaintenanceRow | null;
  }

  async create(data: MaintenanceCreate, view: MaintenanceView): Promise<MaintenanceRow> {
    const row = await prisma.maintenanceRequest.create({
      data: data as Prisma.MaintenanceRequestUncheckedCreateInput,
      include: INCLUDES[view],
    });
    return row as unknown as MaintenanceRow;
  }

  async update(id: string, data: Record<string, unknown>, view: MaintenanceView): Promise<MaintenanceRow> {
    const row = await prisma.maintenanceRequest.update({
      where: { id },
      data: data as Prisma.MaintenanceRequestUncheckedUpdateInput,
      include: INCLUDES[view],
    });
    return row as unknown as MaintenanceRow;
  }

  async markDeleted(id: string): Promise<void> {
    await prisma.maintenanceRequest.update({ where: { id }, data: { isDeleted: true } });
  }

  async audit(entry: MaintenanceAudit): Promise<void> {
    await createAuditLog(entry);
  }

  alertCreated(row: MaintenanceRow, actorUserId: string | undefined): void {
    void sendMaintenanceCreatedMessages(row as unknown as MaintenanceRequest, actorUserId);
  }

  alertUpdated(before: MaintenanceRow, after: MaintenanceRow, actorUserId: string | undefined): void {
    void sendMaintenanceUpdatedMessages(before as unknown as MaintenanceRequest, after as unknown as MaintenanceRequest, actorUserId);
  }

  costRef(companyId: string, maintenanceId: string): Promise<{ id: string; buildingId: string } | null> {
    return prisma.maintenanceRequest.findFirst({
      where: { id: maintenanceId, companyId, isDeleted: false },
      select: { id: true, buildingId: true },
    });
  }

  /** Supplies used and Expenses incurred for one Maintenance Request, with its total cost (MaintenanceCostController). */
  async costs(companyId: string, maintenanceRequestId: string): Promise<unknown> {
    const [supplies, expenses] = await Promise.all([
      prisma.inventoryUsage.findMany({
        // InventoryUsage has no cancelledAt column in either schema, so no filter belongs here (the money review's
        // probe of 1 Dec 2026: the filter this once carried failed Prisma's validation and every call answered 500).
        where: { companyId, maintenanceRequestId },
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
      // THE OWNER'S RULING (PR #16, 1 December 2026): a cancelled Expense is not a cost - off the list and out of the total.
      prisma.expense.findMany({
        where: { companyId, maintenanceRequestId, AND: [notCancelled("Expense")] },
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

    return {
      supplies: costed.map(({ draws: usageDraws, ...s }) => ({
        ...s,
        ...costSupplyUsage({ ...s, draws: usageDraws }),
      })),
      expenses,
      summary: summarizeMaintenanceCost({ expenses, supplies: costed }),
    };
  }
}
