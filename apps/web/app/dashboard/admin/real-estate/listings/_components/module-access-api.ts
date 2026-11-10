// Follows: app/dashboard/admin/utilities/bulk-bills/_components/bulk-bill-api.ts (catalogue rows 38, 39)
// Local copy of section 2's associations/_components/module-access-api.ts (same query key, so the cache is shared);
// the screen hook reads the "sales" capability.
// The module state for the menu and for readOnly: GET /api/v1/admin/module-access (ADMIN only).
import { useQuery } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";

export type ModuleUse = "full" | "read_only" | "none";

export interface ModuleAccessData {
  modules: {
    capability: string;
    name: string;
    currentUse: { use: ModuleUse; reason?: string | null; warning?: string | null };
  }[];
  users: {
    id: string;
    name: string;
    email: string;
    role: string;
    access: Record<string, { granted: boolean; explicit: boolean }>;
  }[];
}

export const MODULE_ACCESS_KEY = ["module-access"] as const;

export function useModuleAccess(enabled = true) {
  return useQuery({
    queryKey: MODULE_ACCESS_KEY,
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const res = await apiFetch<ModuleAccessData>("/api/v1/admin/module-access");
      if (!res.success || !res.data) throw new Error(formatApiError(res.error));
      return res.data;
    },
  });
}

/**
 * What the signed-in user may do in a switched module: the company's Current Use and the user's
 * own access row (users[].id === session.user.id). `use` is "none" until both are known.
 */
export function moduleUseFor(data: ModuleAccessData | undefined, userId: string | undefined, capability: string): ModuleUse {
  if (!data) return "none";
  const use = data.modules.find((m) => m.capability === capability)?.currentUse.use ?? "none";
  if (use === "none") return "none";
  const own = data.users.find((u) => u.id === userId);
  return own?.access[capability]?.granted ? use : "none";
}

/** For screens: `readOnly` removes every write action when the module is read_only. */
export function useSalesUse(): { use: ModuleUse; readOnly: boolean; isLoading: boolean } {
  const { data: session } = useSession();
  const q = useModuleAccess(true);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  const use = moduleUseFor(q.data, userId, "sales");
  return { use, readOnly: use === "read_only", isLoading: q.isLoading };
}
