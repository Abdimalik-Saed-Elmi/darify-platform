"use client";

import { useSession } from "next-auth/react";
import { useQuery } from "@tanstack/react-query";
import { useContext } from "react";
import { apiFetch } from "@/lib/api";
import {
  DEFAULT_CURRENCY,
  currencyPrefix,
  currencySymbol,
  formatMoney,
  normalizeCurrency,
  type FormatMoneyOptions,
} from "@/lib/money";
import { CompanyCurrencyContext } from "@/lib/company-currency-context";

export const COMPANY_CURRENCY_QUERY_KEY = ["company-currency"] as const;

/**
 * Fetches the logged-in user's Company currency once per session.
 * Source: /auth/profile `company.currency` (all Company roles); admins fall
 * back to the company-profile settings endpoint. No Company (platform) → USD.
 */
export function useCompanyCurrencyQuery() {
  const { data: session } = useSession();
  const user = session?.user as { id?: string; role?: string } | undefined;
  const role = user?.role ? String(user.role) : "";

  return useQuery({
    queryKey: [...COMPANY_CURRENCY_QUERY_KEY, user?.id ?? "anon"],
    queryFn: async (): Promise<string> => {
      const profile = await apiFetch<{
        user?: { company?: { currency?: string | null } | null };
      }>("/api/v1/auth/profile");
      const fromProfile = profile.data?.user?.company?.currency;
      if (fromProfile) return normalizeCurrency(fromProfile);

      if (role === "ADMIN") {
        const settings = await apiFetch<{ currency?: string | null }>(
          "/api/v1/admin/settings/company-profile",
        );
        if (settings.data?.currency) return normalizeCurrency(settings.data.currency);
      }
      return DEFAULT_CURRENCY;
    },
    staleTime: 30 * 60 * 1000,
    enabled: !!session?.user && role !== "GLOBAL_ADMIN",
  });
}

/** The active Company's ISO currency code ("USD", "KES", …). */
export function useCompanyCurrency(): string {
  return useContext(CompanyCurrencyContext);
}

/** Currency-bound helpers for components: `const { format, symbol } = useMoney()`. */
export function useMoney() {
  const currency = useCompanyCurrency();
  return {
    currency,
    symbol: currencySymbol(currency),
    prefix: currencyPrefix(currency),
    format: (amount: number | string | null | undefined, opts?: FormatMoneyOptions) =>
      formatMoney(amount, currency, opts),
  };
}
