"use server";
import { cookies } from "next/headers";
import { API_URL } from "./config";

export type ApiResponse<T> = {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
  code?: string;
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
    totalItems: number;
    totalPages: number;
  };
};

type ApiFetchOptions = Omit<RequestInit, "body"> & {
  body?: unknown;
};

// Client-side API fetch function
export async function apiFetch<T>(
  path: string,
  options: ApiFetchOptions = {}
): Promise<ApiResponse<T>> {
  const headers = new Headers(options.headers);

  const requestBody = options.body;
  const isFormData = typeof FormData !== "undefined" && requestBody instanceof FormData;
  const isStringBody = typeof requestBody === "string";
  const isUrlSearchParams = typeof URLSearchParams !== "undefined" && requestBody instanceof URLSearchParams;
  const isBlobBody = typeof Blob !== "undefined" && requestBody instanceof Blob;
  const isArrayBufferBody = typeof ArrayBuffer !== "undefined" && requestBody instanceof ArrayBuffer;
  const shouldJsonSerialize =
    requestBody != null &&
    !isFormData &&
    !isStringBody &&
    !isUrlSearchParams &&
    !isBlobBody &&
    !isArrayBufferBody;

  // Set JSON header only when sending JSON payloads.
  if (shouldJsonSerialize) {
    headers.set("Content-Type", "application/json");
  }

  // Get auth token from cookies
  try {
    const cookieStore = await cookies();
    const auth = cookieStore.get("auth_token");
    if (auth?.value) {
      headers.set("Authorization", `Bearer ${auth.value}`);
    }
  } catch (error) {
    console.warn("Could not get session:", error);
  }

  const requestUrl = `${API_URL}${path}`;

  try {
    const res = await fetch(requestUrl, {
      ...options,
      headers,
      body: shouldJsonSerialize ? JSON.stringify(requestBody) : requestBody,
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


// Tickets-specific fetch helper
// Usage (server): await ticketsFetch<YourType>(bookingId)
// It reuses apiFetch and ensures the correct tickets endpoint path.
export async function ticketsFetch<T>(
  bookingId: string,
  options: RequestInit = {}
): Promise<ApiResponse<T>> {
  const path = `/api/v1/tickets/booking/${encodeURIComponent(bookingId)}`;
  const method = options.method || 'GET';
  return apiFetch<T>(path, { ...options, method });
}


