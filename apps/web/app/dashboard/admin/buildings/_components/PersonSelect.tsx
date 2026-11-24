// Follows: app/dashboard/admin/owners/_components/BulkAssignUnitsDialog.tsx (the Building picker: SearchableSelect over a fetched list, lines 245-257;
// catalogue row 27). The web has never had a Persons picker (catalogue finding 4); this is the nearest following version over
// GET /admin/persons, the Company's Persons, which the Brief 15 handover dialog reads by id only (GiveOwnerLoginDialog.tsx).
// The endpoint returns at most 50, so typing asks it again (q); the debounce is the one of inventory/_components/RecordUsageForm.tsx.
"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { businessKeys, fetchPersons, type PersonOption } from "./businesses-api";
import { NewPersonDialog } from "./NewPersonDialog";

/** Wait until typing stops before asking the server again. */
function useDebounced<T>(value: T, ms = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}

export function PersonSelect({
  value,
  onChange,
  disabled,
  allowNew,
}: {
  value: string;
  onChange: (personId: string, name: string) => void;
  disabled?: boolean;
  /** Shows a "New person" action beside the picker (a Person only, NewPersonDialog); the new person is selected on save. */
  allowNew?: boolean;
}) {
  const [typed, setTyped] = useState("");
  const [newOpen, setNewOpen] = useState(false);
  const [picked, setPicked] = useState<PersonOption | null>(null);
  const q = useDebounced(typed);
  const { data: persons = [], isLoading, isFetching } = useQuery({
    queryKey: [...businessKeys.persons, q],
    queryFn: () => fetchPersons(q),
    staleTime: 60_000,
  });
  // The chosen person stays in the list (and keeps its name on the button) when a later search no longer returns it.
  const shown = picked && picked.id === value && !persons.some((p) => p.id === value) ? [picked, ...persons] : persons;
  const select = (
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
  if (!allowNew) return select;
  return (
    <div className="flex items-center gap-2">
      <div className="min-w-0 flex-1">{select}</div>
      <Button type="button" variant="outline" size="sm" className="shrink-0 border-slate-200" disabled={disabled} onClick={() => setNewOpen(true)}>
        <Plus className="mr-1.5 h-3.5 w-3.5" />
        New person
      </Button>
      <NewPersonDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        onCreated={(p) => {
          setPicked(p);
          onChange(p.id, p.name);
        }}
      />
    </div>
  );
}
