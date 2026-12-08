/**
 * THE COMPANY OVERRIDES' DOMAIN (billing; issue #153, P3-1). An override is what platform staff gave ONE Company on
 * top of its plan - money off, a per cent off, or more Buildings - "a record with a reason and a date, never an
 * edited plan" (the owner, PLATFORM.md section 2). It is granted and revoked, never edited.
 *
 * The rules and the one calculation of what a Company pays stay in src/services/company-override.service.ts, which
 * the Express charge paths (MembershipController, PlatformWaafiPayController) and the platform dashboard still call:
 * this module serves the four /global/selling routes over them and adds no rule of its own.
 */

/** The three kinds, in the spelling every response carries on both databases (overrideKindOf). */
export type CompanyOverrideKind = "discount_amount" | "discount_percent" | "extra_buildings";

/** One override as the service returns it - answered whole, as the Express handlers answered it. */
export type CompanyOverrideRecord = {
  id: string;
  companyId: string;
  kind: string;
  amount: number | null;
  percent: number | null;
  buildings: number | null;
  startsOn: Date;
  endsOn: Date | null;
  reason: string;
  revokedAt: Date | null;
  revokedReason: string | null;
};

/** What a Company pays and is entitled to, from the one calculation (companyBillingPicture), answered whole. */
export type CompanyBillingPicture = object;

/** A grant as the request schema admits it (grantOverrideSchema), its dates already Dates. */
export type CompanyOverrideGrant = {
  kind: CompanyOverrideKind;
  amount?: number;
  percent?: number;
  buildings?: number;
  startsOn: Date | null;
  endsOn: Date | null;
  reason: string;
};

/** Who asked, and from where - for the audit row. */
export type CompanyOverrideAuditContext = { actorUserId: string | null; ipAddress?: string; userAgent?: string };

/** The service's refusals, each with the status and code the Express handlers answered. */
export class CompanyOverrideRuleError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly statusCode: number,
  ) {
    super(message);
    this.name = "CompanyOverrideRuleError";
  }
}

/** The audit row's description, in the Express handlers' words. */
export const grantedDescription = (kind: string) => `Granted ${kind.replace(/_/g, " ")} to the company`;
export const revokedDescription = (kind: string) => `Revoked ${kind.replace(/_/g, " ")}`;
