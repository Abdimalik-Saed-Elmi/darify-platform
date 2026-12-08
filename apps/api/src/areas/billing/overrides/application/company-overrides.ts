import type {
  CompanyBillingPicture,
  CompanyOverrideAuditContext,
  CompanyOverrideGrant,
  CompanyOverrideRecord,
} from "../domain/company-override";

export const COMPANY_OVERRIDE_LEDGER = Symbol("COMPANY_OVERRIDE_LEDGER");
export const COMPANY_OVERRIDE_AUDIT_TRAIL = Symbol("COMPANY_OVERRIDE_AUDIT_TRAIL");
export const GRANT_COMPANY_OVERRIDE = Symbol("GRANT_COMPANY_OVERRIDE");
export const REVOKE_COMPANY_OVERRIDE = Symbol("REVOKE_COMPANY_OVERRIDE");
export const READ_COMPANY_OVERRIDES = Symbol("READ_COMPANY_OVERRIDES");

/**
 * The overrides and the bill, as billing's one service keeps them (company-override.service.ts). Each method
 * throws CompanyOverrideRuleError for a refusal the service makes, and anything else as it came.
 */
export interface CompanyOverrideLedger {
  grant(companyId: string, grant: CompanyOverrideGrant, actorUserId: string | null): Promise<CompanyOverrideRecord>;
  revoke(overrideId: string, reason: string, actorUserId: string | null): Promise<CompanyOverrideRecord>;
  list(companyId: string, includeRevoked: boolean): Promise<CompanyOverrideRecord[]>;
  billingPicture(companyId: string): Promise<CompanyBillingPicture>;
}

/** The audit rows, written after the override, as the Express handlers wrote them (no transaction: a failing
 * audit write leaves the override written and the request answers 500). */
export interface CompanyOverrideAuditTrail {
  granted(row: CompanyOverrideRecord, companyId: string, ctx: CompanyOverrideAuditContext): Promise<void>;
  revoked(row: CompanyOverrideRecord, ctx: CompanyOverrideAuditContext): Promise<void>;
}

/** POST /:companyId/overrides: the row, then its audit row. */
export class GrantCompanyOverride {
  constructor(
    private readonly ledger: CompanyOverrideLedger,
    private readonly audit: CompanyOverrideAuditTrail,
  ) {}

  async execute(companyId: string, grant: CompanyOverrideGrant, ctx: CompanyOverrideAuditContext): Promise<CompanyOverrideRecord> {
    const row = await this.ledger.grant(companyId, grant, ctx.actorUserId);
    await this.audit.granted(row, companyId, ctx);
    return row;
  }
}

/** POST /overrides/:overrideId/revoke: the row, then its audit row. */
export class RevokeCompanyOverride {
  constructor(
    private readonly ledger: CompanyOverrideLedger,
    private readonly audit: CompanyOverrideAuditTrail,
  ) {}

  async execute(overrideId: string, reason: string, ctx: CompanyOverrideAuditContext): Promise<CompanyOverrideRecord> {
    const row = await this.ledger.revoke(overrideId, reason, ctx.actorUserId);
    await this.audit.revoked(row, ctx);
    return row;
  }
}

/** GET /:companyId/overrides and GET /:companyId/billing. */
export class ReadCompanyOverrides {
  constructor(private readonly ledger: CompanyOverrideLedger) {}

  /** The list and the bill, read together as the Express handler read them (Promise.all). */
  async overridesAndBill(companyId: string, includeRevoked: boolean): Promise<{ overrides: CompanyOverrideRecord[]; billing: CompanyBillingPicture }> {
    const [overrides, billing] = await Promise.all([this.ledger.list(companyId, includeRevoked), this.ledger.billingPicture(companyId)]);
    return { overrides, billing };
  }

  bill(companyId: string): Promise<CompanyBillingPicture> {
    return this.ledger.billingPicture(companyId);
  }
}
