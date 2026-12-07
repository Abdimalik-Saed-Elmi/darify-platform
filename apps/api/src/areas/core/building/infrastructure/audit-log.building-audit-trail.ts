import { Injectable } from "@nestjs/common";
import { createAuditLog } from "@/lib/audit-log-writer";
import type { BuildingRecord } from "../domain/building";
import type { BuildingAuditContext } from "../application/building-access";
import type { BuildingStatusAuditTrail } from "../application/toggle-building-status";

/**
 * The audit rows of the Building edits, written by the kernel's one audit writer with exactly the fields
 * the Express handlers wrote (BuildingController.ts at the pinned ref).
 */
@Injectable()
export class AuditLogBuildingTrail implements BuildingStatusAuditTrail {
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
}
