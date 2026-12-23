import { Request as ExpressRequest, Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { assertLeaseInCompany } from "@/services/lease.service";
import { denyIfManagerBuildingDenied, denyIfManagerLeaseDenied } from "@/utils/manager-scope";
import {
  regenerateSchedulesForLease,
  withCoveringInvoices,
  recomputeScheduleStatus,
} from "@/services/rent-schedule.service";
import { UnitNotInPropertyManagementError } from "@/business/pm/pm-unit-scope";
// ----- the owner's ruling C (14 November 2026) -----
import { guardRentScheduleUnit, rentSchedulePeriodMoved } from "@/services/rent-schedule-unit.service";
import {
  PERIOD_ENDS_BEFORE_IT_STARTS,
  rentScheduleCreateSchema,
  rentScheduleRegenerateSchema,
  rentScheduleUpdateSchema,
} from "@/validation/admin/rent/RentScheduleValidation";

interface Request extends ExpressRequest {
  user?: {
    id: string;
    email: string;
    role: string;
    companyId?: string;
    name?: string;
  };
}

/** GET /leases/:leaseId/schedules */
export const listSchedulesForLease = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { leaseId } = req.params;
    if (!leaseId) {
      return res.status(400).json({ success: false, error: "Lease ID required" });
    }

    const lease = await assertLeaseInCompany(leaseId, companyId);
    if (!lease) {
      return res.status(404).json({ success: false, error: "Lease not found" });
    }
    if (denyIfManagerBuildingDenied(req, res, lease.unit.buildingId)) return;

    const rows = await prisma.rentSchedule.findMany({
      where: { leaseId, companyId, isDeleted: false },
      orderBy: { dueDate: "asc" },
    });
    // Each period shows the Invoice covering it, or null ("not yet invoiced").
    const data = await withCoveringInvoices(companyId, leaseId, rows);

    return res.status(200).json({ success: true, data });
  } catch (error) {
    logger.error("Error listing rent schedules:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list schedules",
    });
  }
};

/** POST /leases/:leaseId/schedules/regenerate */
export const regenerateSchedules = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { leaseId } = req.params;
    if (!leaseId) {
      return res.status(400).json({ success: false, error: "Lease ID required" });
    }

    const parsed = rentScheduleRegenerateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    // Another Company's lease is not found, whoever asks: the same answer as every other route of a lease.
    const lease = await assertLeaseInCompany(leaseId, companyId);
    if (!lease) {
      return res.status(404).json({ success: false, error: "Lease not found" });
    }
    if (denyIfManagerBuildingDenied(req, res, lease.unit.buildingId)) return;

    const result = await regenerateSchedulesForLease(
      leaseId,
      companyId,
      parsed.data.scope,
    );

    await createAuditLog({
      action: "UPDATE",
      entityType: "RENT_SCHEDULE",
      entityId: leaseId,
      description: `Regenerated rent schedules (${parsed.data.scope})`,
      companyId,
      metadata: { module: "admin-rent-schedules", leaseId, ...result },
    });

    return res.status(200).json({
      success: true,
      data: result,
      message: "Schedules regenerated",
    });
  } catch (error: unknown) {
    logger.error("Error regenerating schedules:", error);
    const msg =
      error instanceof Error ? error.message : "Failed to regenerate schedules";
    if (
      msg.includes("not found") ||
      msg.includes("Cannot") ||
      msg.includes("ACTIVE") ||
      msg.includes("CUSTOM") ||
      msg.includes("payments")
    ) {
      return res.status(400).json({ success: false, error: msg });
    }
    return res.status(500).json({
      success: false,
      error: "Failed to regenerate schedules",
    });
  }
};

/** POST /leases/:leaseId/schedules — manual row */
export const createScheduleForLease = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { leaseId } = req.params;
    if (!leaseId) {
      return res.status(400).json({ success: false, error: "Lease ID required" });
    }

    const parsed = rentScheduleCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const lease = await assertLeaseInCompany(leaseId, companyId);
    if (!lease) {
      return res.status(404).json({ success: false, error: "Lease not found" });
    }
    if (denyIfManagerBuildingDenied(req, res, lease.unit.buildingId)) return;

    const body = parsed.data;
    // Ruling C (the owner, 14 November 2026): a hand-made rent schedule row on a Unit outside
    // Property Management is refused, by the same name and in the same words as a lease, judged on
    // the days of its own period. Claimed and re-read inside the transaction that writes the row
    // (Brief 19), so this row and a change to the Building's period cannot both commit blind.
    const created = await prisma.$transaction(async (tx) => {
      await guardRentScheduleUnit(tx, {
        companyId,
        unitId: lease.unit.id,
        period: { start: body.periodStartDate, end: body.periodEndDate },
      });
      return tx.rentSchedule.create({
        data: {
          companyId,
          leaseId,
          periodStartDate: body.periodStartDate,
          periodEndDate: body.periodEndDate,
          dueDate: body.dueDate,
          expectedAmount: body.expectedAmount,
          notes: body.notes,
        },
      });
    });

    await recomputeScheduleStatus(created.id);

    const withStatus = await prisma.rentSchedule.findFirst({
      where: { id: created.id },
    });

    await createAuditLog({
      action: "CREATE",
      entityType: "RENT_SCHEDULE",
      entityId: created.id,
      newData: withStatus,
      companyId,
      metadata: { module: "admin-rent-schedules", leaseId },
    });

    return res.status(201).json({
      success: true,
      data: withStatus,
      message: "Schedule row created",
    });
  } catch (error) {
    // Ruling C: the same refusal, by the same name, as a lease.
    if (error instanceof UnitNotInPropertyManagementError) {
      return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code });
    }
    logger.error("Error creating schedule:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to create schedule",
    });
  }
};

