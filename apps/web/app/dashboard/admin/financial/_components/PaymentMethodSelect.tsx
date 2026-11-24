"use client";

import { useQuery } from "@tanstack/react-query";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";

type PaymentMethodRow = { id: string; name: string; isActive?: boolean };

/** Pick how money was paid (EVC, eDahab, cash, bank transfer…). Active methods only. */
export function PaymentMethodSelect({
  id,
  value,
  onValueChange,
  disabled,
  className,
}: {
  id?: string;
  value: string;
  onValueChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  const { data: methods = [], isLoading } = useQuery({
    queryKey: ["financial-payment-methods"],
    queryFn: async () => {
      const res = await apiFetch<PaymentMethodRow[]>("/api/v1/admin/financial/payment-methods");
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data ?? [];
    },
    staleTime: 60_000,
  });
  return (
    <SearchableSelect
      id={id}
      value={value}
      onValueChange={onValueChange}
      disabled={disabled}
      className={className}
      placeholder={isLoading ? "Loading methods…" : "Select payment method"}
      searchPlaceholder="Search methods…"
      emptyText="No payment methods found."
      options={methods
        .filter((m) => m.isActive !== false)
        .map((m) => ({ value: m.id, label: m.name }))}
    />
  );
}
