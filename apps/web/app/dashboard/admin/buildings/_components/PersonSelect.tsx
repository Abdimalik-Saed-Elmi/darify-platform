// Follows: app/dashboard/admin/owners/_components/BulkAssignUnitsDialog.tsx (the Building picker: SearchableSelect over a fetched list, lines 245-257;
// catalogue row 27). The web has never had a Persons picker (catalogue finding 4); this is the nearest following version over
// GET /admin/persons, the Company's Persons, which the Brief 15 handover dialog reads by id only (GiveOwnerLoginDialog.tsx).
"use client";

import { useQuery } from "@tanstack/react-query";

import { SearchableSelect } from "@/components/ui/searchable-select";
import { businessKeys, fetchPersons } from "./businesses-api";

export function PersonSelect({ value, onChange, disabled }: { value: string; onChange: (personId: string, name: string) => void; disabled?: boolean }) {
  const { data: persons = [], isLoading } = useQuery({ queryKey: businessKeys.persons, queryFn: fetchPersons, staleTime: 60_000 });
  return (
    <SearchableSelect
      value={value}
      disabled={disabled}
      onValueChange={(v) => onChange(v, persons.find((p) => p.id === v)?.name ?? "")}
      placeholder={isLoading ? "Loading persons…" : "Select person…"}
      searchPlaceholder="Search persons…"
      emptyText="No persons found."
      options={persons.map((p) => ({ value: p.id, label: p.name, keywords: [p.phone, p.email].filter(Boolean).join(" ") }))}
    />
  );
}
