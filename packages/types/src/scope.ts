/**
 * The Company scope, as a type. P5's guard refuses any query on a company_id-bearing model when
 * the scope is absent; the repository methods of §5 take it as a REQUIRED parameter, and a
 * repository method callable without one is a defect.
 *
 * It is a Company scope, not a "tenancy" scope: a Tenant is a party to a Lease.
 */

export interface CompanyScope {
  readonly companyId: string;
}

/** Narrow a value to a usable scope, or refuse. A scope that silently widens to "all companies"
 *  is the bug the guard exists to prevent, so this throws rather than returning undefined. */
export function requireCompanyScope(value: Partial<CompanyScope> | undefined | null): CompanyScope {
  const id = value?.companyId;
  if (typeof id !== "string" || id.trim() === "") {
    throw new Error(
      "a Company scope is required here. An absent scope must refuse, never widen to every company (P5).",
    );
  }
  return { companyId: id };
}

/** The seven genuinely global models of P5's exempt list, each with the reason it is exempt.
 *  The architecture test derives its model list from the schema; this list is the hand-written
 *  exemption it is compared against, and a model is on it only with a written reason. */
export const GLOBAL_MODELS: Readonly<Record<string, string>> = Object.freeze({
  PlatformEmailTemplate: "Darify's own templates; no company owns one.",
  PlatformIntegrationSettings: "platform-wide integration credentials.",
  PromoCode: "issued by the platform; its companyIds array is a many-to-many, not a scope.",
  SubscriptionFeatureDefinition: "the catalogue of what can be sold.",
  SubscriptionPlan: "the catalogue of plans.",
  SubscriptionPlanFeature: "a plan's features; part of the catalogue.",
  SubscriptionPlanVersion: "a price is a version; versions are platform records.",
});
