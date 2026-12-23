import { Injectable } from "@nestjs/common";
import { createAuditLog } from "@/lib/audit-log-writer";
import type { FacilityRecord } from "../domain/facility";
import type { AuditContext, FacilityAuditTrail } from "../application/create-facility";
import type { FacilityEditAuditTrail } from "../application/edit-facility";

/**
 * The audit row of a created Facility, written by the kernel's one audit writer with exactly the
 * fields the Express handler wrote (action, entity, the row as newData, the description, the request's
 * IP and User-Agent, and the acting user).
 */
@Injectable()
export class AuditLogFacilityTrail implements FacilityAuditTrail, FacilityEditAuditTrail {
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

  /** #104: one row for the batch - the first row's id, the count and the names, as the Express handler wrote it. */
  async facilitiesBulkCreated(facilities: FacilityRecord[], ctx: AuditContext): Promise<void> {
    await createAuditLog({
      action: "CREATE",
      entityType: "FACILITY",
      entityId: facilities[0]?.id ?? "",
      newData: { count: facilities.length, names: facilities.map((f) => f.name) },
      description: `Bulk created ${facilities.length} facilities`,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      userId: ctx.actor.userId,
      userName: ctx.actor.name,
      userEmail: ctx.actor.email,
      userRole: ctx.actor.role,
      companyId: ctx.companyId,
    });
  }

  /** #104: updateCompanyFacility's row - the id from the path, the row before and after, the new name in the description. */
  async facilityUpdated(before: FacilityRecord, after: FacilityRecord, facilityId: string, ctx: AuditContext): Promise<void> {
    await createAuditLog({
      action: "UPDATE",
      entityType: "FACILITY",
      entityId: facilityId,
      oldData: before,
      newData: after,
      description: `Updated facility ${after.name}`,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      userId: ctx.actor.userId,
      userName: ctx.actor.name,
      userEmail: ctx.actor.email,
      userRole: ctx.actor.role,
      companyId: ctx.companyId,
    });
  }

  /** #104: deleteCompanyFacility's row - the id from the path and the row as it was before it was marked deleted. */
  async facilityDeleted(before: FacilityRecord, facilityId: string, ctx: AuditContext): Promise<void> {
    await createAuditLog({
      action: "DELETE",
      entityType: "FACILITY",
      entityId: facilityId,
      oldData: before,
      description: `Deleted facility ${before.name}`,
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
