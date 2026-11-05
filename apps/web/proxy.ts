import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { auth } from "./auth";

export default async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  
  // OPTIMIZED: Role-based path mapping for cleaner logic
  const rolePaths: Record<string, string> = {
    "GLOBAL_ADMIN": "/dashboard/global",
    "ADMIN": "/dashboard/admin",
    "PROPERTY_OWNER": "/dashboard/property_owner",
    "MANAGER": "/dashboard/building_manager",
    "UTILITY_ADMIN": "/dashboard/utility",
    "TENANT": "/dashboard/tenant",
  };
  
  // Handle /auth/sign-in separately - check if user is already authenticated
  if (pathname === "/auth/sign-in") {
    const session = await auth();
    const authToken = request.cookies.get("auth_token");
    
    // If session exists and user is on login page, redirect to their role-based dashboard
    if (session && authToken) {
      const userRole = session?.user?.role ? String(session.user.role) : null;
      const userDashboard = userRole && rolePaths[userRole] 
        ? rolePaths[userRole] 
        : "/dashboard/global"; // Fallback to global if role not found
      return NextResponse.redirect(new URL(userDashboard, request.url));
    }
    
    // If not authenticated, allow access to sign-in page
    return NextResponse.next();
  }
  
  // OPTIMIZED: Early returns for other public paths
  if (pathname === "/" || 
      pathname.startsWith("/api/auth/")) {
    return NextResponse.next();
  }
  
  // Get session using Auth.js v5
  const session = await auth();
  const authToken = request.cookies.get("auth_token");
  
  // If no session or auth token, redirect to login
  if (!session || !authToken) {
    return NextResponse.redirect(new URL("/auth/sign-in", request.url));
  }
  
  // OPTIMIZED: Extract user role once
  const userRole = session?.user?.role ? String(session.user.role) : null;
  
  if (!userRole) {
    return NextResponse.next();
  }
  
  const expectedPath = rolePaths[userRole];
  
  // Check if user is accessing wrong dashboard for their role
  if (expectedPath && !pathname.startsWith(expectedPath)) {
    return NextResponse.redirect(new URL(expectedPath, request.url));
  }
  
  // Keep all role mismatches deterministic: always return user to their own root.
  const dashboardPrefixes = [
    "/dashboard/global",
    "/dashboard/admin",
    "/dashboard/property_owner",
    "/dashboard/building_manager",
    "/dashboard/utility",
    "/dashboard/tenant",
  ];
  const isDashboardPath = dashboardPrefixes.some((prefix) =>
    pathname.startsWith(prefix),
  );

  if (isDashboardPath && expectedPath && !pathname.startsWith(expectedPath)) {
    return NextResponse.redirect(new URL(expectedPath, request.url));
  }
  
  // Allow the request to proceed
  return NextResponse.next();
}
export const config = {
  matcher: [
    "/auth/sign-in",
    "/dashboard/global/:path*",
    "/dashboard/admin/:path*",
    "/dashboard/property_owner/:path*",
    "/dashboard/building_manager/:path*",
    "/dashboard/utility/:path*",
    "/dashboard/tenant/:path*",
  ],
};