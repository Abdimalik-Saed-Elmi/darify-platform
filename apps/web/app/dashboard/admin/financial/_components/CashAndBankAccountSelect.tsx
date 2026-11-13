"use client";

import { useQuery } from "@tanstack/react-query";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { formatMoney, type AccountRow } from "./types";

export const ACTIVE_CASH_AND_BANK_QUERY_KEY = ["cash-and-bank-accounts", "active"] as const;

/** Active Cash & Bank Accounts (cash box, mobile money, bank) for money in/out pickers. */
export function useActiveCashAndBankAccounts() {
  return useQuery({
    queryKey: ACTIVE_CASH_AND_BANK_QUERY_KEY,
    queryFn: async () => {
      const res = await apiFetch<AccountRow[]>("/api/v1/admin/financial/accounts");
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
  });
}

/** Pick the Cash & Bank Account money lands in or leaves from. Shows each balance. */
export function CashAndBankAccountSelect({
  id,
  value,
  onValueChange,
  disabled,
  className,
  filter,
  emptyText,
}: {
  id?: string;
  value: string;
  onValueChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
  /** Offer only some of the accounts (the association's own account: only one that has never held money). */
  filter?: (account: AccountRow) => boolean;
  emptyText?: string;
}) {
  const { data: all = [], isLoading } = useActiveCashAndBankAccounts();
  const accounts = filter ? all.filter(filter) : all;
  return (
    <SearchableSelect
      id={id}
      value={value}
      onValueChange={onValueChange}
      disabled={disabled}
      className={className}
      placeholder={isLoading ? "Loading Cash & Bank…" : "Select Cash & Bank Account"}
      searchPlaceholder="Search Cash & Bank…"
      emptyText={emptyText ?? "No Cash & Bank Accounts found."}
      options={accounts.map((a) => ({
        value: a.id,
        label: `${a.name} · ${formatMoney(a.balance)}`,
        keywords: a.name,
      }))}
    />
  );
}
