"use client";

import { Fragment, useEffect, useState } from "react";
import { DEFAULT_CURRENCY, normalizeCurrency, setActiveCurrency } from "@/lib/money";
import { useCompanyCurrencyQuery } from "@/hooks/useCompanyCurrency";
import { CompanyCurrencyContext } from "@/lib/company-currency-context";

const STORAGE_KEY = "skyproperty.companyCurrency";

function readCached(): string | null {
  try {
    const v = window.localStorage.getItem(STORAGE_KEY);
    return v ? normalizeCurrency(v) : null;
  } catch {
    return null;
  }
}

/**
 * Publishes the Company currency to `useCompanyCurrency()` and to the plain
 * `formatMoney()` helper used by columns, exports and PDF templates.
 * The subtree is keyed on the code so non-hook formatters re-render when it
 * changes (first load of a non-USD Company, or after editing the profile).
 */
export function CompanyCurrencyProvider({ children }: { children: React.ReactNode }) {
  const { data } = useCompanyCurrencyQuery();
  const [cached, setCached] = useState<string | null>(null);

  useEffect(() => {
    setCached(readCached());
  }, []);

  useEffect(() => {
    if (!data) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, data);
    } catch {
      /* storage unavailable — fine, the query still drives it */
    }
  }, [data]);

  const currency = data ?? cached ?? DEFAULT_CURRENCY;
  // Set before children render so plain formatMoney() calls see it.
  setActiveCurrency(currency);

  return (
    <CompanyCurrencyContext.Provider value={currency}>
      <Fragment key={currency}>{children}</Fragment>
    </CompanyCurrencyContext.Provider>
  );
}
