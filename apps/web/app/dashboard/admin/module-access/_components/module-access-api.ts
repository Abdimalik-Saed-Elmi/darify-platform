// Follows: app/dashboard/admin/utilities/bulk-bills/_components/bulk-bill-api.ts (route-local types and hook; catalogue rows 37, 38)
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";

export type ModuleKey = "assoc" | "sales";

export type AccessModule = {
  capability: ModuleKey;
  name: string;
  currentUse: { use: "full" | "read_only" | "none"; reason: string; warning: string | null };
};

export type AccessUser = {
  id: string;
  name: string;
  email: string;
  role: string;
  access: Record<ModuleKey, { granted: boolean; explicit: boolean }>;
};

export type ModuleAccessData = { modules: AccessModule[]; users: AccessUser[] };

export const MODULE_ACCESS_KEY = ["module-access"] as const;
export const MODULE_ACCESS_PATH = "/api/v1/admin/module-access";

/** What the Company is entitled to and which of its staff may enter each module; admin only. */
export function useModuleAccess(enabled = true) {
  return useQuery({
    queryKey: MODULE_ACCESS_KEY,
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const res = await apiFetch<ModuleAccessData>(MODULE_ACCESS_PATH);
      if (!res.success || !res.data) throw new Error(formatApiError(res.error));
      return res.data;
    },
  });
}

/** True when any switched module is on (full or read only) for the Company. */
export function anyModuleOn(data: ModuleAccessData | undefined): boolean {
  return !!data?.modules.some((m) => m.currentUse.use !== "none");
}
