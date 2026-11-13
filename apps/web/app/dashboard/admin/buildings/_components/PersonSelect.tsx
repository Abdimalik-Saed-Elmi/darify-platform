// Follows: app/dashboard/admin/owners/_components/BulkAssignUnitsDialog.tsx (the Building picker: SearchableSelect over a fetched list, lines 245-257;
// catalogue row 27). The web has never had a Persons picker (catalogue finding 4); this is the nearest following version over
// GET /admin/persons, the Company's Persons, which the Brief 15 handover dialog reads by id only (GiveOwnerLoginDialog.tsx).
// The endpoint returns at most 50, so typing asks it again (q); the debounce is the one of inventory/_components/RecordUsageForm.tsx.
"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { SearchableSelect } from "@/components/ui/searchable-select";
import { businessKeys, fetchPersons, type PersonOption } from "./businesses-api";

/** Wait until typing stops before asking the server again. */
function useDebounced<T>(value: T, ms = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}

export function PersonSelect({ value, onChange, disabled }: { value: string; onChange: (personId: string, name: string) => void; disabled?: boolean }) {
  const [typed, setTyped] = useState("");
  const [picked, setPicked] = useState<PersonOption | null>(null);
  const q = useDebounced(typed);
  const { data: persons = [], isLoading, isFetching } = useQuery({
    queryKey: [...businessKeys.persons, q],
    queryFn: () => fetchPersons(q),
    staleTime: 60_000,
  });
  // The chosen person stays in the list (and keeps its name on the button) when a later search no longer returns it.
  const shown = picked && picked.id === value && !persons.some((p) => p.id === value) ? [picked, ...persons] : persons;
  return (
    <SearchableSelect
      value={value}
      disabled={disabled}
      onValueChange={(v) => {
        const p = shown.find((x) => x.id === v);
        if (p) setPicked(p);
        onChange(v, p?.name ?? "");
      }}
      onSearchChange={setTyped}
      placeholder={isLoading ? "Loading persons…" : "Select person…"}
      searchPlaceholder="Search by name, phone or ID…"
      emptyText={isFetching ? "Searching…" : "No persons found."}
      options={shown.map((p) => ({ value: p.id, label: p.name, keywords: [p.phone, p.email].filter(Boolean).join(" ") }))}
    />
  );
}
