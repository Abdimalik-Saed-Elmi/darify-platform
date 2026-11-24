import { tenantDisplayName, type TenantDisplaySource } from "./tenant-display";

export type LeaseTenantLink = {
  role?: string | null;
  tenant: TenantDisplaySource;
};

/** Primary (or first) tenant display name from a lease tenants array. */
export function leasePrimaryTenantName(
  tenants: LeaseTenantLink[] | null | undefined,
): string {
  if (!tenants?.length) return "";
  const primary =
    tenants.find((t) => t.role === "PRIMARY") ?? tenants[0];
  return primary ? tenantDisplayName(primary.tenant) : "";
}

/**
 * Human-readable lease title for headers, breadcrumbs, and selects.
 * Never falls back to a truncated UUID.
 */
export function formatLeaseLabel(input: {
  tenantName?: string | null;
  unitNumber?: string | null;
}): string {
  const tenant = input.tenantName?.trim() || "Unassigned tenant";
  const unit = input.unitNumber?.trim() || "—";
  return `${tenant} · ${unit}`;
}

/** Build a lease label from common lease payload shapes. */
export function formatLeaseLabelFromLease(input: {
  tenants?: LeaseTenantLink[] | null;
  unit?: { unitNumber?: string | null } | null;
  unitNumber?: string | null;
}): string {
  return formatLeaseLabel({
    tenantName: leasePrimaryTenantName(input.tenants),
    unitNumber: input.unit?.unitNumber ?? input.unitNumber,
  });
}
