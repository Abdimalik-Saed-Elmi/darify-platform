import type { ApiResponse } from "@/lib/api-client"

/**
 * Normalizes list responses from admin APIs: plain arrays, nested `{ data: T[] }`,
 * warehouses (`{ warehouses: T[] }`), or suppliers (`{ suppliers: T[] }`).
 */
export function listPayload<T>(res: ApiResponse<unknown>): T[] {
  if (!res.success || res.data == null) return []
  const d = res.data as Record<string, unknown>
  if (Array.isArray(res.data)) return res.data as T[]
  if (Array.isArray(d.data)) return d.data as T[]
  if (Array.isArray(d.warehouses)) return d.warehouses as T[]
  if (Array.isArray(d.suppliers)) return d.suppliers as T[]
  return []
}
