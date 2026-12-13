import { Injectable } from "@nestjs/common";
import prisma from "@/lib/prisma";
import { createAuditLog, type AuditLogClient } from "@/lib/audit-log-writer";
import type { UnitTypeAttributes } from "../domain/unit";
import type { AuditContext } from "../application/unit-access";
import type { UnitAuditTrail, UnitRow } from "../application/unit-ports";

/**
 * The audit rows of the unit writes, written by the kernel's one audit writer with exactly the fields the Express
 * handlers wrote (action, entity UNIT, the rows, the description, the request's IP and User-Agent, the acting user
 * and the metadata). The rents, the override and the unit type are in the rows, so every change of a Unit's money
 * terms is in the trail; a bulk re-type names the type, every Unit id and the attributes copied.
 *
 * #155 (RUN.md backlog row 16, extended to the Unit): the rows are written through the client this trail is bound to -
 * inside a PUT's or a bulk-assign's transaction that is the TRANSACTION's client (prisma-unit-transactions.ts), so
 * the audit row commits or rolls back with the change it records. Create, bulk create and delete keep their audit
 * row after the write, on the process's client, as Express wrote it (no ruling moves them).
 */
export class UnitAuditRows implements UnitAuditTrail {
  constructor(private readonly db: AuditLogClient) {}

  private who(ctx: AuditContext) {
    return {
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      userId: ctx.actor.userId,
      userName: ctx.actor.name,
      userEmail: ctx.actor.email,
      userRole: ctx.actor.role,
      companyId: ctx.companyId,
    };
  }

  /** createUnit's row: the created Unit (with its include) as newData. */
  async unitCreated(unit: UnitRow, buildingId: string, ctx: AuditContext): Promise<void> {
    await createAuditLog({
      action: "CREATE",
      entityType: "UNIT",
      entityId: unit.id,
      newData: unit,
      description: `Created unit ${unit.unitNumber}`,
      ...this.who(ctx),
      metadata: { buildingId, unitNumber: unit.unitNumber },
    }, this.db);
  }

  /** createUnitsBulk's ONE row: the count, the numbers, and the skipped ones when any. */
  async unitsBulkCreated(created: UnitRow[], skipped: Array<{ unitNumber: string; reason: string }>, buildingId: string, ctx: AuditContext): Promise<void> {
    await createAuditLog({
      action: "CREATE",
      entityType: "UNIT",
      entityId: created[0]?.id ?? "",
      newData: { count: created.length, unitNumbers: created.map((u) => u.unitNumber), skipped: skipped.length > 0 ? skipped : undefined },
      description: `Bulk created ${created.length} units`,
      ...this.who(ctx),
      metadata: { buildingId, bulk: true },
    }, this.db);
  }

  /** updateUnit's row: the Unit before (no include) and after (with it). */
  async unitUpdated(before: UnitRow, after: UnitRow, unitId: string, buildingId: string, ctx: AuditContext): Promise<void> {
    await createAuditLog({
      action: "UPDATE",
      entityType: "UNIT",
      entityId: unitId,
      oldData: before,
      newData: after,
      description: `Updated unit ${after.unitNumber}`,
      ...this.who(ctx),
      metadata: { buildingId },
    }, this.db);
  }

  /** deleteUnit's row: the Unit as it was before it was marked deleted. */
  async unitDeleted(before: UnitRow, unitId: string, buildingId: string, ctx: AuditContext): Promise<void> {
    await createAuditLog({
      action: "DELETE",
      entityType: "UNIT",
      entityId: unitId,
      oldData: before,
      description: `Deleted unit ${before.unitNumber}`,
      ...this.who(ctx),
      metadata: { buildingId },
    }, this.db);
  }

  /** bulkAssignUnitType's ONE row, keyed on the first id: the type, every id, the count updated and the attributes copied. */
  async unitTypeBulkAssigned(unitType: { id: string; name: string }, unitIds: string[], updatedCount: number, attrs: UnitTypeAttributes, ctx: AuditContext): Promise<void> {
    await createAuditLog({
      action: "UPDATE",
      entityType: "UNIT",
      entityId: unitIds[0] ?? "",
      newData: { unitTypeId: unitType.id, unitTypeName: unitType.name, unitIds, updatedCount, attrs },
      description: `Bulk assigned unit type ${unitType.name} to ${updatedCount} unit(s)`,
      ...this.who(ctx),
    }, this.db);
  }
}

/** The trail on the process's own client, for a caller outside a transaction. */
@Injectable()
export class AuditLogUnitTrail extends UnitAuditRows {
  constructor() {
    super(prisma);
  }
}
