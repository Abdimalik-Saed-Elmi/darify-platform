import { Injectable } from "@nestjs/common";
import { createAuditLog } from "@/lib/audit-log-writer";
import { grantedDescription, revokedDescription, type CompanyOverrideAuditContext, type CompanyOverrideRecord } from "../domain/company-override";
import type { CompanyOverrideAuditTrail } from "../application/company-overrides";

/**
 * The audit rows of a grant and a revoke, written by the kernel's one audit writer with exactly the fields the
 * Express handlers wrote (OverridesController.ts at the pinned ref).
 */
@Injectable()
export class AuditLogCompanyOverrideTrail implements CompanyOverrideAuditTrail {
  async granted(row: CompanyOverrideRecord, companyId: string, ctx: CompanyOverrideAuditContext): Promise<void> {
    await createAuditLog({
      action: "CREATE",
      entityType: "COMPANY_OVERRIDE",
      entityId: row.id,
      companyId,
      newData: { kind: row.kind, amount: row.amount, percent: row.percent, buildings: row.buildings, startsOn: row.startsOn, endsOn: row.endsOn, reason: row.reason },
      description: grantedDescription(row.kind),
      userId: ctx.actorUserId ?? undefined,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });
  }

  async revoked(row: CompanyOverrideRecord, ctx: CompanyOverrideAuditContext): Promise<void> {
    await createAuditLog({
      action: "UPDATE",
      entityType: "COMPANY_OVERRIDE",
      entityId: row.id,
      companyId: row.companyId,
      newData: { revokedAt: row.revokedAt, revokedReason: row.revokedReason },
      description: revokedDescription(row.kind),
      userId: ctx.actorUserId ?? undefined,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });
  }
}
