"use client";

import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import {
  getActiveUtilityCompanyId,
  setActiveUtilityCompanyId,
} from "@/lib/utility-active-company";
import type { AssignedUtilityCompany } from "./types";

/**
 * Ensures a valid X-Utility-Company-Id is stored for company-scoped API calls
 * (create bill, integrations). Does not render a tab switcher.
 */
export function UtilityActiveCompanyBootstrap() {
  const { data: companies = [] } = useQuery({
    queryKey: ["utility-my-companies"],
    queryFn: async () => {
      const res = await apiFetch<AssignedUtilityCompany[]>(
        "/api/v1/utility/my-companies",
      );
      if (!res.success || !res.data) throw new Error(formatApiError(res.error));
      return res.data;
    },
    staleTime: 30_000,
  });

  useEffect(() => {
    if (!companies.length) return;
    const stored = getActiveUtilityCompanyId();
    const validStored = stored && companies.some((c) => c.id === stored);
    if (validStored) return;
    const preferred =
      companies.find((c) => c.isActiveContext)?.id ?? companies[0].id;
    setActiveUtilityCompanyId(preferred);
  }, [companies]);

  return null;
}
