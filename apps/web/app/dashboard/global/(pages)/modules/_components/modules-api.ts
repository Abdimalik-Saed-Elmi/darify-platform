// Follows: app/dashboard/admin/utilities/bulk-bills/_components/bulk-bill-api.ts (route-local types and path builders; catalogue row 36)
// Platform staff read and write a Company's Entitlements through the server apiFetch, as the platform pages do.
import { apiFetch } from "@/lib/api";

export type SwitchedModuleKey = "assoc" | "sales";

export type CurrentUse = {
  /**
   * Two states (the owner, PLATFORM.md section 4, 16 November 2026). A company row may still HOLD
   * the withdrawn `read_only` status, and the API answers `full` for it - so what arrives here is
   * one of two words.
   */
  use: "full" | "none";
  reason: string;
  warning: string | null;
};

export type EntitlementRow = {
  id: string;
  status: string;
  source: string;
  startsOn: string;
  endsOn: string | null;
} | null;

export type EntitlementChangeRow = {
  id: string;
  fromStatus: string | null;
  toStatus: string;
  reason: string;
  at: string;
};

export type CompanyModule = {
  capability: SwitchedModuleKey;
  name: string;
  entitlement: EntitlementRow;
  currentUse: CurrentUse;
  changes: EntitlementChangeRow[];
};

export type CompanyOption = { id: string; name: string };

export const COMPANIES_KEY = ["companies"] as const;
export const moduleKey = (companyId: string) => ["platform-modules", companyId] as const;

export async function fetchCompanies(): Promise<CompanyOption[]> {
  const res = await apiFetch<CompanyOption[]>("/api/v1/global/company/get");
  if (!res.success) throw new Error(res.error || "Failed to fetch companies");
  return (res.data || []).map((c) => ({ id: c.id, name: c.name }));
}

export async function fetchCompanyModules(companyId: string): Promise<CompanyModule[]> {
  const res = await apiFetch<CompanyModule[]>(`/api/v1/global/entitlements/companies/${companyId}`);
  if (!res.success) throw new Error(res.error || "Failed to fetch modules");
  return res.data || [];
}

export async function putCompanyModule(
  companyId: string,
  capability: SwitchedModuleKey,
  body: { status: "active" | "suspended"; reason: string },
) {
  return apiFetch<unknown>(`/api/v1/global/entitlements/companies/${companyId}/${capability}`, {
    method: "PUT",
    body,
  });
}
