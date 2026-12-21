"use client";

import { usePathname } from "next/navigation";

export type PortalKind = "admin" | "manager" | "utility";

export type PortalUserRole = {
  value: string;
  label: string;
};

const ADMIN_USER_ROLES: PortalUserRole[] = [
  { value: "ADMIN", label: "Admin" },
  { value: "MANAGER", label: "Manager" },
  { value: "PROPERTY_OWNER", label: "Property owner" },
  { value: "TENANT", label: "Tenant" },
];

// Staff logins (administrators and managers) are for administrators only; a manager makes Owner and Tenant logins.
const MANAGER_USER_ROLES: PortalUserRole[] = [
  { value: "PROPERTY_OWNER", label: "Property owner" },
  { value: "TENANT", label: "Tenant" },
];

export type PortalConfig = {
  kind: PortalKind;
  apiBase: string;
  basePath: string;
  queryKey: string;
  canCreateBuilding: boolean;
  userRoles: PortalUserRole[];
  /** May add, change and delete staff logins (administrators and managers): administrators only. */
  canManageStaffLogins: boolean;
};

const STAFF_LOGIN_ROLES = ["ADMIN", "MANAGER", "GLOBAL_ADMIN"];
/** A login this portal shows but may not change. */
export function isLockedLogin(portal: PortalConfig, role: string): boolean {
  return !portal.canManageStaffLogins && STAFF_LOGIN_ROLES.includes(role);
}

export function portalFromPathname(pathname: string | null | undefined): PortalKind {
  if (pathname?.includes("/dashboard/building_manager")) return "manager";
  if (pathname?.includes("/dashboard/utility")) return "utility";
  return "admin";
}

export function portalConfig(kind: PortalKind): PortalConfig {
  if (kind === "manager") {
    return {
      kind,
      apiBase: "/api/v1/manager",
      basePath: "/dashboard/building_manager",
      queryKey: "manager",
      canCreateBuilding: false,
      userRoles: MANAGER_USER_ROLES,
      canManageStaffLogins: false,
    };
  }
  if (kind === "utility") {
    return {
      kind,
      apiBase: "/api/v1/utility",
      basePath: "/dashboard/utility",
      queryKey: "utility",
      canCreateBuilding: false,
      userRoles: [],
      canManageStaffLogins: false,
    };
  }
  return {
    kind,
    apiBase: "/api/v1/admin",
    basePath: "/dashboard/admin",
    queryKey: "admin",
    canCreateBuilding: true,
    userRoles: ADMIN_USER_ROLES,
    canManageStaffLogins: true,
  };
}

export function rewriteAdminApiPath(path: string, apiBase: string): string {
  if (path.startsWith("/api/v1/admin")) {
    return `${apiBase}${path.slice("/api/v1/admin".length)}`;
  }
  return path;
}

export function rewriteAdminHref(href: string, basePath: string): string {
  return href.split("/dashboard/admin").join(basePath);
}

export function usePortal(): PortalConfig {
  const pathname = usePathname();
  return portalConfig(portalFromPathname(pathname));
}
