import { Injectable } from "@nestjs/common";
import { companyBillingPicture, grantOverride, listOverrides, OverrideRuleError, revokeOverride } from "@/services/company-override.service";
import { CompanyOverrideRuleError, type CompanyBillingPicture, type CompanyOverrideGrant, type CompanyOverrideRecord } from "../domain/company-override";
import type { CompanyOverrideLedger } from "../application/company-overrides";

/** The service's refusal, as the domain's; anything else thrown on unchanged. */
const translated = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (e) {
    if (e instanceof OverrideRuleError) throw new CompanyOverrideRuleError(e.code, e.message, e.statusCode);
    throw e;
  }
};

/**
 * The ledger over billing's one service (company-override.service.ts) - the rules, both clients' spellings of
 * CompanyOverride.kind (#153) and the one calculation of the bill stay there, shared with the Express charge paths.
 */
@Injectable()
export class ServiceCompanyOverrideLedger implements CompanyOverrideLedger {
  grant(companyId: string, grant: CompanyOverrideGrant, actorUserId: string | null): Promise<CompanyOverrideRecord> {
    return translated(() => grantOverride({ companyId, ...grant, actorUserId }) as Promise<CompanyOverrideRecord>);
  }

  revoke(overrideId: string, reason: string, actorUserId: string | null): Promise<CompanyOverrideRecord> {
    return translated(() => revokeOverride({ overrideId, reason, actorUserId }) as Promise<CompanyOverrideRecord>);
  }

  list(companyId: string, includeRevoked: boolean): Promise<CompanyOverrideRecord[]> {
    return translated(() => listOverrides(companyId, { includeRevoked }) as Promise<CompanyOverrideRecord[]>);
  }

  billingPicture(companyId: string): Promise<CompanyBillingPicture> {
    return translated(() => companyBillingPicture(companyId));
  }
}
