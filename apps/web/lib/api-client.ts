"use client";

import { API_URL } from "./config";
import { getCookie } from "cookies-next";
import { getSession } from "next-auth/react";

export type ApiResponse<T> = {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
  meta?: Record<string, unknown>;
  /** Populated on some 409 responses (e.g. bulk unit create). */
  conflictingUnitNumbers?: string[];
  /** Populated on invoice create 409 when a period duplicate exists. */
  existingInvoiceId?: string;
  invoiceNumber?: string;
  code?: string;
  /** Set on a saved expense that took a non-cash account below zero (the save stands; this says so). */
  warning?: { code: string; message: string };
  status?: number;
  takenSeats?: any[];
  details?: any;
  errors?: {
    _errors: string[];
    [key: string]: { _errors: string[] } | any;
  };
  pagination?: {
    page: number;
    limit: number;
    totalItems?: number;
    totalPages?: number;
    /** Some admin endpoints (e.g. SMS logs) expose total count this way. */
    total?: number;
  };
};

// Client-side API fetch function
export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<ApiResponse<T>> {
  const headers = new Headers(options.headers);

  // Only set JSON header if body is NOT FormData
  if (!(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  // Try to get auth token from multiple sources
  let authToken: string | null = null;

  // 1. Try to get from NextAuth session (accessToken)
  try {
    const session = await getSession();
    if (session?.accessToken) {
      authToken = session.accessToken as string;
    }
  } catch (error) {
    console.debug("Could not get session:", error);
  }

  // 2. Fallback: Try to get from cookies using cookies-next
  // Note: httpOnly cookies cannot be read by JavaScript, but we try anyway
  if (!authToken) {
    try {
      const cookieToken = getCookie("auth_token");
      if (cookieToken && typeof cookieToken === "string") {
        authToken = cookieToken;
      }
    } catch (error) {
      // Cookie might be httpOnly, which is fine - it will be sent automatically
      console.debug(
        "Could not read auth_token cookie (may be httpOnly):",
        error,
      );
    }
  }

  // Set Authorization header if we have a token
  if (authToken) {
    headers.set("Authorization", `Bearer ${authToken}`);
  }

  // Utility portal: scope requests to the selected utility company (multi-assign).
  if (
    typeof window !== "undefined" &&
    path.startsWith("/api/v1/utility") &&
    !headers.has("X-Utility-Company-Id")
  ) {
    try {
      const activeId = localStorage.getItem("utility_active_company_id");
      if (activeId) headers.set("X-Utility-Company-Id", activeId);
    } catch {
      // ignore
    }
  }

  let requestPath = path;
  if (typeof window !== "undefined" && requestPath.startsWith("/api/v1/admin")) {
    const pathname = window.location.pathname;
    if (pathname.includes("/dashboard/building_manager")) {
      requestPath = `/api/v1/manager${requestPath.slice("/api/v1/admin".length)}`;
    } else if (pathname.includes("/dashboard/utility")) {
      requestPath = `/api/v1/utility${requestPath.slice("/api/v1/admin".length)}`;
    }
  }

  const requestUrl = `${API_URL}${requestPath}`;

  try {
    const res = await fetch(requestUrl, {
      ...options,
      headers,
      credentials: "include",
    });

    const contentType = res.headers.get("content-type") || "";
    const payload = contentType.includes("application/json")
      ? await res.json()
      : null;

    if (!res.ok) {
      return {
        ...(payload as ApiResponse<T>),
        success: false,
        status: res.status,
        error: payload?.error || res.statusText,
      };
    }

    return {
      ...(payload as ApiResponse<T>),
      status: res.status,
    };
  } catch (error) {
    return {
      success: false,
      error: `Request failed: ${(error as Error).message}`,
    };
  }
}
