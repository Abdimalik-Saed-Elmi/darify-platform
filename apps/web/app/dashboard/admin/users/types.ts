export type StaffAssignmentRow = {
  id: string;
  buildingId: string;
  role: string;
  building: { id: string; name: string };
};

export type LinkedTenantRow = {
  id: string;
  displayName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
};

export type CompanyUserRow = {
  id: string;
  name: string;
  email: string;
  role: string;
  phone: string | null;
  isActive: boolean;
  twoFactorEnabled: boolean;
  lastLogin: string | null;
  staffAssignments: StaffAssignmentRow[];
  tenant: LinkedTenantRow | null;
  createdAt: string;
  updatedAt: string;
};

export const USER_ROLE_LABELS: Record<string, string> = {
  ADMIN: "Admin",
  MANAGER: "Manager",
  PROPERTY_OWNER: "Property owner",
  TENANT: "Tenant",
};

export function userDisplayTenantName(tenant: LinkedTenantRow | null): string {
  if (!tenant) return "—";
  return tenant.displayName?.trim() || tenant.contactEmail?.trim() || "Tenant profile";
}

export function formatUserDate(date?: string | null): string {
  if (!date) return "—";
  return new Date(date).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}
