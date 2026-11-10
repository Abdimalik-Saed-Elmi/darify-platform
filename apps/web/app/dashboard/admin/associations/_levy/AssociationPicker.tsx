// Follows: app/dashboard/admin/financial/owner-invoices/_components/GenerateOwnerInvoices.tsx (the controls card's Select, Label and
// "Status & search" select) and the selected-id-in-the-URL habit of the list pages. Catalogue rows 5 and 6.
// Local copy: section 2 may build an association picker too; the orchestrator reconciles at integration.
"use client";

import { useQuery } from "@tanstack/react-query";
import { Building2 } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { levyKeys } from "./levy-api";

type AssociationSummary = { id: string; name: string; unitCount: number };

/** The association chosen in the URL (`?association=<id>`), or null. */
export function useAssociationParam(): string | null {
  return useSearchParams().get("association");
}

export function AssociationPicker({ value }: { value: string | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const list = useQuery({
    queryKey: levyKeys.associations,
    queryFn: async () => {
      const res = await apiFetch<AssociationSummary[]>("/api/v1/admin/associations");
      if (!res.success || !res.data) throw new Error(formatApiError(res.error) || "Could not load the associations");
      return res.data;
    },
  });
  const choose = (id: string) => {
    const next = new URLSearchParams(params.toString());
    next.set("association", id);
    router.replace(`${pathname}?${next.toString()}`);
  };
  return (
    <div className="space-y-1.5">
      <Label className="flex items-center gap-1.5 text-xs text-slate-500">
        <Building2 className="size-3.5" />
        Association
      </Label>
      <Select value={value ?? ""} onValueChange={choose}>
        <SelectTrigger className="h-10 md:w-[320px]">
          <SelectValue placeholder={list.isLoading ? "Loading…" : "Choose an association"} />
        </SelectTrigger>
        <SelectContent>
          {(list.data ?? []).map((a) => (
            <SelectItem key={a.id} value={a.id}>
              {a.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {list.error && <p className="text-[11px] text-red-600">{(list.error as Error).message}</p>}
    </div>
  );
}

export function ChooseAssociationEmpty({ what }: { what: string }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white py-16 text-center shadow-sm">
      <Building2 className="mb-3 h-12 w-12 text-slate-300" />
      <p className="font-medium text-slate-700">Choose an association</p>
      <p className="mt-1 max-w-sm text-sm text-slate-500">Pick the association whose {what} you want to see.</p>
    </div>
  );
}
