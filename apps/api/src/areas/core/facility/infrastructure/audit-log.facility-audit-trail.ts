import { Injectable } from "@nestjs/common";
import { createAuditLog } from "@/lib/audit-log-writer";
import type { FacilityRecord } from "../domain/facility";
import type { AuditContext, FacilityAuditTrail } from "../application/create-facility";

/**
 * The audit row of a created Facility, written by the kernel's one audit writer with exactly the
 * fields the Express handler wrote (action, entity, the row as newData, the description, the request's
 * IP and User-Agent, and the acting user).
 */
@Injectable()
export class AuditLogFacilityTrail implements FacilityAuditTrail {
  async facilityCreated(facility: FacilityRecord, ctx: AuditContext): Promise<void> {
    await createAuditLog({
      action: "CREATE",
      entityType: "FACILITY",
      entityId: facility.id,
      newData: facility,
      description: `Created facility ${facility.name}`,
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
