import { Injectable } from "@nestjs/common";
import prisma from "@/lib/prisma";
import { createAuditLog, type AuditLogClient } from "@/lib/audit-log-writer";
import type { UnitTypeRecord } from "../domain/unit-type";
import type { AuditContext } from "../application/unit-type-access";
import type { UnitTypeAuditTrail } from "../application/unit-type-ports";

/**
 * The audit rows of the unit-type writes, written by the kernel's one audit writer with exactly the fields the
 * Express handlers wrote (action, entity UNIT_TYPE, the rows, the description, the request's IP and User-Agent,
 * and the acting user). The rate is in the rows, so every change of a Management Charge rate is in the trail.
 *
 * #146 items 4 and 5: the rows are written through the client this trail is bound to - inside a write's
 * transaction that is the TRANSACTION's client (prisma.unit-type-transactions.ts), so the audit row commits or rolls back
 * with the row it records.
 */
export class UnitTypeAuditRows implements UnitTypeAuditTrail {
  constructor(private readonly db: AuditLogClient) {}

  /** createCompanyUnitType's row, and each created item's in createCompanyUnitTypesBulk: the row as newData. */
  async unitTypeCreated(unitType: UnitTypeRecord, ctx: AuditContext): Promise<void> {
    await createAuditLog({
      action: "CREATE",
      entityType: "UNIT_TYPE",
      entityId: unitType.id,
      newData: unitType,
      description: `Created unit type ${unitType.name}`,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      userId: ctx.actor.userId,
      userName: ctx.actor.name,
      userEmail: ctx.actor.email,
      userRole: ctx.actor.role,
      companyId: ctx.companyId,
    }, this.db);
  }

  /** updateCompanyUnitType's row: the id from the path, the row before and after, the new name in the description. */
  async unitTypeUpdated(before: UnitTypeRecord, after: UnitTypeRecord, unitTypeId: string, ctx: AuditContext): Promise<void> {
    await createAuditLog({
      action: "UPDATE",
      entityType: "UNIT_TYPE",
      entityId: unitTypeId,
      oldData: before,
      newData: after,
      description: `Updated unit type ${after.name}`,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      userId: ctx.actor.userId,
      userName: ctx.actor.name,
      userEmail: ctx.actor.email,
      userRole: ctx.actor.role,
      companyId: ctx.companyId,
    }, this.db);
  }

  /** deleteCompanyUnitType's row: the id from the path and the row as it was before it was marked deleted. */
  async unitTypeDeleted(before: UnitTypeRecord, unitTypeId: string, ctx: AuditContext): Promise<void> {
    await createAuditLog({
      action: "DELETE",
      entityType: "UNIT_TYPE",
      entityId: unitTypeId,
      oldData: before,
      description: `Deleted unit type ${before.name}`,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      userId: ctx.actor.userId,
      userName: ctx.actor.name,
      userEmail: ctx.actor.email,
      userRole: ctx.actor.role,
      companyId: ctx.companyId,
    }, this.db);
  }
}

/** The trail on the process's own client, for a caller outside a transaction. */
@Injectable()
export class AuditLogUnitTypeTrail extends UnitTypeAuditRows {
  constructor() {
    super(prisma);
  }
}
