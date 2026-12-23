/**
 * THE UTILITY PORTAL'S SETTINGS (issue #233, P2-19, plan 03 slice 8): the rules that need no database. Moved word for word
 * from utility.helpers.ts, utility-integration-resolver.ts and UtilityPortalController.ts (Phase 2 preserves Express
 * behaviour).
 */

/** A Utility Provider as its own integration settings see it: whose it is, and which Company stands behind it. */
export type ProviderIntegration = {
  utilityCompanyId: string;
  parentCompanyId: string;
  parentCompanyName: string;
  /** An "own service (our company)": with no settings of its own it uses the property company's. */
  isOwnCompanyUtility: boolean;
};

/** Which settings the screen shows: the provider's own (`isPersisted`), or the property company's. */
export function integrationMeta(ctx: ProviderIntegration, isPersisted: boolean) {
  const isInternal = ctx.isOwnCompanyUtility;
  return {
    useCompanyDefaults: isInternal ? !isPersisted : false,
    isOwnCompanyUtility: isInternal,
    isPersisted,
    parentCompanyId: ctx.parentCompanyId,
    parentCompanyName: ctx.parentCompanyName,
    inheritedFrom: !isInternal || isPersisted ? null : ctx.parentCompanyName,
  };
}

/**
 * Whether a provider must set up its own settings before it may send. The property company's account stands in only for the
 * Company's own service; an outside provider uses its own row or none.
 */
export function needsOwnSettings(of: Pick<ProviderIntegration, "isOwnCompanyUtility">, own: object | null): boolean {
  return !own && !of.isOwnCompanyUtility;
}

/** The refusal of a provider that must set up its own settings first. */
export const ownSettingsFirst = (kind: "e-mail" | "SMS"): string => `Set up your own ${kind} settings first`;

/** The provider a portal request names: the x-utility-company-id header, else ?utilityCompanyId=; "" when neither does. */
export function requestedProvider(headers: Record<string, unknown>, query: Record<string, unknown>): string {
  const headerRaw = headers["x-utility-company-id"];
  const header = typeof headerRaw === "string" ? headerRaw.trim() : Array.isArray(headerRaw) ? String(headerRaw[0] ?? "").trim() : "";
  const queryRaw = query.utilityCompanyId;
  const fromQuery = typeof queryRaw === "string" ? queryRaw.trim() : Array.isArray(queryRaw) ? String(queryRaw[0] ?? "").trim() : "";
  return header || fromQuery;
}

export type ProviderSettingsUpdate = { ratePerUnit?: number | null; fixedAmount?: number | null; unitLabel?: string; paymentInstructions?: string | null };

/** The columns PUT /utility/settings writes: a metered provider has a rate, a waste provider a fixed fee; the other is ignored. */
export function providerFieldsSent(type: string, body: ProviderSettingsUpdate): ProviderSettingsUpdate {
  const isWaste = type === "WASTE";
  return {
    ...(body.ratePerUnit !== undefined && !isWaste ? { ratePerUnit: body.ratePerUnit } : {}),
    ...(body.fixedAmount !== undefined && isWaste ? { fixedAmount: body.fixedAmount } : {}),
    ...(body.unitLabel !== undefined ? { unitLabel: body.unitLabel } : {}),
    ...(body.paymentInstructions !== undefined ? { paymentInstructions: body.paymentInstructions } : {}),
  };
}
