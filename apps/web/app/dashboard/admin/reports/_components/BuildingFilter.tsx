"use client";

import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";

export type BuildingOption = { id: string; name: string };

export function BuildingFilter({
  buildings,
  value,
  onChange,
  disabled,
}: {
  buildings: BuildingOption[];
  value: string;
  onChange: (buildingId: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-1">
      <Label className="text-xs uppercase tracking-wide text-zinc-500">Building</Label>
      <SearchableSelect
        value={value || "all"}
        onValueChange={(v) => onChange(v === "all" ? "" : v)}
        disabled={disabled}
        placeholder="All buildings"
        searchPlaceholder="Search buildings…"
        emptyText="No buildings found."
        className="h-10 w-[220px] rounded-lg border-zinc-200 bg-white"
        options={[
          { value: "all", label: "All buildings" },
          ...buildings.map((b) => ({
            value: b.id,
            label: b.name,
          })),
        ]}
      />
    </div>
  );
}
