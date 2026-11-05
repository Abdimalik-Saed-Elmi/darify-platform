/** Tenant payloads may omit linked portal user; use operational fields as fallback. */
export type TenantDisplaySource = {
  displayName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  user?: {
    id?: string;
    name?: string;
    email?: string;
    phone?: string | null;
  } | null;
};

export function tenantDisplayName(t: TenantDisplaySource): string {
  const fromUser = t.user?.name?.trim();
  if (fromUser) return fromUser;
  const dn = t.displayName?.trim();
  if (dn) return dn;
  return "Unnamed tenant";
}

export function tenantDisplayEmail(t: TenantDisplaySource): string {
  const u = t.user?.email?.trim();
  if (u) return u;
  const ce = t.contactEmail?.trim();
  return ce || "—";
}

export function tenantDisplayPhone(t: TenantDisplaySource): string | null {
  const p = t.user?.phone?.trim() || t.contactPhone?.trim();
  return p || null;
}
