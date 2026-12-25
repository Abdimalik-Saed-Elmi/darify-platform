import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";

/** A whole list, read in pages of 100 (the API's largest page), as fetchAllUnits reads the Units. */
export async function fetchEveryPage<T>(path: string, params: Record<string, string> = {}): Promise<T[]> {
  const all: T[] = [];
  const limit = 100;
  for (let page = 1; ; page += 1) {
    const query = new URLSearchParams({ ...params, page: String(page), limit: String(limit) });
    const res = await apiFetch<T[]>(`${path}?${query}`);
    if (!res.success) throw new Error(formatApiError(res.error));
    const batch = res.data ?? [];
    all.push(...batch);
    if (batch.length < limit) return all;
  }
}
