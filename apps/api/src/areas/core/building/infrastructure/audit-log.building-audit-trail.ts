import { Injectable } from "@nestjs/common";
import { createAuditLog } from "@/lib/audit-log-writer";
import type { BuildingPinChange, BuildingRecord } from "../domain/building";
import type { BuildingAuditContext } from "../application/building-access";
import type { BuildingStatusAuditTrail } from "../application/toggle-building-status";
import type { BuildingDeletionAuditTrail } from "../application/delete-building";
import type { BuildingEditAuditTrail } from "../application/update-building";

/**
 * The audit rows of the Building edits, written by the kernel's one audit writer with exactly the fields
 * the Express handlers wrote (BuildingController.ts at the pinned ref).
 */
@Injectable()
export class AuditLogBuildingTrail implements BuildingStatusAuditTrail, BuildingDeletionAuditTrail, BuildingEditAuditTrail {
  async buildingStatusToggled(before: BuildingRecord, after: BuildingRecord, ctx: BuildingAuditContext): Promise<void> {
    await createAuditLog({
      action: "UPDATE",
      entityType: "BUILDING",
      entityId: before.id,
      oldData: before,
      newData: after,
      description: `Toggled building status: ${before.name}`,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      userId: ctx.actor.userId,
      userName: ctx.actor.name,
      userEmail: ctx.actor.email,
      userRole: ctx.actor.role,
      companyId: ctx.companyId,
    });
  }

  async buildingDeleted(before: BuildingRecord, ctx: BuildingAuditContext): Promise<void> {
    await createAuditLog({
      action: "DELETE",
      entityType: "BUILDING",
      entityId: before.id,
      oldData: before,
      description: `Deleted building: ${before.name}`,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      userId: ctx.actor.userId,
      userName: ctx.actor.name,
      userEmail: ctx.actor.email,
      userRole: ctx.actor.role,
      companyId: ctx.companyId,
      metadata: {
        deletedBuildingName: before.name,
      },
    });
  }

  async buildingUpdated(before: BuildingRecord, after: BuildingRecord, ctx: BuildingAuditContext, change: { updatedFields: string[]; pin: BuildingPinChange | null }): Promise<void> {
    await createAuditLog({
      action: "UPDATE",
      entityType: "BUILDING",
      entityId: before.id,
      oldData: before,
      newData: after,
      description: `Updated building: ${before.name}`,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      userId: ctx.actor.userId,
      userName: ctx.actor.name,
      userEmail: ctx.actor.email,
      userRole: ctx.actor.role,
      companyId: ctx.companyId,
      metadata: {
        updatedFields: change.updatedFields,
        ...(change.pin ? { pin: change.pin } : {}),
      },
    });
  }
}