async function loadScheduleForCompany(scheduleId: string, companyId: string) {
  return prisma.rentSchedule.findFirst({
    where: { id: scheduleId, companyId, isDeleted: false },
    include: {
      // unitId: ruling C needs the Unit an edit would move this period onto.
      lease: { select: { id: true, status: true, paymentFrequency: true, unitId: true } },
    },
  });
}

/** PUT /rent-schedules/:scheduleId */
export const updateRentSchedule = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { scheduleId } = req.params;
    if (!scheduleId) {
      return res.status(400).json({ success: false, error: "ID required" });
    }

    const parsed = rentScheduleUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await loadScheduleForCompany(scheduleId, companyId);
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: "Schedule not found",
      });
    }
    if (await denyIfManagerLeaseDenied(req, res, existing.leaseId)) return;

    // Periods paid through their Invoice keep their dates and amount.
    const completed = existing.paidAmount > 0 ? 1 : 0;

    const body = parsed.data;
    const periodStart = body.periodStartDate ?? existing.periodStartDate;
    const periodEnd = body.periodEndDate ?? existing.periodEndDate;
    if (periodEnd.getTime() < periodStart.getTime()) {
      return res.status(400).json({ success: false, error: PERIOD_ENDS_BEFORE_IT_STARTS });
    }
    if (
      completed > 0 &&
      (body.expectedAmount !== undefined ||
        body.dueDate !== undefined ||
        body.periodStartDate !== undefined ||
        body.periodEndDate !== undefined)
    ) {
      return res.status(400).json({
        success: false,
        error:
          "Cannot change period amounts or dates when completed payments exist; adjust status or notes only",
      });
    }

    // Ruling C, the lease-edit shape: an edit that MOVES the period is judged on the days it
    // would move onto, exactly as a new row is. An edit that leaves the days alone is not judged —
    // it cannot move the charge into days outside Property Management, and a status or a note is
    // not a charge.
    const moved = rentSchedulePeriodMoved(existing, body);
    await prisma.$transaction(async (tx) => {
      if (moved) {
        await guardRentScheduleUnit(tx, {
          companyId,
          unitId: existing.lease.unitId,
          period: {
            start: body.periodStartDate ?? existing.periodStartDate,
            end: body.periodEndDate ?? existing.periodEndDate,
          },
        });
      }
      await tx.rentSchedule.update({
      where: { id: scheduleId },
      data: {
        ...(body.periodStartDate !== undefined && {
          periodStartDate: body.periodStartDate,
        }),
        ...(body.periodEndDate !== undefined && {
          periodEndDate: body.periodEndDate,
        }),
        ...(body.dueDate !== undefined && { dueDate: body.dueDate }),
        ...(body.expectedAmount !== undefined && {
          expectedAmount: body.expectedAmount,
        }),
        ...(body.status !== undefined && { status: body.status }),
        ...(body.notes !== undefined && { notes: body.notes }),
      },
      });
    });

    await recomputeScheduleStatus(scheduleId);

    const updated = await prisma.rentSchedule.findFirst({
      where: { id: scheduleId },
    });

    await createAuditLog({
      action: "UPDATE",
      entityType: "RENT_SCHEDULE",
      entityId: scheduleId,
      oldData: existing,
      newData: updated,
      companyId,
      metadata: { module: "admin-rent-schedules" },
    });

    return res.status(200).json({
      success: true,
      data: updated,
      message: "Schedule updated",
    });
  } catch (error) {
    // Ruling C: the same refusal, by the same name, as a lease.
    if (error instanceof UnitNotInPropertyManagementError) {
      return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code });
    }
    logger.error("Error updating schedule:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update schedule",
    });
  }
};

/** DELETE /rent-schedules/:scheduleId */
export const deleteRentSchedule = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { scheduleId } = req.params;
    if (!scheduleId) {
      return res.status(400).json({ success: false, error: "ID required" });
    }

    const existing = await loadScheduleForCompany(scheduleId, companyId);
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: "Schedule not found",
      });
    }
    if (await denyIfManagerLeaseDenied(req, res, existing.leaseId)) return;

    // Periods paid through their Invoice keep their dates and amount.
    const completed = existing.paidAmount > 0 ? 1 : 0;
    if (completed > 0) {
      return res.status(400).json({
        success: false,
        error: "Cannot delete a schedule period that has been paid through its invoice",
      });
    }

    await prisma.rentSchedule.update({
      where: { id: scheduleId },
      data: { isDeleted: true },
    });

    await createAuditLog({
      action: "DELETE",
      entityType: "RENT_SCHEDULE",
      entityId: scheduleId,
      oldData: existing,
      companyId,
      metadata: { module: "admin-rent-schedules" },
    });

    return res.status(200).json({
      success: true,
      message: "Schedule deleted",
    });
  } catch (error) {
    logger.error("Error deleting schedule:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to delete schedule",
    });
  }
};
