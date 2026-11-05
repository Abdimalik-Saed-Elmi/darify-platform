/**
 * Default dashboard path after login when no explicit `/dashboard/*` callback URL is provided.
 */
export function dashboardHomeForRole(role: string | undefined | null): string {
  switch (role) {
    case "GLOBAL_ADMIN":
      return "/dashboard/global";
    case "ADMIN":
      return "/dashboard/admin";
    case "MANAGER":
      return "/dashboard/building_manager";
    case "PROPERTY_OWNER":
      return "/dashboard/property_owner";
    case "TENANT":
      return "/dashboard/tenant";
    case "UTILITY_ADMIN":
      return "/dashboard/utility";
    default:
      return "/dashboard/global";
  }
}

/** Normalize absolute URLs from OAuth/query params to an internal path. */
export function dashboardPathFromCallback(raw: string): string | null {
  try {
    let path = raw.trim();
    if (!path) return null;
    if (/^https?:\/\//i.test(path)) {
      const u = new URL(path);
      path = `${u.pathname}${u.search}`;
    }
    return path.startsWith("/dashboard/") ? path : null;
  } catch {
    return null;
  }
}
