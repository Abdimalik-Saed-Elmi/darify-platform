// Follows: app/dashboard/admin/utilities/bulk-bills/_components/bulk-bill-api.ts (route-local types and hook; catalogue rows 37, 38, 39)
// The one module-access helper (Brief 13 integration): the menu (SidebarRoutes, as it imports bulk-bill-api), the
// association screens (section 2) and the real estate screens (section 5) all read GET /api/v1/admin/module-access here.
import { useQuery } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";

export type ModuleKey = "assoc" | "sales";
export type ModuleUse = "full" | "read_only" | "none";

export type AccessModule = {
  capability: ModuleKey;
  name: string;
  currentUse: { use: ModuleUse; reason: string; warning: string | null };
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

/**
 * What the signed-in user may do in a switched module: the company's Current Use and the user's
 * own access row (users[].id === session.user.id). `use` is "none" until both are known (decision 9).
 */
export function moduleUseFor(data: ModuleAccessData | undefined, userId: string | undefined, capability: ModuleKey): ModuleUse {
  if (!data) return "none";
  const use = data.modules.find((m) => m.capability === capability)?.currentUse.use ?? "none";
  if (use === "none") return "none";
  const own = data.users.find((u) => u.id === userId);
  return own?.access[capability]?.granted ? use : "none";
}

function useModuleUse(capability: ModuleKey): { use: ModuleUse; readOnly: boolean; isLoading: boolean } {
  const { data: session } = useSession();
  const q = useModuleAccess(true);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  const use = moduleUseFor(q.data, userId, capability);
  return { use, readOnly: use === "read_only", isLoading: q.isLoading };
}

/** For the association screens: `readOnly` removes every write action when the module is read_only. */
export function useAssociationUse() {
  return useModuleUse("assoc");
}

/** For the real estate screens: `readOnly` removes every write action when the module is read_only. */
export function useSalesUse() {
  return useModuleUse("sales");
}
